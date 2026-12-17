from django.core.exceptions import ObjectDoesNotExist
from rest_framework import serializers
from rest_framework_simplejwt.serializers import TokenObtainPairSerializer

from apps.structures.models import Structure

from .models import User
from .roles import Role


class LoginSerializer(TokenObtainPairSerializer):
    @classmethod
    def get_token(cls, user):
        token = super().get_token(user)
        token["role"] = user.role  # rôle informatif ; le serveur revérifie toujours en base
        return token


class MeSerializer(serializers.ModelSerializer):
    """Profil de l'utilisateur connecté. Le frontend s'en sert pour choisir l'espace
    (patiente, soignant, spécialiste, administration) — jamais pour autoriser."""

    structure_id = serializers.UUIDField(read_only=True)
    structure_name = serializers.CharField(source="structure.name", read_only=True, default=None)
    patient_id = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = (
            "id",
            "email",
            "first_name",
            "last_name",
            "phone",
            "role",
            "structure_id",
            "structure_name",
            "patient_id",
        )
        read_only_fields = ("id", "email", "role", "structure_id", "structure_name", "patient_id")

    def get_patient_id(self, user) -> str | None:
        """Dossier relié au compte (patiente uniquement), sinon null."""
        if user.role != Role.PATIENTE:
            return None
        try:
            return str(user.patient_record.pk)
        except ObjectDoesNotExist:
            return None


class LoginResponseSerializer(serializers.Serializer):
    access = serializers.CharField()
    access_expires_at = serializers.DateTimeField()
    user = MeSerializer()


class RefreshResponseSerializer(serializers.Serializer):
    access = serializers.CharField()
    access_expires_at = serializers.DateTimeField()


class RegisterSerializer(serializers.Serializer):
    email = serializers.EmailField()
    password = serializers.CharField(write_only=True, style={"input_type": "password"})
    first_name = serializers.CharField(max_length=100)
    last_name = serializers.CharField(max_length=100)
    phone = serializers.CharField(max_length=30, required=False, allow_blank=True)


class PasswordChangeSerializer(serializers.Serializer):
    current_password = serializers.CharField(write_only=True)
    new_password = serializers.CharField(write_only=True)


class UserAdminSerializer(serializers.ModelSerializer):
    """Gestion des comptes par les administrateurs. Aucune donnée médicale."""

    structure_id = serializers.PrimaryKeyRelatedField(
        source="structure",
        queryset=Structure.objects.all(),
        allow_null=True,
        required=False,
    )
    password = serializers.CharField(write_only=True, required=False)
    is_locked = serializers.BooleanField(read_only=True)

    class Meta:
        model = User
        fields = (
            "id",
            "email",
            "first_name",
            "last_name",
            "phone",
            "role",
            "structure_id",
            "is_active",
            "is_locked",
            "date_joined",
            "last_login",
            "password",
        )
        read_only_fields = ("id", "is_active", "is_locked", "date_joined", "last_login")

    def validate_email(self, value):
        value = value.strip().lower()
        qs = User.objects.filter(email=value)
        if self.instance is not None:
            qs = qs.exclude(pk=self.instance.pk)
        if qs.exists():
            raise serializers.ValidationError("Un compte existe déjà avec cette adresse.")
        return value

    def validate(self, attrs):
        if self.instance is None and not attrs.get("password"):
            raise serializers.ValidationError({"password": ["Ce champ est obligatoire."]})
        if self.instance is not None and "password" in attrs:
            raise serializers.ValidationError(
                {"password": ["Le mot de passe ne se modifie pas par cette route."]}
            )
        return attrs
