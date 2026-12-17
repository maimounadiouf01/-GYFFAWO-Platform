from django.conf import settings
from drf_spectacular.utils import OpenApiParameter, extend_schema, inline_serializer
from rest_framework import serializers
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.utils import is_uuid

from . import services
from .registry import ENTITIES


class OperationSerializer(serializers.Serializer):
    op_id = serializers.UUIDField(help_text="UUID unique de l'opération (généré par le terminal).")
    entity = serializers.ChoiceField(choices=[k for k, v in ENTITIES.items() if v.push])
    action = serializers.ChoiceField(choices=["create", "update"])
    id = serializers.UUIDField(help_text="UUID de l'objet (généré par le terminal à la création).")
    base_version = serializers.IntegerField(
        required=False, min_value=1, help_text="Version sur laquelle la modification a été faite."
    )
    data = serializers.DictField(help_text="Champs de l'objet (même format que l'API REST).")
    client_timestamp = serializers.DateTimeField(
        required=False, help_text="Heure de saisie sur le terminal (information seulement)."
    )

    def validate(self, attrs):
        if attrs["action"] == "update" and "base_version" not in attrs:
            raise serializers.ValidationError(
                {"base_version": ["Obligatoire pour une mise à jour."]}
            )
        return attrs


class PushSerializer(serializers.Serializer):
    device_id = serializers.CharField(max_length=100, required=False, allow_blank=True)
    operations = serializers.ListField(child=OperationSerializer(), allow_empty=False)

    def validate_operations(self, value):
        if len(value) > settings.SYNC_PUSH_MAX:
            raise serializers.ValidationError(
                f"{settings.SYNC_PUSH_MAX} opérations maximum par envoi."
            )
        return value


class PushView(APIView):
    """Envoie la file d'opérations saisies hors ligne (dans l'ordre de saisie).

    Résultat par opération : `applied`, `duplicate` (déjà appliquée), `conflict`
    (version obsolète : `current` = état serveur), `rejected` (`errors`/`code`),
    `forbidden`, `not_found`, `error` (à réessayer). Une opération rejouée avec le
    même `op_id` renvoie le résultat déjà enregistré (`replayed: true`).
    """

    @extend_schema(
        request=PushSerializer,
        responses={200: inline_serializer("PushResult", {"results": serializers.ListField()})},
    )
    def post(self, request):
        payload = PushSerializer(data=request.data)
        payload.is_valid(raise_exception=True)
        results = services.push(
            payload.validated_data["operations"],
            request=request,
            device_id=payload.validated_data.get("device_id", ""),
        )
        return Response({"results": results})


class PullView(APIView):
    """Changements visibles depuis le curseur `since` (0 = synchronisation complète).

    Répéter avec `since=next_cursor` tant que `has_more` est vrai. `?patient=<uuid>`
    permet de (re)charger un seul dossier (ex. patiente nouvellement référée).
    """

    @extend_schema(
        parameters=[
            OpenApiParameter("since", int, description="Curseur (0 au premier appel)."),
            OpenApiParameter("limit", int, description=f"Max {settings.SYNC_PULL_MAX}."),
            OpenApiParameter("patient", str, description="Limiter à un dossier."),
        ],
        responses={200: dict},
    )
    def get(self, request):
        try:
            since = max(0, int(request.query_params.get("since", 0)))
            limit = int(request.query_params.get("limit", settings.SYNC_PULL_MAX))
        except ValueError:
            raise serializers.ValidationError({"since": ["Entier attendu."]}) from None
        limit = max(1, min(limit, settings.SYNC_PULL_MAX))
        patient_id = request.query_params.get("patient")
        if patient_id and not is_uuid(patient_id):
            raise serializers.ValidationError({"patient": ["UUID invalide."]})
        return Response(
            services.pull(request=request, since=since, limit=limit, patient_id=patient_id or None)
        )


class ManifestView(APIView):
    """Entités synchronisables et paramètres (pour configurer le client hors ligne)."""

    @extend_schema(responses={200: dict})
    def get(self, request):
        return Response(
            {
                "entities": {name: {"push": e.push} for name, e in ENTITIES.items()},
                "pull_max": settings.SYNC_PULL_MAX,
                "push_max": settings.SYNC_PUSH_MAX,
                "settle_seconds": settings.SYNC_SETTLE_SECONDS,
            }
        )
