from django.db.models import Q
from django.utils.dateparse import parse_date
from rest_framework import mixins, serializers, viewsets
from rest_framework.response import Response

from apps.accounts.permissions import IsAdministrator
from apps.accounts.roles import Role
from apps.core.utils import is_uuid

from . import services
from .models import AuditLog


class AuditLogSerializer(serializers.ModelSerializer):
    actor_id = serializers.UUIDField(read_only=True)
    actor_email = serializers.EmailField(source="actor.email", read_only=True, default=None)
    actor_name = serializers.SerializerMethodField()
    structure_id = serializers.UUIDField(read_only=True)
    structure_name = serializers.CharField(source="structure.name", read_only=True, default=None)
    structure_code = serializers.CharField(source="structure.code", read_only=True, default=None)

    def get_actor_name(self, obj) -> str | None:
        if obj.actor is None:
            return None
        return f"{obj.actor.first_name} {obj.actor.last_name}".strip() or None

    class Meta:
        model = AuditLog
        fields = (
            "id",
            "occurred_at",
            "actor_id",
            "actor_email",
            "actor_name",
            "actor_role",
            "structure_id",
            "structure_name",
            "structure_code",
            "action",
            "resource_type",
            "resource_id",
            "outcome",
            "ip_address",
            "metadata",
        )
        read_only_fields = fields


class AuditLogViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, viewsets.GenericViewSet):
    """Journal d'audit (lecture seule).

    Super-administrateur : tout le journal (filtre `structure` possible).
    Administrateur de structure : évènements rattachés à sa structure (dossiers de
    ses patientes, y compris les accès externes) et actions des comptes de sa
    structure ; jamais ceux d'une autre structure (cloisonnement côté serveur).
    Filtres : `action` (préfixe, ex. « patient. »), `outcome`, `actor`, `actor_role`,
    `structure`, `resource_type`, `resource_id`, `from`, `to` (AAAA-MM-JJ), `search`
    (action, e-mail ou nom de l'acteur, identifiant de ressource).
    La consultation du journal est elle-même journalisée.
    """

    queryset = AuditLog.objects.none()  # schéma OpenAPI
    serializer_class = AuditLogSerializer
    permission_classes = [IsAdministrator]

    def get_queryset(self):
        user = self.request.user
        qs = AuditLog.objects.select_related("actor", "structure")
        p = self.request.query_params
        if user.role != Role.SUPER_ADMIN:
            if not user.structure_id:
                return qs.none()
            qs = qs.filter(
                Q(structure_id=user.structure_id) | Q(actor__structure_id=user.structure_id)
            )
        elif p.get("structure") and is_uuid(p["structure"]):
            qs = qs.filter(structure_id=p["structure"])
        if self.action != "list":
            return qs
        if p.get("action"):
            qs = qs.filter(action__startswith=p["action"])
        if p.get("outcome"):
            qs = qs.filter(outcome=p["outcome"])
        if p.get("actor") and is_uuid(p["actor"]):
            qs = qs.filter(actor_id=p["actor"])
        if p.get("actor_role"):
            qs = qs.filter(actor_role=p["actor_role"])
        if p.get("search"):
            term = p["search"].strip()[:100]
            qs = qs.filter(
                Q(action__icontains=term)
                | Q(actor__email__icontains=term)
                | Q(actor__last_name__icontains=term)
                | Q(actor__first_name__icontains=term)
                | Q(resource_id__icontains=term)
            )
        if p.get("resource_type"):
            qs = qs.filter(resource_type=p["resource_type"])
        if p.get("resource_id"):
            qs = qs.filter(resource_id=p["resource_id"])
        if p.get("from") and parse_date(p["from"]):
            qs = qs.filter(occurred_at__date__gte=parse_date(p["from"]))
        if p.get("to") and parse_date(p["to"]):
            qs = qs.filter(occurred_at__date__lte=parse_date(p["to"]))
        return qs

    def list(self, request, *args, **kwargs):
        services.record(
            action="audit.list",
            outcome=services.Outcome.SUCCESS,
            request=request,
            metadata={k: v for k, v in request.query_params.items() if k != "page"},
        )
        return super().list(request, *args, **kwargs)

    def retrieve(self, request, *args, **kwargs):
        instance = self.get_object()
        services.record(
            action="audit.read",
            outcome=services.Outcome.SUCCESS,
            request=request,
            resource_type="audit_log",
            resource_id=instance.pk,
            structure_id=request.user.structure_id,
        )
        return Response(self.get_serializer(instance).data)
