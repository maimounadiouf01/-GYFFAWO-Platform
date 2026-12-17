"""Synchronisation différée : envoi d'une file d'opérations, récupération des changements."""

import json
import logging
from datetime import timedelta

from django.conf import settings
from django.core.exceptions import ObjectDoesNotExist
from django.core.serializers.json import DjangoJSONEncoder
from django.db import IntegrityError
from django.utils import timezone
from rest_framework import exceptions

from apps.audit import services as audit
from apps.core.exceptions import Conflict, error_code

from .models import SyncOperation
from .registry import ENTITIES

logger = logging.getLogger(__name__)


class Result:
    APPLIED = "applied"  # appliquée
    DUPLICATE = "duplicate"  # déjà appliquée (rejeu de la même opération ou du même objet)
    CONFLICT = "conflict"  # version obsolète : résolution côté terminal (current fourni)
    REJECTED = "rejected"  # données invalides ou état ne permettant pas l'action
    FORBIDDEN = "forbidden"  # droits insuffisants
    NOT_FOUND = "not_found"
    ERROR = "error"  # erreur serveur : à réessayer plus tard


def _view(entity_name, request, action, *, enforce=True):
    """Instancie la vue REST de l'entité pour l'utilisateur courant.
    `enforce` : refus audité (push) ; sinon None si le rôle n'y a pas accès (pull)."""
    view = ENTITIES[entity_name].viewset()
    view.request = request
    view.args, view.kwargs, view.format_kwarg = (), {}, None
    view.action = action
    if enforce:
        view.check_permissions(request)
    elif not all(p.has_permission(request, view) for p in view.get_permissions()):
        return None
    return view


def _apply(op: dict, request) -> dict:
    entity, action = op["entity"], op["action"]
    data = dict(op.get("data") or {})
    if action == "create":
        if op.get("id"):
            data["id"] = str(op["id"])
        view = _view(entity, request, "create")
        instance, replay = view.apply_create(data)
        return {
            "result": Result.DUPLICATE if replay else Result.APPLIED,
            "data": view.get_serializer(instance).data,
        }
    view = _view(entity, request, "partial_update")
    instance = view.get_queryset().filter(pk=op["id"]).first()
    if instance is None:
        return {"result": Result.NOT_FOUND}
    data["version"] = op.get("base_version")
    instance = view.apply_update(instance, data)
    return {"result": Result.APPLIED, "data": view.get_serializer(instance).data}


def _from_exception(exc) -> dict:
    if isinstance(exc, Conflict) and error_code(exc) == "conflict":
        return {"result": Result.CONFLICT, "current": exc.current, "detail": str(exc.detail)}
    if isinstance(exc, (exceptions.PermissionDenied, exceptions.NotAuthenticated)):
        return {"result": Result.FORBIDDEN, "detail": str(exc.detail)}
    if isinstance(exc, exceptions.NotFound | ObjectDoesNotExist):
        return {"result": Result.NOT_FOUND}
    if isinstance(exc, exceptions.ValidationError):
        return {"result": Result.REJECTED, "code": "validation_error", "errors": exc.detail}
    if isinstance(exc, exceptions.APIException):
        return {"result": Result.REJECTED, "code": error_code(exc), "detail": str(exc.detail)}
    raise exc


def push(operations: list[dict], *, request, device_id: str = "") -> list[dict]:
    """Applique les opérations DANS L'ORDRE, chacune indépendamment (une opération
    refusée ne bloque pas les suivantes, sauf si le terminal choisit de s'arrêter)."""
    results = []
    for op in operations:
        op_id = op["op_id"]
        previous = SyncOperation.objects.filter(op_id=op_id).first()
        if previous is not None:
            if previous.user_id != request.user.pk:
                results.append({"op_id": str(op_id), "result": Result.REJECTED,
                                "code": "op_id_conflict"})  # fmt: skip
            else:
                results.append({**previous.response, "op_id": str(op_id), "replayed": True})
            continue
        # Pas de transaction englobante : chaque écriture est déjà atomique dans les
        # services, et un refus d'accès doit rester inscrit au journal d'audit.
        try:
            outcome = _apply(op, request)
        except Exception as exc:  # noqa: BLE001 — chaque opération est isolée
            try:
                outcome = _from_exception(exc)
            except Exception:
                logger.exception("Synchronisation : erreur inattendue (entity=%s)", op["entity"])
                outcome = {"result": Result.ERROR}
        outcome = {"op_id": str(op_id), "entity": op["entity"], "id": str(op.get("id") or ""),
                   **outcome}  # fmt: skip
        if outcome["result"] != Result.ERROR:  # une erreur serveur doit pouvoir être rejouée
            try:
                SyncOperation.objects.create(
                    op_id=op_id,
                    user=request.user,
                    device_id=device_id,
                    entity=op["entity"],
                    action=op["action"],
                    object_id=op.get("id") or None,
                    result=outcome["result"],
                    response=_jsonable(outcome),
                )
            except IntegrityError:  # requête concurrente avec le même op_id
                pass
        results.append(outcome)
    audit.record(
        action="sync.push",
        outcome=audit.Outcome.SUCCESS,
        request=request,
        metadata={"operations": len(operations), "device_id": device_id[:100]},
    )
    return results


def _jsonable(value):
    return json.loads(json.dumps(value, cls=DjangoJSONEncoder))


def pull(*, request, since: int, limit: int, patient_id=None) -> dict:
    """Changements visibles par l'utilisateur depuis le curseur `since`.

    Les changements des dernières `SYNC_SETTLE_SECONDS` secondes ne sont pas encore
    servis : une transaction plus ancienne mais non encore validée ne peut ainsi pas
    être « sautée » par le curseur.
    """
    settled_before = timezone.now() - timedelta(seconds=settings.SYNC_SETTLE_SECONDS)
    candidates = []
    truncated = False
    for name in ENTITIES:
        view = _view(name, request, "list", enforce=False)
        if view is None:
            continue  # entité non accessible à ce rôle
        qs = view.get_queryset().filter(sync_seq__gt=since, updated_at__lte=settled_before)
        if patient_id is not None:
            model = qs.model
            if model._meta.label == "patients.Patient":
                qs = qs.filter(pk=patient_id)
            elif any(f.name == "patient" for f in model._meta.fields):
                qs = qs.filter(patient_id=patient_id)
        rows = list(qs.order_by("sync_seq")[: limit + 1])
        if len(rows) > limit:
            truncated = True
        candidates.extend((row.sync_seq, name, view, row) for row in rows[:limit])
    candidates.sort(key=lambda item: item[0])
    selected = candidates[:limit]
    has_more = truncated or len(candidates) > limit
    changes = [
        {"entity": name, "id": str(row.pk), "seq": seq, "data": view.get_serializer(row).data}
        for seq, name, view, row in selected
    ]
    next_cursor = selected[-1][0] if selected else since
    audit.record(
        action="sync.pull",
        outcome=audit.Outcome.SUCCESS,
        request=request,
        metadata={"since": since, "count": len(changes)},
    )
    return {
        "changes": changes,
        "next_cursor": next_cursor,
        "has_more": has_more,
        "server_time": timezone.now(),
    }
