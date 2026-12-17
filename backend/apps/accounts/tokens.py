"""Émission des jetons et gestion du cookie de renouvellement (refresh)."""

from datetime import UTC, datetime

from django.conf import settings
from rest_framework_simplejwt.tokens import RefreshToken


def issue_tokens(user) -> tuple[str, str]:
    refresh = RefreshToken.for_user(user)
    refresh["role"] = user.role  # informatif ; le serveur revérifie toujours en base
    return str(refresh.access_token), str(refresh)


def access_expiry(access: str) -> str:
    from rest_framework_simplejwt.tokens import AccessToken

    exp = AccessToken(access, verify=False)["exp"]
    return datetime.fromtimestamp(exp, tz=UTC).isoformat()


def set_refresh_cookie(response, refresh: str) -> None:
    response.set_cookie(
        settings.JWT_REFRESH_COOKIE_NAME,
        refresh,
        max_age=int(settings.SIMPLE_JWT["REFRESH_TOKEN_LIFETIME"].total_seconds()),
        httponly=True,
        secure=settings.JWT_REFRESH_COOKIE_SECURE,
        samesite=settings.JWT_REFRESH_COOKIE_SAMESITE,
        path=settings.JWT_REFRESH_COOKIE_PATH,
    )


def clear_refresh_cookie(response) -> None:
    response.delete_cookie(
        settings.JWT_REFRESH_COOKIE_NAME,
        path=settings.JWT_REFRESH_COOKIE_PATH,
        samesite=settings.JWT_REFRESH_COOKIE_SAMESITE,
    )


def read_refresh(request) -> str | None:
    """Cookie HttpOnly en priorité ; corps JSON seulement si explicitement autorisé."""
    token = request.COOKIES.get(settings.JWT_REFRESH_COOKIE_NAME)
    if not token and settings.JWT_REFRESH_IN_BODY:
        token = request.data.get("refresh") if hasattr(request, "data") else None
    return token or None
