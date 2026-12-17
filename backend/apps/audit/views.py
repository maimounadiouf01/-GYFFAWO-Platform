from django.utils.dateparse import parse_date
from rest_framework import mixins, serializers, viewsets

from apps.accounts.permissions import IsAdministrator
from apps.accounts.roles import Role
from apps.core.utils import is_uuid

from . import services
from .models import AuditLog


class AuditLogSerializer(serializers.ModelSerializer):
    actor_id = serializers.UUIDField(read_only=True)
    actor_email = serializers.EmailField(source="actor.email", read_only=True, default=None)

    class Meta:
        model = AuditLog
        fields = (
            "id",
            "occurred_at",
            "actor_id",
            "actor_email",
            "actor_role",
            "action",
            "resource_type",
            "resource_id",
            "outcome",
            "ip_address",
            "metadata",
        )
        read_only_fields = fields


class AuditLogViewSet(mixins.ListModelMixin, viewsets.GenericViewSet):
    """Journal d'audit (lecture seule).

    Super-administrateur : tout le journal. Administrateur de structure : actions des
    comptes de sa structure. Filtres : `action` (préfixe), `outcome`, `actor`,
    `resource_type`, `resource_id`, `from`, `to` (AAAA-MM-JJ).
    La consultation du journal est elle-même journalisée.
    """

    serializer_class = AuditLogSerializer
    permission_classes = [IsAdministrator]

    def get_queryset(self):
        user = self.request.user
        qs = AuditLog.objects.select_related("actor")
        if user.role != Role.SUPER_ADMIN:
            qs = qs.filter(actor__structure_id=user.structure_id)
        p = self.request.query_params
        if p.get("action"):
            qs = qs.filter(action__startswith=p["action"])
        if p.get("outcome"):
            qs = qs.filter(outcome=p["outcome"])
        if p.get("actor") and is_uuid(p["actor"]):
            qs = qs.filter(actor_id=p["actor"])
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
