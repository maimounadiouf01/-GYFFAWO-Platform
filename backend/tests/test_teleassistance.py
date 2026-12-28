"""Téléassistance : planification, accès à la séance (jeton JaaS), cloisonnement, traçabilité."""

from datetime import timedelta

import jwt
import pytest
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from django.test import override_settings
from django.utils import timezone

from apps.audit.models import AuditLog
from apps.notifications.models import Notification

from .test_teleexpertise import URL, draft, submit

pytestmark = pytest.mark.django_db
APP = "vpaas-magic-cookie-0123456789abcdef"

_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
PRIVATE_PEM = _key.private_bytes(
    serialization.Encoding.PEM,
    serialization.PrivateFormat.PKCS8,
    serialization.NoEncryption(),
).decode()
PUBLIC_PEM = (
    _key.public_key()
    .public_bytes(serialization.Encoding.PEM, serialization.PublicFormat.SubjectPublicKeyInfo)
    .decode()
)
JAAS = {
    "JAAS_APP_ID": APP,
    "JAAS_API_KEY_ID": f"{APP}/abc123",
    # Forme « une ligne » d'une variable d'environnement : sauts de ligne écrits « \n ».
    "JAAS_PRIVATE_KEY": PRIVATE_PEM.replace("\n", "\\n"),
    "TELEASSISTANCE_JOIN_EARLY_MINUTES": 30,
}
# Indépendant du `.env` local : simule une installation sans compte JaaS.
NO_JAAS = {"JAAS_APP_ID": "", "JAAS_API_KEY_ID": "", "JAAS_PRIVATE_KEY": ""}


@pytest.fixture
def accepted(client_for, sage_femme, gynecologue, patient):
    req = submit(client_for(sage_femme), draft(client_for(sage_femme), patient))
    r = client_for(gynecologue).post(f"{URL}{req['id']}/accept/")
    assert r.status_code == 200
    return r.json()


def _soon(minutes=10):
    return (timezone.now() + timedelta(minutes=minutes)).isoformat()


def test_video_status_reports_configuration(client_for, sage_femme):
    c = client_for(sage_femme)
    with override_settings(**NO_JAAS):
        assert c.get(f"{URL}video-status/").json()["enabled"] is False
    with override_settings(**JAAS):
        body = c.get(f"{URL}video-status/").json()
    assert body == {"enabled": True, "provider": "jaas", "join_early_minutes": 30}
    assert "key" not in str(body).lower()


@override_settings(**NO_JAAS)
def test_unconfigured_video_is_refused_explicitly(client_for, gynecologue, accepted):
    r = client_for(gynecologue).post(
        f"{URL}{accepted['id']}/session/", {"scheduled_at": _soon()}, format="json"
    )
    assert r.status_code == 503 and r.json()["code"] == "video_not_configured"


@override_settings(**JAAS)
def test_specialist_schedules_and_participants_join(client_for, sage_femme, gynecologue, accepted):
    g = client_for(gynecologue)
    r = g.post(f"{URL}{accepted['id']}/session/", {"scheduled_at": _soon()}, format="json")
    assert r.status_code == 200, r.json()
    req = r.json()
    assert req["mode"] == "teleassistance" and req["session_scheduled_at"]
    room = req["session_url"].rsplit("/", 1)[-1]
    assert req["session_url"].startswith(f"https://8x8.vc/{APP}/gyffawo") and len(room) == 39
    assert "diop" not in room.lower() and "awa" not in room.lower()

    # Le demandeur est notifié, sans contenu médical.
    note = Notification.objects.filter(recipient=sage_femme, resource_id=accepted["id"]).first()
    assert note.title == "Séance de téléassistance planifiée"
    assert "Saignements" not in f"{note.title} {note.body}"

    for user, moderator in ((gynecologue, True), (sage_femme, False)):
        r = client_for(user).post(f"{URL}{accepted['id']}/session/join/")
        assert r.status_code == 200, r.json()
        assert r["Cache-Control"] == "no-store"
        data = r.json()
        assert data["room_name"] == f"{APP}/{room}" and data["domain"] == "8x8.vc"
        assert data["script_url"] == f"https://8x8.vc/{APP}/external_api.js"
        header = jwt.get_unverified_header(data["jwt"])
        assert header["kid"] == f"{APP}/abc123" and header["alg"] == "RS256"
        claims = jwt.decode(data["jwt"], PUBLIC_PEM, algorithms=["RS256"], audience="jitsi")
        assert claims["iss"] == "chat" and claims["sub"] == APP and claims["room"] == room
        assert claims["exp"] - claims["iat"] == 120 * 60
        assert claims["context"]["user"]["moderator"] == ("true" if moderator else "false")
        assert "email" not in claims["context"]["user"]
        assert claims["context"]["features"]["recording"] is False
        assert claims["context"]["features"]["livestreaming"] is False

    joins = AuditLog.objects.filter(
        action="teleexpertise_request.session_join", resource_id=accepted["id"]
    )
    assert joins.count() == 2
    assert AuditLog.objects.filter(action="teleexpertise_request.session_schedule").exists()


@override_settings(**JAAS)
def test_only_assigned_specialist_schedules(
    client_for, sage_femme, gynecologue_2, sage_femme_b, accepted
):
    body = {"scheduled_at": _soon()}
    path = f"{URL}{accepted['id']}/session/"
    assert client_for(sage_femme).post(path, body, format="json").status_code == 403
    assert client_for(gynecologue_2).post(path, body, format="json").status_code == 404
    assert client_for(sage_femme_b).post(path, body, format="json").status_code == 404


@override_settings(**JAAS)
def test_join_is_restricted_to_participants(
    client_for, gynecologue, gynecologue_2, sage_femme_b, admin_a, patient_user, accepted
):
    client_for(gynecologue).post(
        f"{URL}{accepted['id']}/session/", {"scheduled_at": _soon()}, format="json"
    )
    path = f"{URL}{accepted['id']}/session/join/"
    assert client_for(gynecologue_2).post(path).status_code == 404
    assert client_for(sage_femme_b).post(path).status_code == 404
    assert client_for(admin_a).post(path).status_code in (403, 404)
    assert client_for(patient_user).post(path).status_code in (403, 404)


@override_settings(**JAAS)
def test_join_window_schedule_rules_and_cancellation(client_for, sage_femme, gynecologue, accepted):
    g, c = client_for(gynecologue), client_for(sage_femme)
    path = f"{URL}{accepted['id']}/session/"
    assert c.post(f"{path}join/").json()["code"] == "session_not_scheduled"
    past = (timezone.now() - timedelta(hours=1)).isoformat()
    assert g.post(path, {"scheduled_at": past}, format="json").status_code == 400
    far = (timezone.now() + timedelta(days=31)).isoformat()
    assert g.post(path, {"scheduled_at": far}, format="json").status_code == 400

    later = g.post(path, {"scheduled_at": _soon(120)}, format="json").json()
    r = c.post(f"{path}join/")
    assert r.status_code == 409 and r.json()["code"] == "session_not_open"

    first_url = later["session_url"]
    again = g.post(path, {"scheduled_at": _soon(5)}, format="json").json()
    assert again["session_url"] == first_url  # replanification : même salle
    assert c.post(f"{path}join/").status_code == 200

    r = g.delete(path)
    assert r.status_code == 200
    assert r.json()["session_url"] == "" and r.json()["session_scheduled_at"] is None
    assert c.post(f"{path}join/").json()["code"] == "session_not_scheduled"
    renewed = g.post(path, {"scheduled_at": _soon()}, format="json").json()
    assert renewed["session_url"] != first_url  # après annulation : nouvelle salle


@override_settings(**JAAS)
def test_no_session_outside_active_care(client_for, sage_femme, gynecologue, patient, accepted):
    g = client_for(gynecologue)
    g.post(f"{URL}{accepted['id']}/session/", {"scheduled_at": _soon()}, format="json")
    g.post(
        f"{URL}{accepted['id']}/opinions/",
        {"opinion": "Suivi.", "recommendation": "monitoring"},
        format="json",
    )
    client_for(sage_femme).post(
        f"{URL}{accepted['id']}/close/", {"final_decision": "Suivi local."}, format="json"
    )
    r = client_for(sage_femme).post(f"{URL}{accepted['id']}/session/join/")
    assert r.status_code == 409 and r.json()["code"] == "invalid_state"
    # Une demande seulement soumise (non prise en charge) ne peut pas avoir de séance.
    pending = submit(client_for(sage_femme), draft(client_for(sage_femme), patient))
    r = g.post(f"{URL}{pending['id']}/session/", {"scheduled_at": _soon()}, format="json")
    assert r.status_code == 403
