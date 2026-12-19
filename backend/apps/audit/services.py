"""Point d'entrée UNIQUE pour écrire dans le journal d'audit."""

import logging

from django.conf import settings

from .models import AuditLog

logger = logging.getLogger(__name__)


class Outcome:
    SUCCESS = "success"
    DENIED = "denied"
    FAILURE = "failure"


def _client_ip(request) -> str | None:
    """Adresse du client. X-Forwarded-For n'est lu que derrière un nombre connu de
    proxies de confiance (TRUSTED_PROXY_COUNT) : on retient l'adresse ajoutée par
    le dernier proxy de confiance, jamais la valeur (falsifiable) fournie par le client."""
    if request is None:
        return None
    hops = getattr(settings, "TRUSTED_PROXY_COUNT", 0)
    forwarded = request.META.get("HTTP_X_FORWARDED_FOR")
    if hops > 0 and forwarded:
        chain = [part.strip() for part in forwarded.split(",") if part.strip()]
        if len(chain) >= hops:
            return chain[-hops]
    return request.META.get("REMOTE_ADDR") or None


def _resolve_structure(actor, resource_type, resource_id, metadata):
    """Structure à laquelle rattacher l'évènement : celle du dossier patient visé
    (pour que l'administrateur de la structure voie aussi les accès externes à ses
    dossiers, ex. téléexpertise), sinon celle de l'acteur."""
    from apps.core.utils import is_uuid
    from apps.patients.models import Patient

    patient_id = metadata.get("patient_id") or (resource_id if resource_type == "patient" else None)
    if patient_id and is_uuid(str(patient_id)):
        try:
            sid = (
                Patient.objects.filter(pk=str(patient_id))
                .values_list("structure_id", flat=True)
                .first()
            )
        except Exception:
            logger.exception("Structure du dossier introuvable pour l'audit")
            sid = None
        if sid:
            return sid
    return getattr(actor, "structure_id", None)


def record(
    *,
    action: str,
    outcome: str,
    actor=None,
    request=None,
    resource_type: str = "",
    resource_id="",
    metadata: dict | None = None,
    structure_id=None,
) -> None:
    """Enregistre un évènement. Ne doit jamais faire échouer la requête métier,
    mais l'échec est loggé (à surveiller : une panne d'audit est un incident)."""
    if actor is None and request is not None:
        user = getattr(request, "user", None)
        actor = user if user is not None and user.is_authenticated else None
    try:
        if structure_id is None:
            structure_id = _resolve_structure(actor, resource_type, resource_id, metadata or {})
        AuditLog.objects.create(
            structure_id=structure_id,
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
