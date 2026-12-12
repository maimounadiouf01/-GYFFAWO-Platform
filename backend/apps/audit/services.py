"""Point d'entrée UNIQUE pour écrire dans le journal d'audit."""

import logging

from .models import AuditLog

logger = logging.getLogger(__name__)


class Outcome:
    SUCCESS = "success"
    DENIED = "denied"
    FAILURE = "failure"


def _client_ip(request) -> str | None:
    if request is None:
        return None
    # En production, Nginx doit définir X-Forwarded-For (et écraser toute valeur cliente).
    forwarded = request.META.get("HTTP_X_FORWARDED_FOR")
    if forwarded:
        return forwarded.split(",")[0].strip() or None
    return request.META.get("REMOTE_ADDR") or None


def record(
    *,
    action: str,
    outcome: str,
    actor=None,
    request=None,
    resource_type: str = "",
    resource_id="",
    metadata: dict | None = None,
) -> None:
    """Enregistre un évènement. Ne doit jamais faire échouer la requête métier,
    mais l'échec est loggé (à surveiller : une panne d'audit est un incident)."""
    if actor is None and request is not None:
        user = getattr(request, "user", None)
        actor = user if user is not None and user.is_authenticated else None
    try:
        AuditLog.objects.create(
            actor=actor,
            actor_role=getattr(actor, "role", ""),
            action=action,
            resource_type=resource_type,
            resource_id=str(resource_id) if resource_id else "",
            outcome=outcome,
            ip_address=_client_ip(request),
            metadata=metadata or {},
        )
    except Exception:
        logger.exception("Échec d'écriture du journal d'audit (action=%s)", action)
