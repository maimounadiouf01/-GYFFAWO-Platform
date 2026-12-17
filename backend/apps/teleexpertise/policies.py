"""Qui voit quelle demande de téléexpertise.

- Soignant de terrain : demandes émises par SA structure.
- Gynécologue : demandes qui lui sont assignées + « file d'attente » des demandes
  soumises non assignées (vue réduite, sans résumé clinique tant qu'il n'a pas accepté).
- Administrateurs, patientes : aucune.
"""

from django.db.models import Q

from apps.accounts.roles import FIELD_CLINICIANS, SPECIALISTS

from .models import TeleexpertiseRequest as R


def visible_requests(user):
    if not (user and user.is_authenticated and user.is_active):
        return R.objects.none()
    if user.role in FIELD_CLINICIANS and user.structure_id:
        return R.objects.filter(requester_structure_id=user.structure_id)
    if user.role in SPECIALISTS:
        return R.objects.filter(
            Q(specialist=user) | Q(status=R.Status.SUBMITTED, specialist__isnull=True)
        )
    return R.objects.none()


def is_assigned_specialist(user, request: R) -> bool:
    return request.specialist_id is not None and request.specialist_id == user.pk


def is_requester_side(user, request: R) -> bool:
    return user.role in FIELD_CLINICIANS and user.structure_id == request.requester_structure_id
