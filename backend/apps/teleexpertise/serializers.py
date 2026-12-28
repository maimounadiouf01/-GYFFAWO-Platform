from django.contrib.auth import get_user_model
from rest_framework import serializers

from apps.accounts.roles import SPECIALISTS
from apps.documents.models import Document
from apps.patients import policies as patient_policies
from apps.patients.models import Patient
from apps.structures.models import Structure

from .models import SpecialistOpinion, TeleexpertiseMessage, TeleexpertiseRequest

MAX_SUMMARY_BYTES = 100_000


class TeleexpertiseRequestSerializer(serializers.ModelSerializer):
    id = serializers.UUIDField(required=False)
    patient = serializers.PrimaryKeyRelatedField(queryset=Patient.objects.none())
    specialist = serializers.PrimaryKeyRelatedField(
        queryset=get_user_model().objects.filter(role__in=SPECIALISTS, is_active=True),
        required=False,
        allow_null=True,
        help_text="Optionnel : adresser la demande à un spécialiste précis (sinon file commune).",
    )
    requester_id = serializers.UUIDField(read_only=True)
    requester_structure_id = serializers.UUIDField(read_only=True)
    attachments = serializers.PrimaryKeyRelatedField(many=True, read_only=True)
    # Contexte lisible (même accès que la demande complète, aucune donnée clinique).
    patient_record_number = serializers.CharField(source="patient.record_number", read_only=True)
    requester_structure_name = serializers.CharField(
        source="requester_structure.name", read_only=True
    )
    requester_name = serializers.SerializerMethodField()
    specialist_name = serializers.SerializerMethodField()

    def get_requester_name(self, obj) -> str | None:
        user = obj.requester
        return f"{user.first_name} {user.last_name}".strip() if user else None

    def get_specialist_name(self, obj) -> str | None:
        user = obj.specialist
        return f"{user.first_name} {user.last_name}".strip() if user else None

    class Meta:
        model = TeleexpertiseRequest
        fields = (
            "id",
            "patient",
            "consultation",
            "requester_id",
            "requester_structure_id",
            "requester_structure_name",
            "requester_name",
            "patient_record_number",
            "specialist",
            "specialist_name",
            "mode",
            "priority",
            "status",
            "reason",
            "question",
            "clinical_summary",
            "summary_generated_at",
            "summary_validated_at",
            "attachments",
            "session_url",
            "session_scheduled_at",
            "final_decision",
            "submitted_at",
            "accepted_at",
            "answered_at",
            "closed_at",
            "version",
            "created_at",
            "updated_at",
        )
        read_only_fields = (
            "status",
            "summary_generated_at",
            "summary_validated_at",
            "session_url",
            "session_scheduled_at",
            "final_decision",
            "submitted_at",
            "accepted_at",
            "answered_at",
            "closed_at",
            "version",
            "created_at",
            "updated_at",
        )

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        request = self.context.get("request")
        if request is not None:
            self.fields["patient"].queryset = patient_policies.writable_patients(request.user)

    def validate_clinical_summary(self, value):
        if not isinstance(value, dict):
            raise serializers.ValidationError("Le résumé doit être un objet JSON.")
        if len(str(value).encode()) > MAX_SUMMARY_BYTES:
            raise serializers.ValidationError("Résumé trop volumineux.")
        return value

    def validate(self, attrs):
        if self.instance is not None and "patient" in attrs:
            if attrs["patient"].pk != self.instance.patient_id:
                raise serializers.ValidationError({"patient": ["La patiente ne peut pas changer."]})
        patient_id = attrs["patient"].pk if "patient" in attrs else self.instance.patient_id
        consultation = attrs.get("consultation")
        if consultation is not None and consultation.patient_id != patient_id:
            raise serializers.ValidationError(
                {"consultation": ["N'appartient pas à cette patiente."]}
            )
        return attrs


class PoolItemSerializer(serializers.ModelSerializer):
    """Vue RÉDUITE d'une demande en file d'attente (spécialiste non encore assigné) :
    pas de résumé clinique ni d'identité avant acceptation."""

    requester_structure_name = serializers.CharField(source="requester_structure.name")
    in_pool = serializers.SerializerMethodField()

    class Meta:
        model = TeleexpertiseRequest
        fields = (
            "id",
            "mode",
            "priority",
            "status",
            "reason",
            "requester_structure_name",
            "submitted_at",
            "in_pool",
        )
        read_only_fields = fields

    def get_in_pool(self, obj) -> bool:
        return True


class MessageSerializer(serializers.ModelSerializer):
    author_id = serializers.UUIDField(read_only=True)
    author_role = serializers.CharField(source="author.role", read_only=True)
    document = serializers.PrimaryKeyRelatedField(
        queryset=Document.objects.all(), required=False, allow_null=True
    )

    class Meta:
        model = TeleexpertiseMessage
        fields = ("id", "kind", "body", "document", "author_id", "author_role", "created_at")
        read_only_fields = ("id", "author_id", "author_role", "created_at")

    def validate(self, attrs):
        if not attrs.get("body", "").strip() and not attrs.get("document"):
            raise serializers.ValidationError("Message vide.")
        return attrs


class OpinionSerializer(serializers.ModelSerializer):
    specialist_id = serializers.UUIDField(read_only=True)
    recommended_structure = serializers.PrimaryKeyRelatedField(
        queryset=Structure.objects.filter(is_active=True), required=False, allow_null=True
    )
    audio = serializers.PrimaryKeyRelatedField(
        queryset=Document.objects.filter(category=Document.Category.AUDIO),
        required=False,
        allow_null=True,
    )

    class Meta:
        model = SpecialistOpinion
        fields = (
            "id",
            "opinion",
            "recommendation",
            "recommended_structure",
            "audio",
            "specialist_id",
            "created_at",
        )
        read_only_fields = ("id", "specialist_id", "created_at")


class SubmitSerializer(serializers.Serializer):
    version = serializers.IntegerField(min_value=1)
    summary_reviewed = serializers.BooleanField(
        help_text="La sage-femme atteste avoir relu et validé le résumé clinique."
    )

    def validate_summary_reviewed(self, value):
        if not value:
            raise serializers.ValidationError("Le résumé doit être relu et validé avant envoi.")
        return value


class CloseSerializer(serializers.Serializer):
    final_decision = serializers.CharField(max_length=5000)


class AttachSerializer(serializers.Serializer):
    document = serializers.PrimaryKeyRelatedField(queryset=Document.objects.all())


class SpecialistSerializer(serializers.Serializer):
    """Identité professionnelle minimale d'un spécialiste sollicitable (sans coordonnées)."""

    id = serializers.UUIDField(read_only=True)
    first_name = serializers.CharField(read_only=True)
    last_name = serializers.CharField(read_only=True)


class SessionScheduleSerializer(serializers.Serializer):
    scheduled_at = serializers.DateTimeField()


class VideoStatusSerializer(serializers.Serializer):
    enabled = serializers.BooleanField()
    provider = serializers.CharField()
    join_early_minutes = serializers.IntegerField()


class SessionJoinSerializer(serializers.Serializer):
    """Paramètres d'entrée en séance (jeton à usage immédiat, jamais stocké côté client)."""

    domain = serializers.CharField()
    script_url = serializers.URLField()
    room_name = serializers.CharField()
    jwt = serializers.CharField()
    display_name = serializers.CharField()
    moderator = serializers.BooleanField()
    expires_at = serializers.IntegerField(help_text="Expiration du jeton (secondes Unix).")
