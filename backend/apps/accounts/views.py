from django.conf import settings
from drf_spectacular.utils import extend_schema, inline_serializer
from rest_framework import mixins, serializers, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import AuthenticationFailed, NotAuthenticated
from rest_framework.filters import SearchFilter
from rest_framework.generics import RetrieveUpdateAPIView
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView
from rest_framework_simplejwt.exceptions import InvalidToken, TokenError
from rest_framework_simplejwt.serializers import TokenRefreshSerializer
from rest_framework_simplejwt.tokens import RefreshToken

from apps.audit import services as audit
from apps.core.utils import is_uuid

from . import services, tokens
from .models import User
from .permissions import IsAdministrator
from .serializers import (
    LoginResponseSerializer,
    LoginSerializer,
    MeSerializer,
    PasswordChangeSerializer,
    RefreshResponseSerializer,
    RegisterSerializer,
    UserAdminSerializer,
)

GENERIC_LOGIN_ERROR = "Identifiants invalides ou compte indisponible."


def _token_response(request, user, access: str, refresh: str, status_code=200, with_user=True):
    body = {"access": access, "access_expires_at": tokens.access_expiry(access)}
    if with_user:
        body["user"] = MeSerializer(user, context={"request": request}).data
    if settings.JWT_REFRESH_IN_BODY:
        body["refresh"] = refresh
    response = Response(body, status=status_code)
    tokens.set_refresh_cookie(response, refresh)
    return response


class PublicAuthView(APIView):
    """Vue publique : pas d'authentification préalable, mais les échecs restent des 401
    (DRF renverrait 403 faute d'en-tête WWW-Authenticate)."""

    authentication_classes: list = []
    permission_classes = [AllowAny]

    def get_authenticate_header(self, request):
        return 'Bearer realm="api"'


class LoginView(PublicAuthView):
    """Connexion par e-mail et mot de passe.

    Renvoie le jeton d'accès (15 min) ; le jeton de renouvellement est posé dans
    un cookie HttpOnly. Après N échecs consécutifs, le compte est verrouillé
    temporairement. Le message d'erreur ne révèle jamais la cause exacte.
    """

    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "login"

    @extend_schema(
        request=inline_serializer(
            "LoginRequest", {"email": serializers.EmailField(), "password": serializers.CharField()}
        ),
        responses={200: LoginResponseSerializer},
    )
    def post(self, request):
        email = str(request.data.get("email", ""))[:254]
        user = services.find_by_email(email)
        if user is not None and user.is_locked:
            audit.record(
                action="auth.login",
                outcome=audit.Outcome.DENIED,
                request=request,
                resource_type="user",
                resource_id=user.pk,
                metadata={"reason": "locked"},
            )
            raise AuthenticationFailed(GENERIC_LOGIN_ERROR)
        serializer = LoginSerializer(data=request.data)
        try:
            serializer.is_valid(raise_exception=True)
        except AuthenticationFailed as exc:
            services.register_login_failure(user)
            audit.record(
                action="auth.login",
                outcome=audit.Outcome.FAILURE,
                request=request,
                metadata={"email": email.lower()},
            )
            raise AuthenticationFailed(GENERIC_LOGIN_ERROR) from exc
        except TokenError as exc:
            raise InvalidToken(exc.args[0]) from exc
        user = serializer.user
        services.register_login_success(user)
        audit.record(
            action="auth.login", outcome=audit.Outcome.SUCCESS, actor=user, request=request
        )
        data = serializer.validated_data
        return _token_response(request, user, data["access"], data["refresh"])


class RefreshView(PublicAuthView):
    """Renouvelle le jeton d'accès à partir du cookie HttpOnly (rotation du refresh)."""

    @extend_schema(request=None, responses={200: RefreshResponseSerializer})
    def post(self, request):
        raw = tokens.read_refresh(request)
        if not raw:
            raise NotAuthenticated("Session expirée : reconnectez-vous.")
        serializer = TokenRefreshSerializer(data={"refresh": raw})
        try:
            serializer.is_valid(raise_exception=True)
        except TokenError as exc:
            raise InvalidToken(exc.args[0]) from exc
        data = serializer.validated_data
        return _token_response(
            request, None, data["access"], data.get("refresh", raw), with_user=False
        )


class LogoutView(APIView):
    """Révoque le jeton de renouvellement et efface le cookie."""

    @extend_schema(request=None, responses={204: None})
    def post(self, request):
        raw = tokens.read_refresh(request)
        if raw:
            try:
                RefreshToken(raw).blacklist()
            except TokenError:
                pass  # déjà expiré ou révoqué : la déconnexion reste effective
        audit.record(action="auth.logout", outcome=audit.Outcome.SUCCESS, request=request)
        response = Response(status=status.HTTP_204_NO_CONTENT)
        tokens.clear_refresh_cookie(response)
        return response


class MeView(RetrieveUpdateAPIView):
    """Profil du compte connecté (modifiable : prénom, nom, téléphone)."""

    serializer_class = MeSerializer
    http_method_names = ["get", "patch", "head", "options"]

    def get_object(self):
        return self.request.user


class RegisterView(PublicAuthView):
    """Inscription autonome d'une PATIENTE. Les comptes professionnels sont créés
    par un administrateur. Le compte n'est relié à un dossier médical qu'avec le
    code remis par un soignant (voir /portal/link/)."""

    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "register"

    @extend_schema(request=RegisterSerializer, responses={201: MeSerializer})
    def post(self, request):
        serializer = RegisterSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = services.register_patient(**serializer.validated_data, request=request)
        return Response(MeSerializer(user).data, status=status.HTTP_201_CREATED)


class PasswordChangeView(APIView):
    """Change le mot de passe et déconnecte toutes les autres sessions."""

    @extend_schema(request=PasswordChangeSerializer, responses={204: None})
    def post(self, request):
        serializer = PasswordChangeSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        services.change_password(
            request.user,
            current=serializer.validated_data["current_password"],
            new=serializer.validated_data["new_password"],
            request=request,
        )
        response = Response(status=status.HTTP_204_NO_CONTENT)
        tokens.clear_refresh_cookie(response)
        return response


class UserViewSet(
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    mixins.CreateModelMixin,
    mixins.UpdateModelMixin,
    viewsets.GenericViewSet,
):
    """Gestion des comptes.

    - Administrateur de structure : comptes sage-femme / infirmier / gynécologue de SA structure.
    - Super-administrateur : tous les comptes (les super-administrateurs se créent en console).
    Pas de suppression : un compte se désactive (traçabilité).
    """

    queryset = User.objects.none()  # schéma OpenAPI
    serializer_class = UserAdminSerializer
    permission_classes = [IsAdministrator]
    filter_backends = [SearchFilter]
    search_fields = ["email", "last_name", "first_name"]
    http_method_names = ["get", "post", "patch", "head", "options"]

    def get_queryset(self):
        qs = services.manageable_users(self.request.user)
        params = self.request.query_params
        if params.get("role"):
            qs = qs.filter(role=params["role"])
        if params.get("structure") and is_uuid(params["structure"]):
            qs = qs.filter(structure_id=params["structure"])
        if params.get("is_active") in ("true", "false"):
            qs = qs.filter(is_active=params["is_active"] == "true")
        return qs

    def perform_create(self, serializer):
        data = dict(serializer.validated_data)
        password = data.pop("password")
        serializer.instance = services.create_user(
            self.request.user, password=password, request=self.request, **data
        )

    def perform_update(self, serializer):
        serializer.instance = services.update_user(
            self.request.user,
            serializer.instance,
            request=self.request,
            **serializer.validated_data,
        )

    @extend_schema(request=None, responses={200: UserAdminSerializer})
    @action(detail=True, methods=["post"])
    def deactivate(self, request, pk=None):
        user = services.set_active(request.user, self.get_object(), False, request=request)
        return Response(UserAdminSerializer(user).data)

    @extend_schema(request=None, responses={200: UserAdminSerializer})
    @action(detail=True, methods=["post"])
    def activate(self, request, pk=None):
        """Réactive le compte (et lève un éventuel verrouillage)."""
        user = services.set_active(request.user, self.get_object(), True, request=request)
        return Response(UserAdminSerializer(user).data)
