"""Séances vidéo de téléassistance via JaaS (Jitsi as a Service, 8x8).

- Chaque demande dispose d'une salle privée au nom aléatoire (aucune donnée de la patiente).
- L'accès passe par un jeton JWT signé par le backend (RS256, clé privée JaaS), limité à
  cette salle et de courte durée, délivré uniquement aux participants de la demande.
- Enregistrement, diffusion, transcription et appels téléphoniques sont désactivés dans
  le jeton.
- Sans configuration (`JAAS_APP_ID`, `JAAS_API_KEY_ID`, `JAAS_PRIVATE_KEY`), la vidéo est
  signalée comme indisponible : aucun lien n'est simulé.
"""

import secrets
import time

import jwt
from django.conf import settings

DOMAIN = "8x8.vc"


def is_configured() -> bool:
    return bool(settings.JAAS_APP_ID and settings.JAAS_API_KEY_ID and settings.JAAS_PRIVATE_KEY)


def _app_id() -> str:
    return settings.JAAS_APP_ID.strip()


def _kid() -> str:
    key_id = settings.JAAS_API_KEY_ID.strip()
    # La console JaaS affiche l'identifiant complet « appId/keyId » ; on accepte aussi keyId seul.
    return key_id if "/" in key_id else f"{_app_id()}/{key_id}"


def _private_key() -> str:
    # Variable d'environnement sur une ligne : les sauts de ligne PEM peuvent être écrits « \n ».
    return settings.JAAS_PRIVATE_KEY.replace("\\n", "\n").strip()


def new_room_url() -> str:
    """URL de salle privée : nom aléatoire de 32 caractères hexadécimaux."""
    return f"https://{DOMAIN}/{_app_id()}/gyffawo{secrets.token_hex(16)}"


def room_of(session_url: str) -> str:
    return session_url.rstrip("/").rsplit("/", 1)[-1]


def join_payload(user, session_url: str, *, moderator: bool) -> dict:
    """Paramètres d'entrée dans la salle pour `user` (jeton signé et nom complet de salle)."""
    room = room_of(session_url)
    now = int(time.time())
    expires = now + settings.JAAS_TOKEN_TTL_MINUTES * 60
    display = f"{user.first_name} {user.last_name}".strip() or user.get_role_display()
    claims = {
        "aud": "jitsi",
        "iss": "chat",
        "sub": _app_id(),
        "room": room,
        "iat": now,
        "nbf": now - 60,
        "exp": expires,
        "context": {
            # Identité professionnelle minimale : ni e-mail ni photo.
            "user": {
                "id": str(user.pk),
                "name": display,
                "moderator": "true" if moderator else "false",
            },
            "features": {
                "livestreaming": False,
                "recording": False,
                "transcription": False,
                "outbound-call": False,
                "sip-outbound-call": False,
                "file-upload": False,
            },
            "room": {"regex": False},
        },
    }
    token = jwt.encode(
        claims, _private_key(), algorithm="RS256", headers={"kid": _kid(), "typ": "JWT"}
    )
    return {
        "domain": DOMAIN,
        "script_url": f"https://{DOMAIN}/{_app_id()}/external_api.js",
        "room_name": f"{_app_id()}/{room}",
        "jwt": token,
        "display_name": display,
        "moderator": moderator,
        "expires_at": expires,
    }
