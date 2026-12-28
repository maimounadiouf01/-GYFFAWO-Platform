"""Cas d'usage de la téléexpertise (machine à états explicite, tracée)."""

from datetime import timedelta

from django.conf import settings
from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import PermissionDenied, ValidationError

from apps.accounts.roles import SPECIALISTS
from apps.audit import services as audit
from apps.core import records
from apps.core.exceptions import InvalidState
from apps.notifications import services as notifications
from apps.patients import services as patient_services
from apps.patients.models import Consent

from . import summary
from .models import SpecialistOpinion, TeleexpertiseMessage
from .models import TeleexpertiseRequest as R

S = R.Status
ENTITY = "teleexpertise_request"


def _notify(users, title, request_obj, body="", actor=None):
    notifications.notify(
        users,
        kind=notifications.Kind.TELEEXPERTISE,
        title=title,
        body=body,
        resource_type=ENTITY,
        resource_id=request_obj.pk,
        actor=actor,
        patient=request_obj.patient,
        structure_id=request_obj.requester_structure_id,
        status=request_obj.status,
    )


def _audit(action, user, obj, http_request, **metadata):
    audit.record(
        action=f"{ENTITY}.{action}",
        outcome=audit.Outcome.SUCCESS,
        actor=user,
        request=http_request,
        resource_type=ENTITY,
        resource_id=obj.pk,
        metadata={"patient_id": str(obj.patient_id), **metadata},
    )


def create_draft(serializer, *, user, http_request=None) -> R:
    data = serializer.validated_data
    obj = records.create(
        serializer,
        user=user,
        entity=ENTITY,
        request=http_request,
        requester=user,
        requester_structure_id=user.structure_id,
        status=S.DRAFT,
        clinical_summary=summary.build(
            data["patient"], reason=data["reason"], question=data["question"]
        ),
        summary_generated_at=timezone.now(),
    )
    return obj


def regenerate_summary(obj: R, *, user, http_request=None) -> R:
    return records.transition(
        obj,
        user=user,
        entity=ENTITY,
        field="status",
        allowed_from=(S.DRAFT,),
        changes={
            "clinical_summary": summary.build(
                obj.patient, reason=obj.reason, question=obj.question
            ),
            "summary_generated_at": timezone.now(),
            "summary_validated_at": None,
            "summary_validated_by": None,
        },
        action="regenerate_summary",
        request=http_request,
    )


def submit(obj: R, *, user, version: int, http_request=None) -> R:
    """La sage-femme atteste avoir relu et validé le résumé, puis transmet."""
    if settings.TELEEXPERTISE_REQUIRES_CONSENT and not patient_services.has_consent(
        obj.patient, Consent.Kind.TELEEXPERTISE
    ):
        raise ValidationError(
            {"consent": ["Consentement au partage avec un spécialiste non enregistré."]}
        )
    if not obj.clinical_summary:
        raise ValidationError({"clinical_summary": ["Résumé clinique vide."]})
    now = timezone.now()
    obj = records.transition(
        obj,
        user=user,
        entity=ENTITY,
        field="status",
        allowed_from=(S.DRAFT,),
        changes={
            "status": S.SUBMITTED,
            "submitted_at": now,
            "summary_validated_at": now,
            "summary_validated_by": user,
        },
        action="submit",
        request=http_request,
        version=version,
    )
    recipients = (
        [obj.specialist] if obj.specialist_id else notifications.users_with_roles(SPECIALISTS)
    )
    _notify(
        recipients,
        f"Nouvelle demande d'avis ({obj.get_priority_display().lower()})",
        obj,
        actor=user,
    )
    return obj


def accept(obj: R, *, user, http_request=None) -> R:
    """Le spécialiste prend la demande en charge (premier arrivé, sous verrou)."""
    if user.role not in SPECIALISTS:
        raise PermissionDenied()
    with transaction.atomic():
        locked = R.objects.select_for_update().get(pk=obj.pk)
        if locked.specialist_id and locked.specialist_id != user.pk:
            raise InvalidState("Demande déjà prise en charge par un autre spécialiste.")
        obj = records.transition(
            locked,
            user=user,
            entity=ENTITY,
            field="status",
            allowed_from=(S.SUBMITTED,),
            changes={"status": S.ACCEPTED, "specialist": user, "accepted_at": timezone.now()},
            action="accept",
            request=http_request,
        )
    _notify([obj.requester], "Votre demande d'avis a été prise en charge", obj, actor=user)
    return obj


def add_message(obj: R, *, user, kind: str, body: str, document=None, http_request=None):
    from . import policies

    specialist = policies.is_assigned_specialist(user, obj)
    requester = policies.is_requester_side(user, obj)
    if not (specialist or requester):
        raise PermissionDenied("Vous ne participez pas à cette demande.")
    if obj.status in (S.DRAFT, S.SUBMITTED, S.CLOSED, S.CANCELLED):
        raise InvalidState("Les échanges sont fermés dans l'état actuel de la demande.")
    if document is not None and document.patient_id != obj.patient_id:
        raise ValidationError({"document": ["N'appartient pas à cette patiente."]})
    K = TeleexpertiseMessage.Kind
    if kind == K.INFO_REQUEST and not specialist:
        raise PermissionDenied("Seul le spécialiste peut demander des compléments.")
    if kind == K.INFO_RESPONSE and not requester:
        raise PermissionDenied("Seul le demandeur fournit les compléments.")
    with transaction.atomic():
        message = TeleexpertiseMessage.objects.create(
            request=obj, author=user, kind=kind, body=body, document=document
        )
        if kind == K.INFO_REQUEST and obj.status in (S.ACCEPTED, S.ANSWERED):
            obj = records.transition(
                obj, user=user, entity=ENTITY, field="status",
                allowed_from=(S.ACCEPTED, S.ANSWERED), changes={"status": S.INFO_REQUESTED},
                action="info_request", request=http_request,
            )  # fmt: skip
        elif kind == K.INFO_RESPONSE and obj.status == S.INFO_REQUESTED:
            obj = records.transition(
                obj, user=user, entity=ENTITY, field="status",
                allowed_from=(S.INFO_REQUESTED,), changes={"status": S.ACCEPTED},
                action="info_response", request=http_request,
            )  # fmt: skip
    _audit("message", user, obj, http_request, kind=kind)
    other = obj.requester if specialist else obj.specialist
    _notify([other], "Nouveau message sur une demande d'avis", obj, actor=user)
    return message


def give_opinion(obj: R, *, user, http_request=None, **data) -> SpecialistOpinion:
    from . import policies

    if not policies.is_assigned_specialist(user, obj):
        raise PermissionDenied("Seul le spécialiste assigné peut rendre un avis.")
    audio = data.get("audio")
    if audio is not None and audio.patient_id != obj.patient_id:
        raise ValidationError({"audio": ["N'appartient pas à cette patiente."]})
    with transaction.atomic():
        obj = records.transition(
            obj,
            user=user,
            entity=ENTITY,
            field="status",
            allowed_from=(S.ACCEPTED, S.INFO_REQUESTED, S.ANSWERED),
            changes={"status": S.ANSWERED, "answered_at": timezone.now()},
            action="answer",
            request=http_request,
        )
        opinion = SpecialistOpinion.objects.create(request=obj, specialist=user, **data)
    _notify([obj.requester], "Avis spécialisé disponible", obj, actor=user)
    return opinion


def close(obj: R, *, user, final_decision: str, http_request=None) -> R:
    from . import policies

    if not policies.is_requester_side(user, obj):
        raise PermissionDenied("Seule la structure demandeuse clôture la demande.")
    if not final_decision.strip():
        raise ValidationError({"final_decision": ["La décision finale est obligatoire."]})
    obj = records.transition(
        obj,
        user=user,
        entity=ENTITY,
        field="status",
        allowed_from=(S.ANSWERED,),
        changes={"status": S.CLOSED, "closed_at": timezone.now(), "final_decision": final_decision},
        action="close",
        request=http_request,
    )
    if obj.specialist_id:
        _notify([obj.specialist], "Demande d'avis clôturée", obj, actor=user)
    return obj


def cancel(obj: R, *, user, http_request=None) -> R:
    from . import policies

    if not policies.is_requester_side(user, obj):
        raise PermissionDenied()
    obj = records.transition(
        obj,
        user=user,
        entity=ENTITY,
        field="status",
        allowed_from=(S.DRAFT, S.SUBMITTED),
        changes={"status": S.CANCELLED, "closed_at": timezone.now()},
        action="cancel",
        request=http_request,
    )
    return obj


# --- Téléassistance (séance vidéo JaaS) -------------------------------------------

SESSION_STATES = (S.ACCEPTED, S.INFO_REQUESTED, S.ANSWERED)


def _require_video():
    from apps.core.exceptions import ServiceUnavailable

    from . import video

    if not video.is_configured():
        raise ServiceUnavailable(
            "La vidéo de téléassistance n'est pas configurée sur ce serveur.",
            code="video_not_configured",
        )
    return video


def schedule_session(obj: R, *, user, scheduled_at, http_request=None) -> R:
    """Le spécialiste en charge planifie (ou replanifie) la séance ; passage en téléassistance."""
    video = _require_video()
    if obj.specialist_id != user.pk:
        raise PermissionDenied("Réservé au spécialiste en charge de la demande.")
    now = timezone.now()
    if scheduled_at < now - timedelta(minutes=5):
        raise ValidationError(
            {"scheduled_at": ["La séance ne peut pas être planifiée dans le passé."]}
        )
    if scheduled_at > now + timedelta(days=30):
        raise ValidationError({"scheduled_at": ["Au plus 30 jours à l'avance."]})
    rescheduled = bool(obj.session_scheduled_at)
    obj = records.transition(
        obj,
        user=user,
        entity=ENTITY,
        field="status",
        allowed_from=SESSION_STATES,
        changes={
            "mode": R.Mode.TELEASSISTANCE,
            "session_url": obj.session_url or video.new_room_url(),
            "session_scheduled_at": scheduled_at,
        },
        action="session_schedule",
        request=http_request,
    )
    _notify(
        [obj.requester],
        "Séance de téléassistance replanifiée"
        if rescheduled
        else "Séance de téléassistance planifiée",
        obj,
        actor=user,
    )
    return obj


def cancel_session(obj: R, *, user, http_request=None) -> R:
    if obj.specialist_id != user.pk:
        raise PermissionDenied("Réservé au spécialiste en charge de la demande.")
    if not obj.session_scheduled_at:
        raise InvalidState("Aucune séance planifiée.")
    obj = records.transition(
        obj,
        user=user,
        entity=ENTITY,
        field="status",
        allowed_from=SESSION_STATES,
        # Nouvelle salle à la prochaine planification : l'ancien lien devient inutilisable.
        changes={"session_url": "", "session_scheduled_at": None},
        action="session_cancel",
        request=http_request,
    )
    _notify([obj.requester], "Séance de téléassistance annulée", obj, actor=user)
    return obj


def join_session(obj: R, *, user, is_specialist: bool, http_request=None) -> dict:
    """Jeton d'entrée en séance, pour un participant de la demande uniquement."""
    video = _require_video()
    if obj.status not in SESSION_STATES:
        raise InvalidState("La séance n'est accessible que pendant la prise en charge.")
    if not (obj.session_url and obj.session_scheduled_at):
        raise InvalidState("Aucune séance planifiée.", code="session_not_scheduled")
    opens_at = obj.session_scheduled_at - timedelta(
        minutes=settings.TELEASSISTANCE_JOIN_EARLY_MINUTES
    )
    if timezone.now() < opens_at:
        raise InvalidState(
            "La salle ouvre "
            f"{settings.TELEASSISTANCE_JOIN_EARLY_MINUTES} minutes avant l'heure prévue.",
            code="session_not_open",
        )
    payload = video.join_payload(user, obj.session_url, moderator=is_specialist)
    _audit("session_join", user, obj, http_request, role=user.role)
    return payload
