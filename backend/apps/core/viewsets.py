"""Vue générique des enregistrements synchronisables (dossier médical, patientes...).

Comportements communs garantis :
- création IDEMPOTENTE : renvoyer la même création (même `id` client) rend 200 et
  l'objet existant au lieu d'un doublon (rejeu après coupure réseau) ;
- mise à jour par PATCH avec `version` obligatoire → 409 en cas de conflit ;
- jamais de DELETE : annulation tracée (`POST {id}/void/`) ;
- lectures, écritures et refus journalisés dans l'audit.
"""

from drf_spectacular.utils import OpenApiResponse, extend_schema
from rest_framework import mixins, serializers, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied
from rest_framework.response import Response

from apps.audit import services as audit
from apps.audit.mixins import AuditDeniedMixin

from . import records
from .exceptions import Conflict, Locked
from .models import RecordRevision
from .utils import is_uuid


class VoidSerializer(serializers.Serializer):
    reason = serializers.CharField(min_length=5, max_length=500)


class RevisionSerializer(serializers.ModelSerializer):
    changed_by_id = serializers.UUIDField(read_only=True)

    class Meta:
        model = RecordRevision
        fields = ("id", "version", "change", "snapshot", "changed_by_id", "changed_at")


class SyncedRecordViewSet(
    AuditDeniedMixin,
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    mixins.CreateModelMixin,
    viewsets.GenericViewSet,
):
    entity: str = ""
    owner_field: str = "recorded_by"
    #: états dans lesquels l'enregistrement n'est plus modifiable
    locked_statuses: tuple = ("entered_in_error",)
    supports_void: bool = True
    http_method_names = ["get", "post", "patch", "head", "options"]

    @property
    def audit_resource_type(self):  # utilisé par AuditDeniedMixin
        return self.entity

    # --- points d'extension -------------------------------------------------
    def check_can_create(self, serializer) -> None:
        """Lève PermissionDenied si l'utilisateur ne peut pas créer cet objet."""

    def check_can_write(self, instance) -> None:
        """Lève PermissionDenied si l'utilisateur ne peut pas modifier cet objet."""

    def create_extra(self, serializer) -> dict:
        return {}

    def update_extra(self, serializer) -> dict:
        return {}

    def audit_metadata(self, instance) -> dict:
        patient_id = getattr(instance, "patient_id", None)
        return {"patient_id": str(patient_id)} if patient_id else {}

    def check_update_allowed(self, instance, data) -> None:
        if getattr(instance, "status", None) in self.locked_statuses:
            raise Locked()

    # --- création idempotente -----------------------------------------------
    def find_replay(self, data):
        """Objet déjà créé avec le même `id` par le même auteur (rejeu), sinon None.
        Un `id` déjà pris par un autre auteur ou hors périmètre → 409 `id_conflict`."""
        client_id = data.get("id") if hasattr(data, "get") else None
        if not (client_id and is_uuid(client_id)):  # UUID mal formé : erreur du serializer
            return None
        existing = self.get_queryset().model.objects.filter(pk=client_id).first()
        if existing is None:
            return None
        owner_id = getattr(existing, f"{self.owner_field}_id", None)
        if owner_id == self.request.user.pk and self.get_queryset().filter(pk=existing.pk):
            return existing
        raise Conflict("Cet identifiant est déjà utilisé.", code="id_conflict")

    def apply_create(self, data):
        """Création (REST et synchronisation). Retourne (objet, rejeu: bool)."""
        existing = self.find_replay(data)
        if existing is not None:
            return existing, True
        serializer = self.get_serializer(data=data)
        serializer.is_valid(raise_exception=True)
        self.perform_create(serializer)
        return serializer.instance, False

    def create(self, request, *args, **kwargs):
        instance, replay = self.apply_create(request.data)
        response = Response(self.get_serializer(instance).data, status=200 if replay else 201)
        if replay:
            response["X-Idempotent-Replay"] = "true"
        return response

    def perform_create(self, serializer):
        self.check_can_create(serializer)
        records.create(
            serializer,
            user=self.request.user,
            entity=self.entity,
            request=self.request,
            **self.create_extra(serializer),
        )

    # --- mise à jour versionnée ---------------------------------------------
    def apply_update(self, instance, data):
        """Mise à jour versionnée (REST et synchronisation)."""
        self.check_can_write(instance)
        self.check_update_allowed(instance, data)
        version = records.parse_version(data.get("version"))
        serializer = self.get_serializer(instance, data=data, partial=True)
        serializer.is_valid(raise_exception=True)
        return records.update(
            serializer,
            user=self.request.user,
            entity=self.entity,
            version=version,
            request=self.request,
            current=lambda obj: self.get_serializer(obj).data,
            **self.update_extra(serializer),
        )

    @extend_schema(
        description="Mise à jour partielle. Le champ `version` (version connue du client) "
        "est obligatoire ; 409 `conflict` si l'objet a changé entre-temps (`current` = état serveur)."
    )
    def partial_update(self, request, *args, **kwargs):
        instance = self.apply_update(self.get_object(), request.data)
        return Response(self.get_serializer(instance).data)

    # --- annulation ---------------------------------------------------------
    @extend_schema(request=VoidSerializer, responses={200: OpenApiResponse(description="Objet")})
    @action(detail=True, methods=["post"])
    def void(self, request, pk=None):
        """Marque la saisie comme erronée (motif obligatoire). Aucune suppression."""
        if not self.supports_void:
            raise PermissionDenied()
        instance = self.get_object()
        self.check_can_write(instance)
        payload = VoidSerializer(data=request.data)
        payload.is_valid(raise_exception=True)
        instance = records.void(
            instance,
            user=request.user,
            entity=self.entity,
            reason=payload.validated_data["reason"],
            request=request,
        )
        return Response(self.get_serializer(instance).data)

    # --- historique ---------------------------------------------------------
    @extend_schema(responses={200: RevisionSerializer(many=True)})
    @action(detail=True, methods=["get"])
    def history(self, request, pk=None):
        """États successifs de l'enregistrement avant chaque modification."""
        instance = self.get_object()
        audit.record(
            action=f"{self.entity}.history",
            outcome=audit.Outcome.SUCCESS,
            request=request,
            resource_type=self.entity,
            resource_id=instance.pk,
            metadata=self.audit_metadata(instance),
        )
        revisions = RecordRevision.objects.filter(entity=self.entity, object_id=instance.pk)
        return Response(RevisionSerializer(revisions, many=True).data)

    # --- lectures auditées --------------------------------------------------
    def list(self, request, *args, **kwargs):
        response = super().list(request, *args, **kwargs)
        audit.record(
            action=f"{self.entity}.list",
            outcome=audit.Outcome.SUCCESS,
            request=request,
            resource_type=self.entity,
            metadata={k: v for k, v in request.query_params.items() if k in ("patient",)},
        )
        return response

    def retrieve(self, request, *args, **kwargs):
        instance = self.get_object()
        audit.record(
            action=f"{self.entity}.read",
            outcome=audit.Outcome.SUCCESS,
            request=request,
            resource_type=self.entity,
            resource_id=instance.pk,
            metadata=self.audit_metadata(instance),
        )
        return Response(self.get_serializer(instance).data)
