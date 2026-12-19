from drf_spectacular.utils import extend_schema
from rest_framework import mixins, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.filters import OrderingFilter, SearchFilter
from rest_framework.response import Response

from apps.accounts.permissions import CanReadMedicalRecord, IsSuperAdmin
from apps.accounts.roles import FIELD_CLINICIANS
from apps.core.viewsets import SyncedRecordViewSet

from . import policies, services
from .models import Consent, EmergencyAccess
from .serializers import (
    ConsentSerializer,
    EmergencyAccessSerializer,
    LinkCodeSerializer,
    PatientSerializer,
)


class PatientViewSet(SyncedRecordViewSet):
    """Patientes (profil administratif).

    - Lecture : selon `patients.policies` (structure, référence, téléexpertise, bris de glace).
    - Création / modification : sage-femme, infirmier·ère de la structure.
    - Recherche : `?search=` (nom, prénom, n° de dossier, téléphone).
    - Tri : `?ordering=` parmi `last_name`, `record_number`, `created_at`, `updated_at`
      (préfixe `-` pour l'ordre décroissant).
    - Filtres (liste) : `account=true|false` (compte patiente relié) ;
      `origin=own|shared` (dossiers de ma structure / dossiers d'une autre structure
      accessibles par référence).
    """

    serializer_class = PatientSerializer
    permission_classes = [CanReadMedicalRecord]
    entity = "patient"
    owner_field = "created_by"
    supports_void = False
    filter_backends = [SearchFilter, OrderingFilter]
    search_fields = ["last_name", "first_name", "record_number", "phone"]
    ordering_fields = ["last_name", "record_number", "created_at", "updated_at"]

    def get_queryset(self):
        qs = policies.visible_patients(self.request.user)
        if self.action == "list":
            params = self.request.query_params
            if params.get("account") in ("true", "false"):
                qs = qs.filter(user__isnull=params["account"] == "false")
            structure_id = self.request.user.structure_id
            if structure_id and params.get("origin") == "own":
                qs = qs.filter(structure_id=structure_id)
            elif structure_id and params.get("origin") == "shared":
                qs = qs.exclude(structure_id=structure_id)
        return qs.select_related("structure", "created_by")

    def audit_metadata(self, instance):
        return {"basis": policies.access_basis(self.request.user, instance)}

    def check_can_create(self, serializer):
        user = self.request.user
        if user.role not in FIELD_CLINICIANS:
            self.permission_denied(self.request, "Création réservée aux soignants de terrain.")
        if not user.structure_id:
            raise ValidationError("Votre compte n'est rattaché à aucune structure.")

    def create_extra(self, serializer):
        user = self.request.user
        return {"structure_id": user.structure_id, "created_by": user}

    def check_can_write(self, instance):
        if not policies.can_write(self.request.user, instance):
            self.permission_denied(self.request, "Modification non autorisée.")

    @extend_schema(request=None, responses={201: LinkCodeSerializer})
    @action(detail=True, methods=["post"], url_path="link-code")
    def link_code(self, request, pk=None):
        """Génère le code (usage unique) permettant à la patiente de relier son compte."""
        patient = self.get_object()
        self.check_can_write(patient)
        code, link = services.issue_link_code(patient, user=request.user, request=request)
        return Response({"code": code, "expires_at": link.expires_at}, status=201)

    @extend_schema(methods=["get"], responses={200: ConsentSerializer(many=True)})
    @extend_schema(methods=["post"], request=ConsentSerializer, responses={201: ConsentSerializer})
    @action(detail=True, methods=["get", "post"])
    def consents(self, request, pk=None):
        """Historique des consentements (le plus récent par type fait foi)."""
        patient = self.get_object()
        if request.method == "GET":
            return Response(ConsentSerializer(patient.consents.all(), many=True).data)
        self.check_can_write(patient)
        serializer = ConsentSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        if serializer.validated_data["method"] == Consent.Method.ONLINE:
            raise ValidationError({"method": ["Réservé au recueil en ligne par la patiente."]})
        consent = services.record_consent(
            patient, user=request.user, request=request, **serializer.validated_data
        )
        return Response(ConsentSerializer(consent).data, status=status.HTTP_201_CREATED)


class EmergencyAccessViewSet(
    mixins.ListModelMixin,
    mixins.CreateModelMixin,
    viewsets.GenericViewSet,
):
    """Accès exceptionnel d'un super-administrateur à un dossier (« bris de glace »).

    Justification obligatoire, durée limitée, lecture seule, journalisé et notifié.
    """

    queryset = EmergencyAccess.objects.none()  # schéma OpenAPI
    serializer_class = EmergencyAccessSerializer
    permission_classes = [IsSuperAdmin]

    def get_queryset(self):
        return EmergencyAccess.objects.filter(user=self.request.user)

    def perform_create(self, serializer):
        data = serializer.validated_data
        serializer.instance = services.grant_emergency_access(
            user=self.request.user,
            patient_id=data["patient_id"],
            justification=data["justification"],
            minutes=data["duration_minutes"],
            request=self.request,
        )

    @extend_schema(request=None, responses={200: EmergencyAccessSerializer})
    @action(detail=True, methods=["post"])
    def revoke(self, request, pk=None):
        grant = self.get_object()
        if grant.user_id != request.user.pk:
            raise PermissionDenied()
        grant = services.revoke_emergency_access(grant, user=request.user, request=request)
        return Response(EmergencyAccessSerializer(grant).data)
