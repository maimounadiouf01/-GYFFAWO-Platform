from django.utils import timezone
from drf_spectacular.utils import extend_schema
from rest_framework import serializers
from rest_framework.decorators import action
from rest_framework.response import Response

from apps.accounts.roles import FIELD_CLINICIANS
from apps.care.framework import PatientRecordViewSet
from apps.care.serializers import COMMON_FIELDS, COMMON_READ_ONLY, PatientRecordSerializer
from apps.core import records
from apps.notifications import services as notifications

from .models import MedicalAlert


class MedicalAlertSerializer(PatientRecordSerializer):
    acknowledged_by_id = serializers.UUIDField(read_only=True)
    resolved_by_id = serializers.UUIDField(read_only=True)

    class Meta:
        model = MedicalAlert
        fields = COMMON_FIELDS + (
            "consultation",
            "source",
            "protocol_version",
            "severity",
            "title",
            "description",
            "state",
            "acknowledged_at",
            "acknowledged_by_id",
            "resolved_at",
            "resolved_by_id",
            "resolution_note",
        )
        read_only_fields = COMMON_READ_ONLY + (
            "source",
            "protocol_version",
            "state",
            "acknowledged_at",
            "acknowledged_by_id",
            "resolved_at",
            "resolved_by_id",
            "resolution_note",
        )


class ResolveSerializer(serializers.Serializer):
    resolution_note = serializers.CharField(max_length=2000, allow_blank=True, required=False)


class MedicalAlertViewSet(PatientRecordViewSet):
    """Alertes / signes de danger signalés par les professionnels.

    Filtres supplémentaires : `?state=open|acknowledged|resolved`, `?severity=`.
    """

    model = MedicalAlert
    serializer_class = MedicalAlertSerializer
    entity = "alert"

    def get_queryset(self):
        qs = super().get_queryset()
        for param in ("state", "severity"):
            if self.request.query_params.get(param):
                qs = qs.filter(**{param: self.request.query_params[param]})
        return qs

    def check_update_allowed(self, instance, data):
        super().check_update_allowed(instance, data)
        if instance.state == MedicalAlert.State.RESOLVED:
            from apps.core.exceptions import Locked

            raise Locked("Alerte résolue : non modifiable.")

    def perform_create(self, serializer):
        super().perform_create(serializer)
        alert = serializer.instance
        notifications.notify(
            notifications.users_with_roles(
                FIELD_CLINICIANS, structure_id=alert.patient.structure_id
            ),
            kind=notifications.Kind.ALERT,
            title="Nouvelle alerte" + (" critique" if alert.severity == "critical" else ""),
            body="Une alerte a été signalée dans un dossier de votre structure.",
            resource_type="alert",
            resource_id=alert.pk,
            actor=self.request.user,
            patient=alert.patient,
            status=alert.state,
        )

    @extend_schema(request=None, responses={200: MedicalAlertSerializer})
    @action(detail=True, methods=["post"])
    def acknowledge(self, request, pk=None):
        alert = self.get_object()
        self.check_can_write(alert)
        alert = records.transition(
            alert,
            user=request.user,
            entity=self.entity,
            field="state",
            allowed_from=(MedicalAlert.State.OPEN,),
            changes={
                "state": MedicalAlert.State.ACKNOWLEDGED,
                "acknowledged_at": timezone.now(),
                "acknowledged_by": request.user,
            },
            action="acknowledge",
            request=request,
        )
        return Response(self.get_serializer(alert).data)

    @extend_schema(request=ResolveSerializer, responses={200: MedicalAlertSerializer})
    @action(detail=True, methods=["post"])
    def resolve(self, request, pk=None):
        alert = self.get_object()
        self.check_can_write(alert)
        payload = ResolveSerializer(data=request.data)
        payload.is_valid(raise_exception=True)
        alert = records.transition(
            alert,
            user=request.user,
            entity=self.entity,
            field="state",
            allowed_from=(MedicalAlert.State.OPEN, MedicalAlert.State.ACKNOWLEDGED),
            changes={
                "state": MedicalAlert.State.RESOLVED,
                "resolved_at": timezone.now(),
                "resolved_by": request.user,
                "resolution_note": payload.validated_data.get("resolution_note", ""),
            },
            action="resolve",
            request=request,
        )
        return Response(self.get_serializer(alert).data)
