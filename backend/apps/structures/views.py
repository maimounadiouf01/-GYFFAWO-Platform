from rest_framework import mixins, viewsets
from rest_framework.filters import SearchFilter

from apps.accounts.permissions import IsSuperAdmin
from apps.accounts.roles import ADMINISTRATORS
from apps.audit import services as audit

from .models import Structure
from .serializers import StructureSerializer


class StructureViewSet(
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    mixins.CreateModelMixin,
    mixins.UpdateModelMixin,
    viewsets.GenericViewSet,
):
    """Structures de santé.

    Lecture : tout utilisateur connecté (choix d'une structure pour un rendez-vous ou
    une référence) — structures actives uniquement, sauf pour les administrateurs.
    Création / modification : super-administrateur. Pas de suppression (désactiver).
    """

    queryset = Structure.objects.none()  # schéma OpenAPI (le vrai filtrage : get_queryset)
    serializer_class = StructureSerializer
    filter_backends = [SearchFilter]
    search_fields = ["name", "region", "district"]
    http_method_names = ["get", "post", "patch", "head", "options"]

    def get_permissions(self):
        if self.action in ("create", "update", "partial_update"):
            return [IsSuperAdmin()]
        return super().get_permissions()

    def get_queryset(self):
        qs = Structure.objects.all()
        if self.request.user.role not in ADMINISTRATORS:
            qs = qs.filter(is_active=True)
        params = self.request.query_params
        if params.get("kind"):
            qs = qs.filter(kind=params["kind"])
        if params.get("region"):
            qs = qs.filter(region=params["region"])
        return qs

    def perform_create(self, serializer):
        structure = serializer.save()
        audit.record(
            action="structure.create",
            outcome=audit.Outcome.SUCCESS,
            request=self.request,
            resource_type="structure",
            resource_id=structure.pk,
        )

    def perform_update(self, serializer):
        structure = serializer.save()
        audit.record(
            action="structure.update",
            outcome=audit.Outcome.SUCCESS,
            request=self.request,
            resource_type="structure",
            resource_id=structure.pk,
            metadata={"fields": sorted(serializer.validated_data)},
        )
