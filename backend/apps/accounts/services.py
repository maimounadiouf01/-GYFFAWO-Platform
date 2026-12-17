"""Cas d'usage des comptes : connexion (verrouillage), inscription patiente,
gestion des utilisateurs par les administrateurs, changement de mot de passe."""

from datetime import timedelta

from django.conf import settings
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework_simplejwt.token_blacklist.models import BlacklistedToken, OutstandingToken

from apps.audit import services as audit

from .models import User
from .roles import (
    MANAGEABLE_BY_ADMIN,
    MANAGEABLE_BY_SUPER_ADMIN,
    STRUCTURE_REQUIRED,
    Role,
)


def check_password_strength(password: str, *, user, field: str = "password") -> None:
    """Applique AUTH_PASSWORD_VALIDATORS ; erreurs rendues en 400 sur le bon champ."""
    try:
        validate_password(password, user=user)
    except DjangoValidationError as exc:
        raise ValidationError({field: list(exc.messages)}) from None


# --- Connexion ---------------------------------------------------------------


def find_by_email(email: str) -> User | None:
    return User.objects.filter(email=(email or "").strip().lower()).first()


def register_login_failure(user: User | None) -> None:
    if user is None:
        return
    user.failed_login_attempts += 1
    if user.failed_login_attempts >= settings.LOGIN_MAX_FAILURES:
        user.locked_until = timezone.now() + timedelta(minutes=settings.LOGIN_LOCKOUT_MINUTES)
        user.failed_login_attempts = 0
        audit.record(
            action="auth.lockout",
            outcome=audit.Outcome.SUCCESS,
            actor=user,
            resource_type="user",
            resource_id=user.pk,
        )
    user.save(update_fields=["failed_login_attempts", "locked_until"])


def register_login_success(user: User) -> None:
    if user.failed_login_attempts or user.locked_until:
        user.failed_login_attempts = 0
        user.locked_until = None
        user.save(update_fields=["failed_login_attempts", "locked_until"])


def revoke_all_refresh_tokens(user: User) -> None:
    """Déconnecte l'utilisateur de tous ses appareils."""
    for token in OutstandingToken.objects.filter(user=user):
        BlacklistedToken.objects.get_or_create(token=token)


# --- Inscription d'une patiente ----------------------------------------------


def register_patient(*, email, password, first_name, last_name, phone="", request=None) -> User:
    if not settings.PATIENT_SELF_REGISTRATION:
        raise PermissionDenied("L'inscription en ligne est désactivée.")
    email = email.strip().lower()
    if User.objects.filter(email=email).exists():
        raise ValidationError({"email": ["Un compte existe déjà avec cette adresse."]})
    candidate = User(email=email, first_name=first_name, last_name=last_name, role=Role.PATIENTE)
    check_password_strength(password, user=candidate)
    user = User.objects.create_user(
        email=email,
        password=password,
        first_name=first_name,
        last_name=last_name,
        phone=phone,
        role=Role.PATIENTE,
    )
    audit.record(
        action="account.register",
        outcome=audit.Outcome.SUCCESS,
        actor=user,
        request=request,
        resource_type="user",
        resource_id=user.pk,
    )
    return user


def change_password(user: User, *, current: str, new: str, request=None) -> None:
    if not user.check_password(current):
        raise ValidationError({"current_password": ["Mot de passe actuel incorrect."]})
    check_password_strength(new, user=user, field="new_password")
    user.set_password(new)
    user.save(update_fields=["password"])
    revoke_all_refresh_tokens(user)
    audit.record(
        action="auth.password_change",
        outcome=audit.Outcome.SUCCESS,
        actor=user,
        request=request,
        resource_type="user",
        resource_id=user.pk,
    )


# --- Administration des comptes ----------------------------------------------


def manageable_users(actor: User):
    """Comptes visibles/gérables par un administrateur (moindre privilège)."""
    if actor.role == Role.SUPER_ADMIN:
        return User.objects.select_related("structure")
    if actor.role == Role.ADMIN and actor.structure_id:
        return User.objects.select_related("structure").filter(
            structure_id=actor.structure_id, role__in=MANAGEABLE_BY_ADMIN
        )
    return User.objects.none()


def _check_assignment(actor: User, role: str, structure) -> None:
    allowed = MANAGEABLE_BY_SUPER_ADMIN if actor.role == Role.SUPER_ADMIN else MANAGEABLE_BY_ADMIN
    if role not in allowed:
        raise PermissionDenied("Vous ne pouvez pas attribuer ce rôle.")
    if actor.role == Role.ADMIN and (structure is None or structure.pk != actor.structure_id):
        raise PermissionDenied("Vous ne pouvez gérer que les comptes de votre structure.")
    if role in STRUCTURE_REQUIRED and structure is None:
        raise ValidationError({"structure_id": ["Ce rôle exige une structure de rattachement."]})
    if role == Role.PATIENTE and structure is not None:
        raise ValidationError({"structure_id": ["Un compte patiente n'a pas de structure."]})


@transaction.atomic
def create_user(actor: User, *, password: str, request=None, **data) -> User:
    _check_assignment(actor, data["role"], data.get("structure"))
    candidate = User(**data)
    check_password_strength(password, user=candidate)
    user = User.objects.create_user(password=password, **data)
    audit.record(
        action="account.create",
        outcome=audit.Outcome.SUCCESS,
        actor=actor,
        request=request,
        resource_type="user",
        resource_id=user.pk,
        metadata={"role": user.role},
    )
    return user


@transaction.atomic
def update_user(actor: User, user: User, *, request=None, **data) -> User:
    if user.role == Role.SUPER_ADMIN and actor.pk != user.pk:
        raise PermissionDenied("Un super-administrateur ne peut être modifié que via la console.")
    new_role = data.get("role", user.role)
    new_structure = data["structure"] if "structure" in data else user.structure
    if user.role != Role.SUPER_ADMIN:
        _check_assignment(actor, new_role, new_structure)
    changed = sorted(k for k, v in data.items() if getattr(user, k) != v)
    for key, value in data.items():
        setattr(user, key, value)
    user.save()
    if "role" in changed or "structure" in changed:
        # Un changement de rôle ou de structure change les droits : session à rouvrir.
        revoke_all_refresh_tokens(user)
    audit.record(
        action="account.update",
        outcome=audit.Outcome.SUCCESS,
        actor=actor,
        request=request,
        resource_type="user",
        resource_id=user.pk,
        metadata={"fields": changed},
    )
    return user


def set_active(actor: User, user: User, active: bool, request=None) -> User:
    if user.pk == actor.pk:
        raise PermissionDenied("Vous ne pouvez pas modifier l'état de votre propre compte.")
    if user.role == Role.SUPER_ADMIN:
        raise PermissionDenied("Un super-administrateur ne peut être modifié que via la console.")
    user.is_active = active
    if active:
        user.failed_login_attempts = 0
        user.locked_until = None
    user.save(update_fields=["is_active", "failed_login_attempts", "locked_until"])
    if not active:
        revoke_all_refresh_tokens(user)
    audit.record(
        action="account.activate" if active else "account.deactivate",
        outcome=audit.Outcome.SUCCESS,
        actor=actor,
        request=request,
        resource_type="user",
        resource_id=user.pk,
    )
    return user
