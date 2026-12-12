import pytest

from apps.audit.models import AuditLog
from tests.conftest import PASSWORD

pytestmark = pytest.mark.django_db


def test_login_success_returns_tokens_and_is_audited(anon_client, sage_femme):
    r = anon_client.post("/api/v1/auth/login/", {"email": sage_femme.email, "password": PASSWORD})
    assert r.status_code == 200
    assert {"access", "refresh"} <= set(r.json())
    log = AuditLog.objects.get(action="auth.login")
    assert log.outcome == "success" and log.actor == sage_femme


def test_login_failure_is_audited_without_password(anon_client, sage_femme):
    r = anon_client.post("/api/v1/auth/login/", {"email": sage_femme.email, "password": "faux"})
    assert r.status_code == 401
    log = AuditLog.objects.get(action="auth.login")
    assert log.outcome == "failure" and log.actor is None
    assert "faux" not in str(log.metadata)


def test_inactive_user_cannot_login(anon_client, sage_femme):
    sage_femme.is_active = False
    sage_femme.save()
    r = anon_client.post("/api/v1/auth/login/", {"email": sage_femme.email, "password": PASSWORD})
    assert r.status_code == 401


def test_me_requires_authentication(anon_client):
    assert anon_client.get("/api/v1/auth/me/").status_code == 401


def test_me_with_real_jwt(anon_client, sage_femme):
    tokens = anon_client.post(
        "/api/v1/auth/login/", {"email": sage_femme.email, "password": PASSWORD}
    ).json()
    anon_client.credentials(HTTP_AUTHORIZATION=f"Bearer {tokens['access']}")
    r = anon_client.get("/api/v1/auth/me/")
    assert r.status_code == 200
    assert r.json()["role"] == "sage_femme"


def test_refresh_rotation_and_logout_blacklist(anon_client, sage_femme):
    tokens = anon_client.post(
        "/api/v1/auth/login/", {"email": sage_femme.email, "password": PASSWORD}
    ).json()
    anon_client.credentials(HTTP_AUTHORIZATION=f"Bearer {tokens['access']}")
    assert (
        anon_client.post("/api/v1/auth/logout/", {"refresh": tokens["refresh"]}).status_code == 204
    )
    anon_client.credentials()
    r = anon_client.post("/api/v1/auth/refresh/", {"refresh": tokens["refresh"]})
    assert r.status_code == 401  # jeton révoqué
