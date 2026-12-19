"""Services génériques d'écriture des enregistrements synchronisables.

Utilisés à la fois par les endpoints REST et par la synchronisation hors ligne
(`/sync/push/`) : les mêmes validations, contrôles de version, historiques et
audits s'appliquent quel que soit le canal.
"""

from django.db import IntegrityError, transaction
from django.forms.models import model_to_dict
from rest_framework.exceptions import ValidationError

from apps.audit import services as audit

from .exceptions import Conflict
from .models import RecordRevision


def parse_version(value) -> int:
    """La version connue du client est OBLIGATOIRE pour toute modification."""
    try:
        version = int(value)
    except (TypeError, ValueError):
        raise ValidationError(
            {"version": ["Version obligatoire (entier) pour toute modification."]}
        ) from None
    if version < 1:
        raise ValidationError({"version": ["Version invalide."]})
    return version


def snapshot(instance) -> dict:
    data = model_to_dict(instance)
    data.pop("file", None)  # pas de contenu binaire dans l'historique
    # model_to_dict renvoie les relations plusieurs-à-plusieurs sous forme d'instances
    # (ex. pièces jointes d'une téléexpertise), non sérialisables en JSON : on garde les ids.
    for key, value in data.items():
        if isinstance(value, (list, tuple)):
            data[key] = [getattr(item, "pk", item) for item in value]
    return data


def _patient_id(instance):
    return getattr(instance, "patient_id", None) or (
        instance.pk if instance._meta.label == "patients.Patient" else None
    )


def create(serializer, *, user, entity: str, request=None, **extra):
    """Crée l'objet ; une violation d'unicité devient une erreur 400 lisible."""
    try:
        with transaction.atomic():
            instance = serializer.save(**extra)
    except IntegrityError as exc:
        raise ValidationError(
            {"non_field_errors": ["Cet enregistrement existe déjà ou viole une contrainte."]}
        ) from exc
    audit.record(
        action=f"{entity}.create",
        outcome=audit.Outcome.SUCCESS,
        actor=user,
        request=request,
        resource_type=entity,
        resource_id=instance.pk,
        metadata={"patient_id": str(_patient_id(instance))} if _patient_id(instance) else None,
    )
    return instance


def update(serializer, *, user, entity: str, version: int, request=None, current=None, **extra):
    """Met à jour sous verrou, si et seulement si la version du client est la version
    courante. Sinon : HTTP 409 avec l'état serveur (`current`) pour résolution."""
    model = type(serializer.instance)
    try:
        with transaction.atomic():
            locked = model.objects.select_for_update().get(pk=serializer.instance.pk)
            if locked.version != version:
                raise Conflict(current=current(locked) if current else {"version": locked.version})
            RecordRevision.objects.create(
                entity=entity,
                object_id=locked.pk,
                patient_id=_patient_id(locked),
                version=locked.version,
                change=RecordRevision.Change.UPDATE,
                snapshot=snapshot(locked),
                changed_by=user,
            )
            serializer.instance = locked
            instance = serializer.save(**extra)
    except IntegrityError as exc:
        raise ValidationError(
            {"non_field_errors": ["Modification contraire à une contrainte d'unicité."]}
        ) from exc
    audit.record(
        action=f"{entity}.update",
        outcome=audit.Outcome.SUCCESS,
        actor=user,
        request=request,
        resource_type=entity,
        resource_id=instance.pk,
        metadata={
            "fields": sorted(serializer.validated_data),
            **({"patient_id": str(_patient_id(instance))} if _patient_id(instance) else {}),
        },
    )
    return instance


def void(instance, *, user, entity: str, reason: str, request=None, status="entered_in_error"):
    """Annule une saisie (jamais de suppression d'une donnée médicale)."""
    reason = (reason or "").strip()
    if len(reason) < 5:
        raise ValidationError({"reason": ["Motif d'annulation obligatoire (5 caractères min.)."]})
    model = type(instance)
    with transaction.atomic():
        locked = model.objects.select_for_update().get(pk=instance.pk)
        if locked.status == status:
            return locked
        RecordRevision.objects.create(
            entity=entity,
            object_id=locked.pk,
            patient_id=_patient_id(locked),
            version=locked.version,
            change=RecordRevision.Change.VOID,
            snapshot=snapshot(locked),
            changed_by=user,
        )
        locked.status = status
        locked.void_reason = reason[:500]
        locked.save()
    audit.record(
        action=f"{entity}.void",
        outcome=audit.Outcome.SUCCESS,
        actor=user,
        request=request,
        resource_type=entity,
        resource_id=locked.pk,
        metadata={"patient_id": str(_patient_id(locked))} if _patient_id(locked) else None,
    )
    return locked


def transition(
    instance,
    *,
    user,
    entity: str,
    field: str,
    allowed_from,
    changes: dict,
    action: str,
    request=None,
    version: int | None = None,
):
    """Transition d'état sous verrou (machine à états explicite), historisée et auditée.

    `allowed_from` : états de départ autorisés pour `field`. Sinon HTTP 409 `invalid_state`.
    """
    from .exceptions import InvalidState

    model = type(instance)
    with transaction.atomic():
        locked = model.objects.select_for_update().get(pk=instance.pk)
        if version is not None and locked.version != version:
            raise Conflict(current={"version": locked.version})
        if getattr(locked, field) not in allowed_from:
            raise InvalidState(f"Action impossible : état actuel « {getattr(locked, field)} ».")
        previous_state = getattr(locked, field)
        if hasattr(locked, "version"):
            RecordRevision.objects.create(
                entity=entity,
                object_id=locked.pk,
                patient_id=_patient_id(locked),
                version=locked.version,
                change=RecordRevision.Change.UPDATE,
                snapshot=snapshot(locked),
                changed_by=user,
            )
        for key, value in changes.items():
            setattr(locked, key, value)
        locked.save()
    audit.record(
        action=f"{entity}.{action}",
        outcome=audit.Outcome.SUCCESS,
        actor=user,
        request=request,
        resource_type=entity,
        resource_id=locked.pk,
        metadata={
            # Changement d'état (valeurs codées, jamais de contenu médical).
            "from": str(previous_state),
            "to": str(getattr(locked, field)),
            **({"patient_id": str(_patient_id(locked))} if _patient_id(locked) else {}),
        },
    )
    return locked
