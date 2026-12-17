from django.core.exceptions import ObjectDoesNotExist
from django.utils import timezone
from drf_spectacular.utils import extend_schema
from rest_framework import mixins, serializers, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response

from apps.accounts.permissions import HasRole
from apps.accounts.roles import FIELD_CLINICIANS, PATIENTS, Role
from apps.audit.mixins import AuditDeniedMixin
from apps.core import records
from apps.core.utils import is_uuid
from apps.notifications import services as notifications
from apps.patients import policies
from apps.patients.models import Patient
from apps.structures.models import Structure

from .models import Appointment

S = Appointment.Status
ENTITY = "appointment"


class AppointmentSerializer(serializers.ModelSerializer):
    structure_name = serializers.CharField(source="structure.name", read_only=True)

    class Meta:
        model = Appointment
        fields = (
            "id",
            "structure",
            "structure_name",
            "patient",
            "patient_account",
            "requested_start",
            "scheduled_start",
            "reason",
            "status",
            "response_note",
            "version",
            "created_at",
            "updated_at",
        )
        read_only_fields = fields


class PatientRequestSerializer(serializers.Serializer):
    """Demande faite par une patiente depuis son espace."""

    id = serializers.UUIDField(required=False)
    structure = serializers.PrimaryKeyRelatedField(
        queryset=Structure.objects.filter(is_active=True)
    )
    requested_start = serializers.DateTimeField()
    reason = serializers.CharField(max_length=300, required=False, allow_blank=True)

    def validate_requested_start(self, value):
        if value <= timezone.now():
            raise serializers.ValidationError("Le créneau doit être dans le futur.")
        return value


class ClinicianCreateSerializer(serializers.Serializer):
    """Rendez-vous fixé par un soignant pour une patiente de son périmètre."""

    id = serializers.UUIDField(required=False)
    patient = serializers.PrimaryKeyRelatedField(queryset=Patient.objects.none())
    scheduled_start = serializers.DateTimeField()
    reason = serializers.CharField(max_length=300, required=False, allow_blank=True)

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        request = self.context.get("request")
        if request is not None:
            self.fields["patient"].queryset = policies.writable_patients(request.user)


class DecisionSerializer(serializers.Serializer):
    scheduled_start = serializers.DateTimeField(required=False)
    response_note = serializers.CharField(max_length=500, required=False, allow_blank=True)


class IsPatientOrFieldClinician(HasRole):
    allowed_roles = PATIENTS | FIELD_CLINICIANS


class AppointmentViewSet(
    AuditDeniedMixin,
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    mixins.CreateModelMixin,
    viewsets.GenericViewSet,
):
    """Rendez-vous.

    - Patiente : ses propres rendez-vous ; POST = demande (structure, créneau souhaité).
    - Sage-femme / infirmier·ère : rendez-vous de sa structure ; POST = rendez-vous confirmé.
    Filtres : `?status=`, `?upcoming=true`.
    """

    queryset = Appointment.objects.none()  # schéma OpenAPI
    serializer_class = AppointmentSerializer
    permission_classes = [IsPatientOrFieldClinician]
    audit_resource_type = ENTITY

    def get_queryset(self):
        user = self.request.user
        if user.role == Role.PATIENTE:
            qs = Appointment.objects.filter(patient_account=user)
        else:
            qs = Appointment.objects.filter(structure_id=user.structure_id)
        params = self.request.query_params
        if params.get("status"):
            qs = qs.filter(status=params["status"])
        if params.get("upcoming") == "true":
            qs = qs.filter(requested_start__gte=timezone.now())
        return qs.select_related("structure")

    def get_serializer_class(self):
        if self.action == "create":
            if self.request.user.role == Role.PATIENTE:
                return PatientRequestSerializer
            return ClinicianCreateSerializer
        return AppointmentSerializer

    @extend_schema(request=PatientRequestSerializer, responses={201: AppointmentSerializer})
    def create(self, request, *args, **kwargs):
        user = request.user
        existing = None
        if is_uuid(request.data.get("id")):
            existing = self.get_queryset().filter(pk=request.data["id"]).first()
        if existing is not None:  # rejeu idempotent (hors ligne)
            return Response(AppointmentSerializer(existing).data)
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        if user.role == Role.PATIENTE:
            try:
                record = user.patient_record
            except ObjectDoesNotExist:
                record = None
            linked = record if record and record.structure_id == data["structure"].pk else None
            fields = {
                "structure": data["structure"],
                "patient": linked,
                "patient_account": user,
                "requested_start": data["requested_start"],
                "status": S.REQUESTED,
            }
        else:
            patient = data["patient"]
            fields = {
                "structure_id": user.structure_id,
                "patient": patient,
                "patient_account_id": patient.user_id,
                "requested_start": data["scheduled_start"],
                "scheduled_start": data["scheduled_start"],
                "status": S.CONFIRMED,
                "handled_by": user,
            }
        appointment = records.create(
            _Saver(Appointment, id=data.get("id"), reason=data.get("reason", ""), **fields),
            user=user,
            entity=ENTITY,
            request=request,
            requested_by=user,
        )
        if user.role == Role.PATIENTE:
            notifications.notify(
                notifications.users_with_roles(
                    FIELD_CLINICIANS, structure_id=appointment.structure_id
                ),
                kind=notifications.Kind.APPOINTMENT,
                title="Nouvelle demande de rendez-vous",
                resource_type=ENTITY,
                resource_id=appointment.pk,
            )
        else:
            self._notify_patient(appointment, "Un rendez-vous a été fixé")
        return Response(AppointmentSerializer(appointment).data, status=201)

    def _notify_patient(self, appointment, title):
        if appointment.patient_account_id:
            notifications.notify(
                [appointment.patient_account],
                kind=notifications.Kind.APPOINTMENT,
                title=title,
                resource_type=ENTITY,
                resource_id=appointment.pk,
            )

    def _staff_only(self):
        if self.request.user.role not in FIELD_CLINICIANS:
            self.permission_denied(self.request, "Réservé à la structure.")

    def _move(self, appointment, allowed, changes, name):
        return records.transition(
            appointment,
            user=self.request.user,
            entity=ENTITY,
            field="status",
            allowed_from=allowed,
            changes=changes,
            action=name,
            request=self.request,
        )

    @extend_schema(request=DecisionSerializer, responses={200: AppointmentSerializer})
    @action(detail=True, methods=["post"])
    def confirm(self, request, pk=None):
        """Confirme (éventuellement sur un autre créneau : `scheduled_start`)."""
        self._staff_only()
        appointment = self.get_object()
        payload = DecisionSerializer(data=request.data)
        payload.is_valid(raise_exception=True)
        appointment = self._move(
            appointment,
            (S.REQUESTED, S.CONFIRMED),
            {
                "status": S.CONFIRMED,
                "scheduled_start": payload.validated_data.get(
                    "scheduled_start", appointment.requested_start
                ),
                "response_note": payload.validated_data.get("response_note", ""),
                "handled_by": request.user,
            },
            "confirm",
        )
        self._notify_patient(appointment, "Votre rendez-vous est confirmé")
        return Response(AppointmentSerializer(appointment).data)

    @extend_schema(request=DecisionSerializer, responses={200: AppointmentSerializer})
    @action(detail=True, methods=["post"])
    def decline(self, request, pk=None):
        self._staff_only()
        appointment = self.get_object()
        payload = DecisionSerializer(data=request.data)
        payload.is_valid(raise_exception=True)
        appointment = self._move(
            appointment,
            (S.REQUESTED,),
            {
                "status": S.DECLINED,
                "response_note": payload.validated_data.get("response_note", ""),
                "handled_by": request.user,
            },
            "decline",
        )
        self._notify_patient(appointment, "Votre demande de rendez-vous n'a pas pu être retenue")
        return Response(AppointmentSerializer(appointment).data)

    @extend_schema(request=None, responses={200: AppointmentSerializer})
    @action(detail=True, methods=["post"])
    def cancel(self, request, pk=None):
        """Annulation par la patiente (ses rendez-vous) ou par la structure."""
        appointment = self.get_object()
        appointment = self._move(
            appointment, (S.REQUESTED, S.CONFIRMED), {"status": S.CANCELLED}, "cancel"
        )
        if request.user.role == Role.PATIENTE:
            notifications.notify(
                notifications.users_with_roles(
                    FIELD_CLINICIANS, structure_id=appointment.structure_id
                ),
                kind=notifications.Kind.APPOINTMENT,
                title="Rendez-vous annulé par la patiente",
                resource_type=ENTITY,
                resource_id=appointment.pk,
            )
        else:
            self._notify_patient(appointment, "Votre rendez-vous a été annulé")
        return Response(AppointmentSerializer(appointment).data)

    @extend_schema(request=None, responses={200: AppointmentSerializer})
    @action(detail=True, methods=["post"])
    def complete(self, request, pk=None):
        self._staff_only()
        appointment = self._move(
            self.get_object(), (S.CONFIRMED,), {"status": S.COMPLETED}, "complete"
        )
        return Response(AppointmentSerializer(appointment).data)

    @extend_schema(request=None, responses={200: AppointmentSerializer})
    @action(detail=True, methods=["post"], url_path="no-show")
    def no_show(self, request, pk=None):
        self._staff_only()
        appointment = self._move(
            self.get_object(), (S.CONFIRMED,), {"status": S.NO_SHOW}, "no_show"
        )
        return Response(AppointmentSerializer(appointment).data)


class _Saver:
    """Adaptateur minimal pour réutiliser `core.records.create` hors ModelSerializer."""

    def __init__(self, model, **fields):
        self.model = model
        self.fields = {k: v for k, v in fields.items() if not (k == "id" and v is None)}

    def save(self, **extra):
        return self.model.objects.create(**self.fields, **extra)
