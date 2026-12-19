from rest_framework import serializers

from .models import CODE_PATTERN, Structure, suggest_code


class StructureSerializer(serializers.ModelSerializer):
    code = serializers.CharField(
        required=False,
        allow_blank=True,
        max_length=10,
        help_text="Proposé automatiquement si vide. Définitif dès le premier dossier numéroté.",
    )
    code_locked = serializers.BooleanField(read_only=True)

    class Meta:
        model = Structure
        fields = (
            "id",
            "name",
            "code",
            "code_locked",
            "kind",
            "region",
            "district",
            "is_active",
            "created_at",
        )
        read_only_fields = ("id", "created_at")

    def validate_code(self, value):
        value = (value or "").strip().upper()
        if not value:
            return value
        if not CODE_PATTERN.match(value):
            raise serializers.ValidationError("3 à 10 lettres majuscules ou chiffres, sans espace.")
        qs = Structure.objects.filter(code=value)
        if self.instance is not None:
            qs = qs.exclude(pk=self.instance.pk)
        if qs.exists():
            raise serializers.ValidationError("Ce code est déjà utilisé par une autre structure.")
        if self.instance is not None and self.instance.code_locked and value != self.instance.code:
            raise serializers.ValidationError(
                "Des dossiers ont déjà été numérotés avec ce code : il ne peut plus être modifié."
            )
        return value

    def create(self, validated_data):
        if not validated_data.get("code"):
            validated_data["code"] = suggest_code(
                validated_data.get("name", ""),
                set(Structure.objects.values_list("code", flat=True)),
            )
        return super().create(validated_data)

    def update(self, instance, validated_data):
        if "code" in validated_data and not validated_data["code"]:
            validated_data.pop("code")
        return super().update(instance, validated_data)
