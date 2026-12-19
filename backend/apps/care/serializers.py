from rest_framework import serializers

from apps.patients import policies
from apps.patients.models import Patient
from apps.structures.models import Structure

from . import models as m

COMMON_FIELDS = (
    "id",
    "patient",
    "status",
    "void_reason",
    "recorded_by_id",
    "version",
    "created_at",
    "updated_at",
)
COMMON_READ_ONLY = (
    "status",
    "void_reason",
    "recorded_by_id",
    "version",
    "created_at",
    "updated_at",
)
# Relations qui doivent appartenir à la MÊME patiente que l'enregistrement.
SAME_PATIENT_RELATIONS = ("consultation", "pregnancy", "document")


class PatientRecordSerializer(serializers.ModelSerializer):
    """Base des données du dossier : `id` fourni par le client (hors ligne),
    patiente limitée aux dossiers accessibles, cohérence des liens vérifiée."""

    id = serializers.UUIDField(required=False)
    patient = serializers.PrimaryKeyRelatedField(queryset=Patient.objects.none())
    recorded_by_id = serializers.UUIDField(read_only=True)

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        request = self.context.get("request")
        if request is not None and "patient" in self.fields:
            self.fields["patient"].queryset = policies.visible_patients(request.user)

    def validate_id(self, value):
        if self.instance is not None and value != self.instance.pk:
            raise serializers.ValidationError("L'identifiant ne peut pas être modifié.")
        return value

    def validate(self, attrs):
        patient = attrs.get("patient")
        if self.instance is not None:
            if patient is not None and patient.pk != self.instance.patient_id:
                raise serializers.ValidationError({"patient": ["La patiente ne peut pas changer."]})
            patient_id = self.instance.patient_id
        else:
            patient_id = patient.pk if patient else None
        for name in SAME_PATIENT_RELATIONS:
            related = attrs.get(name)
            if related is not None and related.patient_id != patient_id:
                raise serializers.ValidationError({name: ["N'appartient pas à cette patiente."]})
        return attrs


def _serializer(model, fields, read_only=(), extra_attrs=None):
    meta = type(
        "Meta",
        (),
        {
            "model": model,
            "fields": COMMON_FIELDS + tuple(fields),
            "read_only_fields": COMMON_READ_ONLY + tuple(read_only),
        },
    )
    return type(f"{model.__name__}Serializer", (PatientRecordSerializer,), {"Meta": meta})


MedicalProfileSerializer = _serializer(
    m.MedicalProfile, ("blood_group", "rhesus", "allergies", "chronic_conditions", "notes")
)
AntecedentSerializer = _serializer(
    m.Antecedent, ("category", "label", "details", "onset_date", "extra")
)
PregnancySerializer = _serializer(
    m.Pregnancy,
    (
        "state",
        "last_menstrual_period",
        "estimated_due_date",
        "gravidity",
        "parity",
        "end_date",
        "outcome",
        "notes",
        "extra",
    ),
)
VitalSignsSerializer = _serializer(
    m.VitalSigns,
    (
        "consultation",
        "measured_at",
        "systolic_bp",
        "diastolic_bp",
        "pulse",
        "temperature_c",
        "weight_kg",
        "height_cm",
        "fundal_height_cm",
        "fetal_heart_rate",
        "notes",
        "extra",
    ),
)
ExamResultSerializer = _serializer(
    m.ExamResult, ("consultation", "category", "name", "performed_on", "result", "document")
)
PrescriptionSerializer = _serializer(
    m.Prescription,
    (
        "consultation",
        "medication",
        "dosage",
        "frequency",
        "duration",
        "instructions",
        "stopped_at",
        "shared_with_patient",
    ),
)
CareInstructionSerializer = _serializer(
    m.CareInstruction, ("consultation", "title", "content", "visible_to_patient")
)


class ConsultationSerializer(PatientRecordSerializer):
    structure_id = serializers.UUIDField(read_only=True)
    validated_by_id = serializers.UUIDField(read_only=True)

    class Meta:
        model = m.Consultation
        fields = COMMON_FIELDS + (
            "kind",
            "pregnancy",
            "structure_id",
            "occurred_at",
            "reason",
            "history",
            "symptoms",
            "examination",
            "assessment",
            "plan",
            "extra",
            "shared_with_patient",
            "patient_summary",
            "validated_at",
            "validated_by_id",
        )
        read_only_fields = COMMON_READ_ONLY + ("structure_id", "validated_at", "validated_by_id")


class ReferralSerializer(PatientRecordSerializer):
    from_structure_id = serializers.UUIDField(read_only=True)
    to_structure = serializers.PrimaryKeyRelatedField(
        queryset=Structure.objects.filter(is_active=True),
        allow_null=True,
        required=False,
    )

    class Meta:
        model = m.Referral
        fields = COMMON_FIELDS + (
            "consultation",
            "teleexpertise_request",
            "decision",
            "state",
            "from_structure_id",
            "to_structure",
            "destination_label",
            "reason",
            "notes",
            "sent_at",
            "received_at",
            "completed_at",
        )
        read_only_fields = COMMON_READ_ONLY + (
            "state",
            "from_structure_id",
            "sent_at",
            "received_at",
            "completed_at",
        )

    def validate(self, attrs):
        attrs = super().validate(attrs)
        decision = attrs.get("decision", getattr(self.instance, "decision", None))
        to_structure = attrs.get("to_structure", getattr(self.instance, "to_structure", None))
        label = attrs.get("destination_label", getattr(self.instance, "destination_label", ""))
        if decision in m.Referral.TRANSFER_DECISIONS and not (to_structure or label):
            raise serializers.ValidationError(
                {"to_structure": ["Une référence exige une structure (ou une destination)."]}
            )
        request = self.context.get("request")
        if to_structure and request and to_structure.pk == request.user.structure_id:
            raise serializers.ValidationError(
                {"to_structure": ["La structure d'accueil doit être différente."]}
            )
        te_request = attrs.get("teleexpertise_request")
        patient_id = attrs["patient"].pk if attrs.get("patient") else self.instance.patient_id
        if te_request is not None and te_request.patient_id != patient_id:
            raise serializers.ValidationError(
                {"teleexpertise_request": ["N'appartient pas à cette patiente."]}
            )
        return attrs


class PatientSelfReportSerializer(serializers.ModelSerializer):
    id = serializers.UUIDField(required=False)
    patient_id = serializers.UUIDField(read_only=True)
    reviewed_by_id = serializers.UUIDField(read_only=True)

    class Meta:
        model = m.PatientSelfReport
        fields = (
            "id",
            "patient_id",
            "category",
            "content",
            "reviewed_at",
            "reviewed_by_id",
            "version",
            "created_at",
        )
        read_only_fields = ("patient_id", "reviewed_at", "reviewed_by_id", "version", "created_at")


def _person(user):
    return f"{user.first_name} {user.last_name}".strip() if user else None


class StaffSelfReportSerializer(PatientSelfReportSerializer):
    """Vue soignant d'une déclaration : contexte du dossier et traçabilité."""

    reference = serializers.SerializerMethodField()
    status = serializers.SerializerMethodField()
    patient_record_number = serializers.CharField(source="patient.record_number", read_only=True)
    patient_name = serializers.SerializerMethodField()
    structure_name = serializers.CharField(source="patient.structure.name", read_only=True)
    submitted_by_name = serializers.SerializerMethodField()
    submitted_by_role = serializers.CharField(source="submitted_by.role", read_only=True)
    reviewed_by_name = serializers.SerializerMethodField()

    class Meta(PatientSelfReportSerializer.Meta):
        fields = PatientSelfReportSerializer.Meta.fields + (
            "reference",
            "status",
            "patient_record_number",
            "patient_name",
            "structure_name",
            "submitted_by_name",
            "submitted_by_role",
            "reviewed_by_name",
        )
        read_only_fields = fields

    def get_reference(self, obj) -> str:
        return "DEC-" + obj.pk.hex[:8].upper()

    def get_status(self, obj) -> str:
        return "reviewed" if obj.reviewed_at else "pending"

    def get_patient_name(self, obj) -> str:
        return f"{obj.patient.first_name} {obj.patient.last_name}".strip()

    def get_submitted_by_name(self, obj) -> str | None:
        return _person(obj.submitted_by)

    def get_reviewed_by_name(self, obj) -> str | None:
        return _person(obj.reviewed_by)


class VersionSerializer(serializers.Serializer):
    version = serializers.IntegerField(min_value=1)
