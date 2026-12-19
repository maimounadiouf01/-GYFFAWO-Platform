"""Cas d'usage du module patients : liaison compte ↔ dossier, consentements,
accès exceptionnel (bris de glace)."""

import hashlib
import hmac
import secrets
from datetime import timedelta

from django.conf import settings
from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError

from apps.accounts.roles import Role
from apps.audit import services as audit
from apps.core.exceptions import InvalidState
from apps.notifications import services as notifications

from .models import Consent, EmergencyAccess, Patient, PatientLinkCode

CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"  # sans caractères ambigus (0/O, 1/I/L)
CODE_LENGTH = 8


def _normalize_code(code: str) -> str:
    return "".join(ch for ch in (code or "").upper() if ch.isalnum())


def _hash_code(code: str) -> str:
    key = settings.SECRET_KEY.encode()
    return hmac.new(key, _normalize_code(code).encode(), hashlib.sha256).hexdigest()


@transaction.atomic
def issue_link_code(patient: Patient, *, user, request=None) -> tuple[str, PatientLinkCode]:
    """Génère un code à usage unique à remettre à la patiente (oralement ou sur papier).
    Tout code précédent non utilisé est invalidé."""
    if patient.user_id:
        raise InvalidState("Ce dossier est déjà relié à un compte patiente.")
    now = timezone.now()
    PatientLinkCode.objects.filter(patient=patient, used_at__isnull=True).update(expires_at=now)
    raw = "".join(secrets.choice(CODE_ALPHABET) for _ in range(CODE_LENGTH))
    link = PatientLinkCode.objects.create(
        patient=patient,
        code_hash=_hash_code(raw),
        created_by=user,
        expires_at=now + timedelta(hours=settings.PATIENT_LINK_CODE_TTL_HOURS),
    )
    audit.record(
        action="patient.link_code.issue",
        outcome=audit.Outcome.SUCCESS,
        actor=user,
        request=request,
        resource_type="patient",
        resource_id=patient.pk,
    )
    return f"{raw[:4]}-{raw[4:]}", link


@transaction.atomic
def link_account(user, code: str, request=None) -> Patient:
    if user.role != Role.PATIENTE:
        raise PermissionDenied("Réservé aux comptes patientes.")
    if hasattr(user, "patient_record"):
        raise InvalidState("Votre compte est déjà relié à un dossier.")
    link = (
        PatientLinkCode.objects.select_for_update()
        .select_related("patient")
        .filter(code_hash=_hash_code(code), used_at__isnull=True, expires_at__gt=timezone.now())
        .first()
    )
    if link is None:
        audit.record(
            action="patient.link", outcome=audit.Outcome.FAILURE, actor=user, request=request
        )
        raise ValidationError({"code": ["Code invalide ou expiré."]})
    patient = Patient.objects.select_for_update().get(pk=link.patient_id)
    if patient.user_id:
        raise InvalidState("Ce dossier est déjà relié à un compte.")
    patient.user = user
    patient.save(update_fields=["user"])
    link.used_at = timezone.now()
    link.save(update_fields=["used_at"])
    audit.record(
        action="patient.link",
        outcome=audit.Outcome.SUCCESS,
        actor=user,
        request=request,
        resource_type="patient",
        resource_id=patient.pk,
    )
    return patient


def record_consent(patient: Patient, *, user, request=None, **data) -> Consent:
    consent = Consent.objects.create(patient=patient, recorded_by=user, **data)
    audit.record(
        action="patient.consent",
        outcome=audit.Outcome.SUCCESS,
        actor=user,
        request=request,
        resource_type="patient",
        resource_id=patient.pk,
        metadata={"kind": consent.kind, "granted": consent.granted},
    )
    return consent


def has_consent(patient: Patient, kind: str) -> bool:
    latest = Consent.objects.filter(patient=patient, kind=kind).order_by("-recorded_at").first()
    return bool(latest and latest.granted)


@transaction.atomic
def grant_emergency_access(
    *, user, patient_id, justification: str, minutes: int, request=None
) -> EmergencyAccess:
    if user.role != Role.SUPER_ADMIN:
        raise PermissionDenied()
    justification = (justification or "").strip()
    if len(justification) < 30:
        raise ValidationError({"justification": ["Justification détaillée obligatoire (30+)."]})
    if not 1 <= minutes <= settings.EMERGENCY_ACCESS_MAX_MINUTES:
        raise ValidationError(
            {"duration_minutes": [f"Entre 1 et {settings.EMERGENCY_ACCESS_MAX_MINUTES} minutes."]}
        )
    patient = Patient.objects.filter(pk=patient_id).first()
    if patient is None:
        raise NotFound()
    grant = EmergencyAccess.objects.create(
        user=user,
        patient=patient,
        justification=justification,
        expires_at=timezone.now() + timedelta(minutes=minutes),
    )
    audit.record(
        action="patient.emergency_access.grant",
        outcome=audit.Outcome.SUCCESS,
        actor=user,
        request=request,
        resource_type="patient",
        resource_id=patient.pk,
        metadata={"grant_id": str(grant.pk), "minutes": minutes},
    )
    notifications.notify(
        notifications.users_with_roles([Role.ADMIN], structure_id=patient.structure_id),
        kind=notifications.Kind.SECURITY,
        title="Accès exceptionnel à un dossier",
        body="Un super-administrateur a ouvert un accès exceptionnel tracé à un dossier "
        "de votre structure.",
        resource_type="emergency_access",
        resource_id=grant.pk,
        actor=user,
        patient=patient,
    )
    return grant


def revoke_emergency_access(grant: EmergencyAccess, *, user, request=None) -> EmergencyAccess:
    if grant.revoked_at is None:
        grant.revoked_at = timezone.now()
        grant.save(update_fields=["revoked_at", "updated_at"])
        audit.record(
            action="patient.emergency_access.revoke",
            outcome=audit.Outcome.SUCCESS,
            actor=user,
            request=request,
            resource_type="patient",
            resource_id=grant.patient_id,
        )
    return grant
