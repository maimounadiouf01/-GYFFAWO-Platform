"""Politique d'accès aux dossiers patientes (niveau OBJET) — point de vérité unique.

Principe : refus par défaut. Chaque module clinique filtre ses données avec
`visible_patients` (lecture) et `writable_patients` (écriture clinique).

| Rôle               | Lecture                                                     | Écriture clinique |
|--------------------|-------------------------------------------------------------|-------------------|
| sage-femme/infirm. | patientes de sa structure + référées vers sa structure      | idem              |
| gynécologue        | patientes d'une demande qu'il a acceptée (jusqu'à N jours   | non (avis seuls)  |
|                    | après la clôture : TELEEXPERTISE_ACCESS_AFTER_CLOSE_DAYS)   |                   |
| super-admin        | uniquement via un accès exceptionnel actif (bris de glace)  | non               |
| admin, patiente    | aucune (la patiente passe par /portal/, données filtrées)   | non               |
"""

from datetime import timedelta

from django.apps import apps
from django.conf import settings
from django.db.models import Q
from django.utils import timezone

from apps.accounts.roles import FIELD_CLINICIANS, SPECIALISTS, Role

from .models import EmergencyAccess, Patient

# États d'une référence qui ouvrent l'accès à la structure d'accueil.
REFERRAL_STATES_GRANTING_ACCESS = ("sent", "received", "completed")
# États d'une demande de téléexpertise en cours qui ouvrent l'accès au spécialiste assigné.
# Une demande « closed » ne l'ouvre plus que pendant TELEEXPERTISE_ACCESS_AFTER_CLOSE_DAYS.
TELEEXPERTISE_STATES_GRANTING_ACCESS = ("accepted", "info_requested", "answered")


def _is_active(user) -> bool:
    return bool(user and user.is_authenticated and user.is_active)


def _care_team_filter(structure_id) -> Q:
    Referral = apps.get_model("care", "Referral")
    referred_in = Referral.objects.filter(
        to_structure_id=structure_id, state__in=REFERRAL_STATES_GRANTING_ACCESS
    ).values("patient_id")
    return Q(structure_id=structure_id) | Q(pk__in=referred_in)


def visible_patients(user):
    """Dossiers que `user` peut LIRE."""
    if not _is_active(user):
        return Patient.objects.none()
    if user.role in FIELD_CLINICIANS and user.structure_id:
        return Patient.objects.filter(_care_team_filter(user.structure_id))
    if user.role in SPECIALISTS:
        Request = apps.get_model("teleexpertise", "TeleexpertiseRequest")
        closed_since = timezone.now() - timedelta(
            days=settings.TELEEXPERTISE_ACCESS_AFTER_CLOSE_DAYS
        )
        assigned = (
            Request.objects.filter(specialist=user)
            .filter(
                Q(status__in=TELEEXPERTISE_STATES_GRANTING_ACCESS)
                | Q(status="closed", closed_at__gte=closed_since)
            )
            .values("patient_id")
        )
        return Patient.objects.filter(pk__in=assigned)
    if user.role == Role.SUPER_ADMIN:
        granted = EmergencyAccess.objects.filter(
            user=user, revoked_at__isnull=True, expires_at__gt=timezone.now()
        ).values("patient_id")
        return Patient.objects.filter(pk__in=granted)
    return Patient.objects.none()


def writable_patients(user):
    """Dossiers dans lesquels `user` peut ÉCRIRE des données cliniques."""
    if _is_active(user) and user.role in FIELD_CLINICIANS and user.structure_id:
        return Patient.objects.filter(_care_team_filter(user.structure_id))
    return Patient.objects.none()


def can_view(user, patient) -> bool:
    return visible_patients(user).filter(pk=patient.pk).exists()


def can_write(user, patient) -> bool:
    return writable_patients(user).filter(pk=patient.pk).exists()


def access_basis(user, patient) -> str:
    """Fondement de l'accès, consigné dans le journal d'audit."""
    if user.role == Role.SUPER_ADMIN:
        return "emergency_access"
    if user.role in SPECIALISTS:
        return "teleexpertise"
    if user.role in FIELD_CLINICIANS:
        return "structure" if patient.structure_id == user.structure_id else "referral"
    return "none"


# Compatibilité avec le socle initial.
visible_to = visible_patients
