"""Qui peut écrire à qui. Règle appliquée côté serveur à chaque création de
conversation ET à chaque envoi (un lien peut disparaître entre-temps).

- Personnel d'une même structure (sage-femme, infirmier·ère, administrateur) entre eux.
- Soignants de terrain ↔ gynécologues ; gynécologues entre eux (avis, coordination).
- Patiente dont le compte est relié à un dossier ↔ sages-femmes et infirmier·ères
  de la structure de ce dossier.
- Super-administrateur ↔ administrateurs de structure.
Toute autre paire est refusée.
"""

from django.contrib.auth import get_user_model
from django.db.models import Q

from apps.accounts.roles import FIELD_CLINICIANS, Role
from apps.patients.models import Patient

STRUCTURE_STAFF = [Role.SAGE_FEMME, Role.INFIRMIER, Role.ADMIN]


def contacts(user):
    """Comptes actifs auxquels `user` peut écrire."""
    users = get_user_model().objects.filter(is_active=True).exclude(pk=user.pk)
    role = user.role
    q = Q(pk__in=[])
    if role == Role.SUPER_ADMIN:
        q = Q(role=Role.ADMIN)
    elif role == Role.ADMIN:
        q = Q(role=Role.SUPER_ADMIN)
        if user.structure_id:
            q |= Q(structure_id=user.structure_id, role__in=STRUCTURE_STAFF)
    elif role in FIELD_CLINICIANS:
        q = Q(role=Role.GYNECOLOGUE)
        if user.structure_id:
            q |= Q(structure_id=user.structure_id, role__in=STRUCTURE_STAFF)
            linked = Patient.objects.filter(
                structure_id=user.structure_id, user__isnull=False
            ).values("user_id")
            q |= Q(role=Role.PATIENTE, pk__in=linked)
    elif role == Role.GYNECOLOGUE:
        q = Q(role__in=list(FIELD_CLINICIANS)) | Q(role=Role.GYNECOLOGUE)
    elif role == Role.PATIENTE:
        record = Patient.objects.filter(user=user).values("structure_id")
        q = Q(role__in=list(FIELD_CLINICIANS), structure_id__in=record)
    return users.filter(q)


def can_message(sender, recipient) -> bool:
    if recipient is None or not recipient.is_active or not sender.is_active:
        return False
    return contacts(sender).filter(pk=recipient.pk).exists()
