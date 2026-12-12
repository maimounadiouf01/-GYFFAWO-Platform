from django.db import IntegrityError, transaction
from rest_framework import mixins, viewsets
from rest_framework.exceptions import ValidationError

from apps.accounts.permissions import IsFieldClinician
from apps.audit import services as audit
from apps.audit.mixins import AuditDeniedMixin

from . import policies
from .serializers import PatientSerializer


class PatientViewSet(
    AuditDeniedMixin,
    mixins.CreateModelMixin,
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    viewsets.GenericViewSet,
):
    """Socle : liste / création / lecture. La logique métier viendra en phase 2."""

    serializer_class = PatientSerializer
    permission_classes = [IsFieldClinician]
    audit_resource_type = "patient"

    def get_queryset(self):
        return policies.visible_to(self.request.user)

    def perform_create(self, serializer):
        user = self.request.user
        if not user.structure_id:
            raise ValidationError("Votre compte n'est rattaché à aucune structure.")
        try:
            with transaction.atomic():
                patient = serializer.save(structure_id=user.structure_id, created_by=user)
        except IntegrityError as exc:  # n° de dossier ou UUID déjà existant
            raise ValidationError(
                "Un dossier avec ce numéro (ou cet identifiant) existe déjà."
            ) from exc
        audit.record(
            action="patient.create",
            outcome=audit.Outcome.SUCCESS,
            request=self.request,
            resource_type="patient",
            resource_id=patient.pk,
        )

    def list(self, request, *args, **kwargs):
        audit.record(
            action="patient.list",
            outcome=audit.Outcome.SUCCESS,
            request=request,
            resource_type="patient",
        )
        return super().list(request, *args, **kwargs)

    def retrieve(self, request, *args, **kwargs):
        response = super().retrieve(request, *args, **kwargs)
        audit.record(
            action="patient.read",
            outcome=audit.Outcome.SUCCESS,
            request=request,
            resource_type="patient",
            resource_id=kwargs.get("pk"),
        )
        return response
