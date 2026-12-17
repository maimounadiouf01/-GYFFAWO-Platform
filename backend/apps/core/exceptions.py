"""Format d'erreur unique de l'API (contrat avec le frontend).

Toute erreur renvoie :
    {"code": "<code_machine>", "detail": "<message lisible>", "errors": {...}?, ...}

Les erreurs 500 ne divulguent jamais d'information interne (trace, requête, données).
"""

import logging

from django.core.exceptions import PermissionDenied as DjangoPermissionDenied
from django.core.exceptions import ValidationError as DjangoValidationError
from django.http import Http404
from rest_framework import exceptions, status
from rest_framework.response import Response
from rest_framework.views import exception_handler as drf_exception_handler

logger = logging.getLogger(__name__)


def error_code(exc) -> str:
    """Code machine effectif d'une exception API (celui passé à la levée, sinon par défaut)."""
    return getattr(getattr(exc, "detail", None), "code", None) or getattr(
        exc, "default_code", "error"
    )


class Conflict(exceptions.APIException):
    """La ressource a changé depuis la version connue du client (synchronisation)."""

    status_code = status.HTTP_409_CONFLICT
    default_detail = "La ressource a été modifiée entre-temps."
    default_code = "conflict"

    def __init__(self, detail=None, code=None, current=None):
        super().__init__(detail, code)
        self.current = current


class Locked(Conflict):
    """La ressource est verrouillée (ex. consultation validée)."""

    default_detail = "Cette ressource est verrouillée et ne peut plus être modifiée."
    default_code = "locked"


class InvalidState(Conflict):
    """Transition d'état impossible (ex. répondre à une demande clôturée)."""

    default_detail = "Action impossible dans l'état actuel de la ressource."
    default_code = "invalid_state"


class ServiceUnavailable(exceptions.APIException):
    status_code = status.HTTP_503_SERVICE_UNAVAILABLE
    default_detail = "Service temporairement indisponible."
    default_code = "service_unavailable"


def api_exception_handler(exc, context):
    if isinstance(exc, DjangoValidationError):
        exc = exceptions.ValidationError({"non_field_errors": list(exc.messages)})
    elif isinstance(exc, Http404):
        exc = exceptions.NotFound()
    elif isinstance(exc, DjangoPermissionDenied):
        exc = exceptions.PermissionDenied()

    response = drf_exception_handler(exc, context)
    if response is None:
        # Erreur inattendue : journaliser sans données de requête, réponse neutre.
        view = context.get("view")
        logger.exception("Erreur interne non gérée (vue=%s)", type(view).__name__)
        return Response(
            {"code": "server_error", "detail": "Erreur interne du serveur."},
            status=status.HTTP_500_INTERNAL_SERVER_ERROR,
        )

    if isinstance(exc, exceptions.ValidationError):
        body = {"code": "validation_error", "detail": "Données invalides.", "errors": response.data}
        if isinstance(response.data, list):
            body["errors"] = {"non_field_errors": response.data}
    else:
        data = response.data
        detail = data.get("detail", "") if isinstance(data, dict) else str(data)
        code = error_code(exc)
        if isinstance(data, dict) and isinstance(data.get("code"), str):
            code = data["code"]  # SimpleJWT : token_not_valid, etc.
        body = {"code": code, "detail": str(detail)}
        if isinstance(exc, exceptions.Throttled) and exc.wait is not None:
            body["retry_after"] = int(exc.wait)
        if isinstance(exc, Conflict) and exc.current is not None:
            body["current"] = exc.current
    response.data = body
    return response
