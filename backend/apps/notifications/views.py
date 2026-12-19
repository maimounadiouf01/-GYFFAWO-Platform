from django.utils import timezone
from django.utils.dateparse import parse_date
from drf_spectacular.utils import extend_schema, inline_serializer
from rest_framework import mixins, serializers, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response

from .models import Notification


class NotificationSerializer(serializers.ModelSerializer):
    is_read = serializers.SerializerMethodField()
    actor_name = serializers.SerializerMethodField()
    structure_name = serializers.CharField(source="structure.name", read_only=True, default=None)

    class Meta:
        model = Notification
        fields = (
            "id",
            "kind",
            "title",
            "body",
            "resource_type",
            "resource_id",
            "created_at",
            "read_at",
            "is_read",
            "actor_name",
            "actor_role",
            "structure_name",
            "record_number",
            "status",
        )
        read_only_fields = fields

    def get_is_read(self, obj) -> bool:
        return obj.read_at is not None

    def get_actor_name(self, obj) -> str | None:
        if obj.actor is None:
            return None
        return f"{obj.actor.first_name} {obj.actor.last_name}".strip() or None


class NotificationViewSet(mixins.ListModelMixin, viewsets.GenericViewSet):
    """Notifications du compte connecté (tous profils).

    Filtres : `unread=true` (non lues), `read=true` (lues), `kind` (type, plusieurs
    valeurs séparées par des virgules), `from` / `to` (AAAA-MM-JJ)."""

    queryset = Notification.objects.none()  # schéma OpenAPI
    serializer_class = NotificationSerializer

    def get_queryset(self):
        p = self.request.query_params
        qs = Notification.objects.filter(recipient=self.request.user).select_related(
            "actor", "structure"
        )
        if p.get("unread") == "true":
            qs = qs.filter(read_at__isnull=True)
        elif p.get("read") == "true":
            qs = qs.filter(read_at__isnull=False)
        if p.get("kind"):
            qs = qs.filter(kind__in=[k for k in p["kind"].split(",") if k])
        if p.get("from") and parse_date(p["from"]):
            qs = qs.filter(created_at__date__gte=parse_date(p["from"]))
        if p.get("to") and parse_date(p["to"]):
            qs = qs.filter(created_at__date__lte=parse_date(p["to"]))
        return qs

    @extend_schema(
        responses={200: inline_serializer("UnreadCount", {"unread": serializers.IntegerField()})}
    )
    @action(detail=False, methods=["get"], url_path="unread-count")
    def unread_count(self, request):
        count = Notification.objects.filter(recipient=request.user, read_at__isnull=True).count()
        return Response({"unread": count})

    @extend_schema(request=None, responses={200: NotificationSerializer})
    @action(detail=True, methods=["post"])
    def read(self, request, pk=None):
        notification = self.get_object()
        if notification.read_at is None:
            notification.read_at = timezone.now()
            notification.save(update_fields=["read_at"])
        return Response(NotificationSerializer(notification).data)

    @extend_schema(
        request=None,
        responses={200: inline_serializer("MarkedRead", {"marked": serializers.IntegerField()})},
    )
    @action(detail=False, methods=["post"], url_path="read-all")
    def read_all(self, request):
        marked = Notification.objects.filter(recipient=request.user, read_at__isnull=True).update(
            read_at=timezone.now()
        )
        return Response({"marked": marked})
