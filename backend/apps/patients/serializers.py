from rest_framework import serializers

from .models import Patient


class PatientSerializer(serializers.ModelSerializer):
    # `id` accepté à la création : permet la création hors ligne (UUID généré par
    # le client) et une synchronisation idempotente.
    id = serializers.UUIDField(required=False)
    structure_id = serializers.UUIDField(read_only=True)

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
            "created_at",
            "updated_at",
        )
        read_only_fields = ("structure_id", "created_at", "updated_at")
