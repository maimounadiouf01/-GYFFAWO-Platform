"""Envoi de notifications.

MVP : canal « in-app » uniquement (écriture en base, lue par le frontend).
Les canaux externes (e-mail, SMS, WhatsApp) seront ajoutés derrière cette même
fonction, en tâche asynchrone (Celery + Redis), sans donnée médicale dans le message.
"""

import logging
from collections.abc import Iterable

from django.contrib.auth import get_user_model

from .models import Notification

logger = logging.getLogger(__name__)
Kind = Notification.Kind


def notify(
    recipients: Iterable,
    *,
    kind: str,
    title: str,
    body: str = "",
    resource_type: str = "",
    resource_id="",
    exclude=None,
    actor=None,
    patient=None,
    structure_id=None,
    status: str = "",
) -> int:
    """Crée une notification par destinataire actif. Ne fait jamais échouer l'opération
    métier appelante (une notification perdue est loggée, pas bloquante).

    `actor` : compte à l'origine de l'action (exclu des destinataires).
    `patient` : dossier concerné ; seul son n° de dossier est recopié, jamais l'identité.
    """
    excluded = {getattr(exclude, "pk", None), getattr(actor, "pk", None)} - {None}
    if structure_id is None:
        structure_id = getattr(patient, "structure_id", None) or getattr(
            actor, "structure_id", None
        )
    context = {
        "actor": actor if getattr(actor, "pk", None) else None,
        "actor_role": getattr(actor, "role", "") or "",
        "structure_id": structure_id,
        "record_number": (getattr(patient, "record_number", "") or "")[:40],
        "status": (status or "")[:30],
    }
    items = [
        Notification(
            recipient=user,
            kind=kind,
            title=title[:150],
            body=body[:500],
            resource_type=resource_type,
            resource_id=str(resource_id) if resource_id else "",
            **context,
        )
        for user in {u.pk: u for u in recipients if u is not None}.values()
        if user.is_active and user.pk not in excluded
    ]
    try:
        Notification.objects.bulk_create(items)
    except Exception:
        logger.exception("Échec de création de notifications (kind=%s)", kind)
        return 0
    return len(items)


def users_with_roles(roles, *, structure_id=None):
    qs = get_user_model().objects.filter(is_active=True, role__in=list(roles))
    if structure_id is not None:
        qs = qs.filter(structure_id=structure_id)
    return qs
