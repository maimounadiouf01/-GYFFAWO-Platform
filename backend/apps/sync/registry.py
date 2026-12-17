"""Entités synchronisables et vues REST qui les gèrent.

La synchronisation n'a AUCUNE logique métier propre : elle délègue aux mêmes vues
que l'API REST (permissions, politiques d'accès, validations, versions, audit).
"""

from dataclasses import dataclass

from apps.alerts.views import MedicalAlertViewSet
from apps.appointments.views import AppointmentViewSet
from apps.care import views as care
from apps.documents.views import DocumentViewSet
from apps.patients.views import PatientViewSet


@dataclass(frozen=True)
class Entity:
    viewset: type
    push: bool  # modifiable hors ligne (sinon : lecture / cache local uniquement)


ENTITIES: dict[str, Entity] = {
    "patient": Entity(PatientViewSet, push=True),
    "medical_profile": Entity(care.MedicalProfileViewSet, push=True),
    "antecedent": Entity(care.AntecedentViewSet, push=True),
    "pregnancy": Entity(care.PregnancyViewSet, push=True),
    "consultation": Entity(care.ConsultationViewSet, push=True),
    "vital_signs": Entity(care.VitalSignsViewSet, push=True),
    "exam_result": Entity(care.ExamResultViewSet, push=True),
    "prescription": Entity(care.PrescriptionViewSet, push=True),
    "care_instruction": Entity(care.CareInstructionViewSet, push=True),
    "alert": Entity(MedicalAlertViewSet, push=True),
    "referral": Entity(care.ReferralViewSet, push=True),
    # Métadonnées seulement : le fichier se téléverse en ligne (taille, intégrité).
    "document": Entity(DocumentViewSet, push=False),
    "appointment": Entity(AppointmentViewSet, push=False),
}
