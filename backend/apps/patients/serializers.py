from rest_framework import serializers

from .models import Consent, EmergencyAccess, Patient


class PatientSerializer(serializers.ModelSerializer):
    # `id` accepté à la création : permet la création hors ligne (UUID généré par
    # le client) et une synchronisation idempotente.
    id = serializers.UUIDField(required=False)
    structure_id = serializers.UUIDField(read_only=True)
    has_account = serializers.SerializerMethodField()
    structure_name = serializers.CharField(source="structure.name", read_only=True)
    structure_code = serializers.CharField(source="structure.code", read_only=True)
    created_by_name = serializers.SerializerMethodField()
    created_by_role = serializers.CharField(source="created_by.role", read_only=True, default=None)

    class Meta:
        model = Patient
        fields = (
            "id",
            "structure_id",
            "record_number",
            "first_name",
            "last_name",
            "birth_date",
            "phone",
            "locality",
            "emergency_contact_name",
            "emergency_contact_phone",
            "has_account",
            "structure_name",
            "structure_code",
            "created_by_name",
            "created_by_role",
            "version",
            "created_at",
            "updated_at",
        )
        # N° de dossier : attribué par le serveur (CODE-PAT-000001), jamais modifiable.
        read_only_fields = ("structure_id", "record_number", "version", "created_at", "updated_at")

    def get_has_account(self, obj) -> bool:
        return obj.user_id is not None

    def get_created_by_name(self, obj) -> str | None:
        user = obj.created_by
        return f"{user.first_name} {user.last_name}".strip() if user else None

    def validate_id(self, value):
        if self.instance is not None and value != self.instance.pk:
            raise serializers.ValidationError("L'identifiant ne peut pas être modifié.")
        return value


class LinkCodeSerializer(serializers.Serializer):
    code = serializers.CharField(read_only=True, help_text="Code à remettre à la patiente.")
    expires_at = serializers.DateTimeField(read_only=True)


class ConsentSerializer(serializers.ModelSerializer):
    recorded_by_id = serializers.UUIDField(read_only=True)

    class Meta:
        model = Consent
        fields = ("id", "kind", "granted", "method", "notes", "recorded_by_id", "recorded_at")
        read_only_fields = ("id", "recorded_by_id", "recorded_at")


class EmergencyAccessSerializer(serializers.ModelSerializer):
    patient_id = serializers.UUIDField()
    duration_minutes = serializers.IntegerField(write_only=True)
    is_active = serializers.BooleanField(read_only=True)

    class Meta:
        model = EmergencyAccess
        fields = (
            "id",
            "patient_id",
            "justification",
            "duration_minutes",
            "created_at",
            "expires_at",
            "revoked_at",
            "is_active",
        )
        read_only_fields = ("id", "created_at", "expires_at", "revoked_at", "is_active")
