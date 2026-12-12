"""Politique d'accès aux dossiers patientes (niveau OBJET).

Principe : refus par défaut. Les rôles d'administration n'ont PAS accès au
contenu médical. L'accès d'un spécialiste sera ouvert en phase 3 par une
relation de prise en charge explicite (demande de téléexpertise reçue).
"""

from apps.accounts.roles import FIELD_CLINICIANS

from .models import Patient


def _is_active(user) -> bool:
    return bool(user and user.is_authenticated and user.is_active)


def visible_to(user):
    """Queryset des dossiers que `user` peut voir."""
    if _is_active(user) and user.role in FIELD_CLINICIANS and user.structure_id:
        return Patient.objects.filter(structure_id=user.structure_id)
    return Patient.objects.none()


def can_view(user, patient: Patient) -> bool:
    return visible_to(user).filter(pk=patient.pk).exists()
