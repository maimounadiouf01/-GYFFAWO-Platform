"""Vue de base des données du dossier médical d'une patiente."""

import uuid

from rest_framework.exceptions import ValidationError

from apps.accounts.permissions import CanReadMedicalRecord
from apps.accounts.roles import FIELD_CLINICIANS
from apps.core.viewsets import SyncedRecordViewSet
from apps.patients import policies


def _uuid_param(request, name):
    value = request.query_params.get(name)
    if not value:
        return None
    try:
        return uuid.UUID(value)
    except ValueError:
        raise ValidationError({name: ["UUID invalide."]}) from None


class PatientRecordViewSet(SyncedRecordViewSet):
    """Lecture : `patients.policies.visible_patients`. Écriture : soignants de terrain
    ayant la patiente dans leur périmètre (`writable_patients`).

    Filtres : `?patient=<uuid>`, `?consultation=<uuid>`, `?status=`.
    """

    model = None
    permission_classes = [CanReadMedicalRecord]
    related = ()

    def get_queryset(self):
        qs = self.model.objects.filter(
            patient__in=policies.visible_patients(self.request.user)
        ).select_related(*self.related)
        patient = _uuid_param(self.request, "patient")
        if patient:
            qs = qs.filter(patient_id=patient)
        consultation = _uuid_param(self.request, "consultation")
        if consultation and hasattr(self.model, "consultation"):
            qs = qs.filter(consultation_id=consultation)
        if self.request.query_params.get("status"):
            qs = qs.filter(status=self.request.query_params["status"])
        return qs

    def audit_metadata(self, instance):
        return {
            "patient_id": str(instance.patient_id),
            "basis": policies.access_basis(self.request.user, instance.patient),
        }

    def _require_writer(self, patient):
        user = self.request.user
        if user.role not in FIELD_CLINICIANS or not policies.can_write(user, patient):
            self.permission_denied(self.request, "Écriture non autorisée sur ce dossier.")

    def check_can_create(self, serializer):
        self._require_writer(serializer.validated_data["patient"])

    def check_can_write(self, instance):
        self._require_writer(instance.patient)

    def create_extra(self, serializer):
        return {"recorded_by": self.request.user}
