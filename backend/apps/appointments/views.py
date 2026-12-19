from django.core.exceptions import ObjectDoesNotExist
from django.db.models import Q
from django.db.models.functions import Coalesce
from django.utils import timezone
from django.utils.dateparse import parse_date
from drf_spectacular.utils import extend_schema, inline_serializer
from rest_framework import mixins, serializers, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response

from apps.accounts.permissions import HasRole
from apps.accounts.roles import FIELD_CLINICIANS, PATIENTS, Role
from apps.audit import services as audit
from apps.audit.mixins import AuditDeniedMixin
from apps.audit.models import AuditLog
from apps.core import records
from apps.core.utils import is_uuid
from apps.notifications import services as notifications
from apps.patients import policies
from apps.patients.models import Patient
from apps.structures.models import Structure

from .models import Appointment

S = Appointment.Status
ENTITY = "appointment"


def _person(user) -> str | None:
    if user is None:
        return None
    return f"{user.first_name} {user.last_name}".strip() or None


def reference_of(appointment) -> str:
    """Référence courte, stable et lisible, dérivée de l'identifiant (aucun stockage)."""
    return "RDV-" + appointment.pk.hex[:8].upper()


class AppointmentSerializer(serializers.ModelSerializer):
    structure_name = serializers.CharField(source="structure.name", read_only=True)
    reference = serializers.SerializerMethodField()
    patient_record_number = serializers.CharField(
        source="patient.record_number", read_only=True, default=None
    )
    patient_name = serializers.SerializerMethodField()
    handled_by_name = serializers.SerializerMethodField()
    requested_by_name = serializers.SerializerMethodField()
    requested_by_role = serializers.CharField(source="requested_by.role", read_only=True)

    def get_reference(self, obj) -> str:
        return reference_of(obj)

    def get_patient_name(self, obj) -> str | None:
        if obj.patient_id:
            return f"{obj.patient.first_name} {obj.patient.last_name}".strip()
        return _person(obj.patient_account)

    def get_handled_by_name(self, obj) -> str | None:
        return _person(obj.handled_by)

    def get_requested_by_name(self, obj) -> str | None:
        return _person(obj.requested_by)

    class Meta:
        model = Appointment
        fields = (
            "id",
            "reference",
            "structure",
            "structure_name",
            "patient",
            "patient_record_number",
            "patient_name",
            "patient_account",
            "requested_by_name",
            "requested_by_role",
            "handled_by",
            "handled_by_name",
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


class CancelSerializer(serializers.Serializer):
    reason = serializers.CharField(max_length=500, required=False, allow_blank=True)


class HistoryEntrySerializer(serializers.Serializer):
    occurred_at = serializers.DateTimeField()
    action = serializers.CharField()
    from_status = serializers.CharField(allow_null=True)
    to_status = serializers.CharField(allow_null=True)
    actor_name = serializers.CharField(allow_null=True)
    actor_role = serializers.CharField()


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
    Filtres : `status` (une ou plusieurs valeurs séparées par des virgules),
    `upcoming=true`, `from` / `to` (AAAA-MM-JJ, sur le créneau retenu sinon souhaité),
    `structure`, `handled_by`, `patient`, `search` (n° de dossier, nom, motif,
    référence RDV-…), `ordering` (`date`, `-date`, `status`, `-created_at`).
    """

    queryset = Appointment.objects.none()  # schéma OpenAPI
    serializer_class = AppointmentSerializer
    permission_classes = [IsPatientOrFieldClinician]
    audit_resource_type = ENTITY

    def get_queryset(self):
        qs = self._scope()
        return self._filter(qs).select_related(
            "structure", "patient", "patient_account", "handled_by", "requested_by"
        )

    def _scope(self):
        user = self.request.user
        if user.role == Role.PATIENTE:
            # Rendez-vous demandés par la patiente, et ceux fixés sur son dossier, y compris
            # avant la liaison de son compte (patient_account vide à la création).
            return Appointment.objects.filter(Q(patient_account=user) | Q(patient__user=user))
        return Appointment.objects.filter(structure_id=user.structure_id)

    def _filter(self, qs):
        params = self.request.query_params
        qs = qs.annotate(slot=Coalesce("scheduled_start", "requested_start"))
        if params.get("status"):
            qs = qs.filter(status__in=[v for v in params["status"].split(",") if v])
        if params.get("upcoming") == "true":
            qs = qs.filter(slot__gte=timezone.now())
        if params.get("from") and parse_date(params["from"]):
            qs = qs.filter(slot__date__gte=parse_date(params["from"]))
        if params.get("to") and parse_date(params["to"]):
            qs = qs.filter(slot__date__lte=parse_date(params["to"]))
        for param, field in (
            ("structure", "structure_id"),
            ("handled_by", "handled_by_id"),
            ("patient", "patient_id"),
        ):
            if params.get(param) and is_uuid(params[param]):
                qs = qs.filter(**{field: params[param]})
        term = params.get("search", "").strip()[:100]
        if term:
            q = (
                Q(patient__record_number__icontains=term)
                | Q(patient__last_name__icontains=term)
                | Q(patient__first_name__icontains=term)
                | Q(patient_account__last_name__icontains=term)
                | Q(patient_account__first_name__icontains=term)
                | Q(reason__icontains=term)
            )
            ref = term.upper().removeprefix("RDV-")
            if 4 <= len(ref) <= 8 and all(ch in "0123456789ABCDEF" for ch in ref):
                q |= Q(id__startswith=ref.lower())
            qs = qs.filter(q)
        ordering = {
            "date": ("slot",),
            "-date": ("-slot",),
            "status": ("status", "slot"),
            "-created_at": ("-created_at",),
        }.get(params.get("ordering", ""))
        return qs.order_by(*ordering) if ordering else qs.order_by("-slot")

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
                actor=self.request.user,
                patient=appointment.patient,
                status=appointment.status,
            )
        else:
            self._notify_patient(appointment, "Un rendez-vous a été fixé")
        return Response(AppointmentSerializer(appointment).data, status=201)

    def _notify_patient(self, appointment, title):
        account = appointment.patient_account or (
            appointment.patient.user if appointment.patient_id else None
        )
        if account is not None:
            notifications.notify(
                [account],
                kind=notifications.Kind.APPOINTMENT,
                title=title,
                resource_type=ENTITY,
                resource_id=appointment.pk,
                actor=self.request.user,
                patient=appointment.patient,
                status=appointment.status,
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

    @extend_schema(request=CancelSerializer, responses={200: AppointmentSerializer})
    @action(detail=True, methods=["post"])
    def cancel(self, request, pk=None):
        """Annulation par la patiente (ses rendez-vous) ou par la structure.

        Le motif (`reason`) est obligatoire pour la structure, facultatif pour la patiente."""
        appointment = self.get_object()
        payload = CancelSerializer(data=request.data)
        payload.is_valid(raise_exception=True)
        reason = payload.validated_data.get("reason", "").strip()
        changes = {"status": S.CANCELLED}
        if request.user.role in FIELD_CLINICIANS:
            if not reason:
                raise ValidationError({"reason": ["Le motif d'annulation est obligatoire."]})
            changes.update(response_note=reason, handled_by=request.user)
        elif reason:
            changes["response_note"] = reason
        appointment = self._move(appointment, (S.REQUESTED, S.CONFIRMED), changes, "cancel")
        if request.user.role == Role.PATIENTE:
            notifications.notify(
                notifications.users_with_roles(
                    FIELD_CLINICIANS, structure_id=appointment.structure_id
                ),
                kind=notifications.Kind.APPOINTMENT,
                title="Rendez-vous annulé par la patiente",
                resource_type=ENTITY,
                resource_id=appointment.pk,
                actor=self.request.user,
                patient=appointment.patient,
                status=appointment.status,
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

    @extend_schema(
        responses={
            200: inline_serializer(
                "AppointmentStats",
                {
                    "today": serializers.IntegerField(),
                    "requested": serializers.IntegerField(),
                    "confirmed_upcoming": serializers.IntegerField(),
                    "cancelled": serializers.IntegerField(),
                },
            )
        }
    )
    @action(detail=False, methods=["get"])
    def stats(self, request):
        """Indicateurs du périmètre du compte (mêmes règles d'accès que la liste)."""
        qs = self._scope().annotate(slot=Coalesce("scheduled_start", "requested_start"))
        today = timezone.localdate()
        return Response(
            {
                "today": qs.filter(slot__date=today, status__in=[S.REQUESTED, S.CONFIRMED]).count(),
                "requested": qs.filter(status=S.REQUESTED).count(),
                "confirmed_upcoming": qs.filter(
                    status=S.CONFIRMED, slot__gte=timezone.now()
                ).count(),
                "cancelled": qs.filter(status=S.CANCELLED).count(),
            }
        )

    @extend_schema(responses={200: HistoryEntrySerializer(many=True)})
    @action(detail=True, methods=["get"])
    def history(self, request, pk=None):
        """Historique des statuts, reconstitué depuis le journal d'audit (ajout seul)."""
        appointment = self.get_object()
        entries = (
            AuditLog.objects.filter(
                resource_type=ENTITY,
                resource_id=str(appointment.pk),
                outcome=audit.Outcome.SUCCESS,
            )
            .exclude(action__in=[f"{ENTITY}.read", f"{ENTITY}.list"])
            .select_related("actor")
            .order_by("occurred_at")
        )
        data = [
            {
                "occurred_at": e.occurred_at,
                "action": e.action.removeprefix(f"{ENTITY}."),
                "from_status": e.metadata.get("from"),
                "to_status": e.metadata.get("to")
                or (
                    S.REQUESTED
                    if e.action.endswith(".create") and e.actor_role == Role.PATIENTE
                    else S.CONFIRMED
                    if e.action.endswith(".create")
                    else None
                ),
                "actor_name": _person(e.actor),
                "actor_role": e.actor_role,
            }
            for e in entries
        ]
        return Response(HistoryEntrySerializer(data, many=True).data)


class _Saver:
    """Adaptateur minimal pour réutiliser `core.records.create` hors ModelSerializer."""

    def __init__(self, model, **fields):
        self.model = model
        self.fields = {k: v for k, v in fields.items() if not (k == "id" and v is None)}

    def save(self, **extra):
        return self.model.objects.create(**self.fields, **extra)
