import pytest
from django.conf import settings
from django.test import override_settings

from apps.accounts.models import User
from apps.audit.models import AuditLog
from tests.conftest import PASSWORD

pytestmark = pytest.mark.django_db
LOGIN = "/api/v1/auth/login/"
COOKIE = settings.JWT_REFRESH_COOKIE_NAME


def login(client, user, password=PASSWORD):
    return client.post(LOGIN, {"email": user.email, "password": password})


def test_login_returns_access_and_sets_httponly_refresh_cookie(anon_client, sage_femme):
    r = login(anon_client, sage_femme)
    assert r.status_code == 200
    body = r.json()
    assert {"access", "access_expires_at", "user"} <= set(body)
    assert "refresh" not in body  # jamais exposé au JavaScript
    assert body["user"]["role"] == "sage_femme"
    cookie = r.cookies[COOKIE]
    assert cookie["httponly"] and cookie["path"] == "/api/v1/auth/"
    log = AuditLog.objects.get(action="auth.login")
    assert log.outcome == "success" and log.actor == sage_femme


def test_login_failure_is_audited_without_password_and_generic(anon_client, sage_femme):
    r = login(anon_client, sage_femme, "faux")
    assert r.status_code == 401
    assert r.json()["code"] == "authentication_failed"
    log = AuditLog.objects.get(action="auth.login")
    assert log.outcome == "failure" and log.actor is None
    assert "faux" not in str(log.metadata)


def test_account_locked_after_repeated_failures(anon_client, sage_femme):
    for _ in range(settings.LOGIN_MAX_FAILURES):
        assert login(anon_client, sage_femme, "faux").status_code == 401
    # Même le bon mot de passe est refusé pendant le verrouillage, avec le même message.
    r = login(anon_client, sage_femme)
    assert r.status_code == 401
    assert AuditLog.objects.filter(action="auth.lockout").exists()
    assert AuditLog.objects.filter(action="auth.login", outcome="denied").exists()


def test_inactive_user_cannot_login(anon_client, sage_femme):
    sage_femme.is_active = False
    sage_femme.save()
    assert login(anon_client, sage_femme).status_code == 401


def test_me_requires_authentication(anon_client):
    r = anon_client.get("/api/v1/auth/me/")
    assert r.status_code == 401
    assert r.json()["code"] == "not_authenticated"


def test_me_with_real_jwt_and_profile_update(anon_client, sage_femme):
    access = login(anon_client, sage_femme).json()["access"]
    anon_client.credentials(HTTP_AUTHORIZATION=f"Bearer {access}")
    r = anon_client.get("/api/v1/auth/me/")
    assert r.status_code == 200 and r.json()["structure_name"] == "Poste de santé A"
    r = anon_client.patch("/api/v1/auth/me/", {"phone": "770000000", "role": "super_admin"})
    assert r.status_code == 200
    sage_femme.refresh_from_db()
    assert sage_femme.phone == "770000000" and sage_femme.role == "sage_femme"


def test_refresh_uses_cookie_and_rotates(anon_client, sage_femme):
    login(anon_client, sage_femme)
    old = anon_client.cookies[COOKIE].value
    r = anon_client.post("/api/v1/auth/refresh/")
    assert r.status_code == 200 and "access" in r.json()
    assert anon_client.cookies[COOKIE].value != old
    # L'ancien refresh est révoqué après rotation.
    anon_client.cookies[COOKIE] = old
    assert anon_client.post("/api/v1/auth/refresh/").status_code == 401


def test_refresh_without_cookie_is_rejected(anon_client):
    r = anon_client.post("/api/v1/auth/refresh/")
    assert r.status_code == 401


@override_settings(JWT_REFRESH_IN_BODY=False)
def test_refresh_in_body_is_ignored_when_disabled(anon_client, sage_femme):
    login(anon_client, sage_femme)
    token = anon_client.cookies[COOKIE].value
    del anon_client.cookies[COOKIE]
    assert anon_client.post("/api/v1/auth/refresh/", {"refresh": token}).status_code == 401


def test_logout_blacklists_refresh_and_clears_cookie(anon_client, sage_femme):
    access = login(anon_client, sage_femme).json()["access"]
    token = anon_client.cookies[COOKIE].value
    anon_client.credentials(HTTP_AUTHORIZATION=f"Bearer {access}")
    r = anon_client.post("/api/v1/auth/logout/")
    assert r.status_code == 204
    assert r.cookies[COOKIE].value == ""
    anon_client.credentials()
    anon_client.cookies[COOKIE] = token
    assert anon_client.post("/api/v1/auth/refresh/").status_code == 401


def test_password_change_revokes_tokens(anon_client, sage_femme):
    access = login(anon_client, sage_femme).json()["access"]
    token = anon_client.cookies[COOKIE].value
    anon_client.credentials(HTTP_AUTHORIZATION=f"Bearer {access}")
    r = anon_client.post(
        "/api/v1/auth/password/change/",
        {"current_password": PASSWORD, "new_password": "Un-nouveau-secret-2026"},
    )
    assert r.status_code == 204
    # Le jeton d'accès émis avant le changement n'est plus accepté.
    assert anon_client.get("/api/v1/auth/me/").status_code == 401
    anon_client.credentials()
    anon_client.cookies[COOKIE] = token
    assert anon_client.post("/api/v1/auth/refresh/").status_code == 401


def test_password_change_requires_current_password(client_for, sage_femme):
    r = client_for(sage_femme).post(
        "/api/v1/auth/password/change/",
        {"current_password": "faux", "new_password": "Un-nouveau-secret-2026"},
    )
    assert r.status_code == 400 and "current_password" in r.json()["errors"]


def test_patient_self_registration(anon_client):
    r = anon_client.post(
        "/api/v1/auth/register/",
        {
            "email": "Fatou@Example.org",
            "password": "Un-secret-solide-2026",
            "first_name": "Fatou",
            "last_name": "Sow",
        },
    )
    assert r.status_code == 201
    user = User.objects.get(email="fatou@example.org")
    assert user.role == "patiente" and user.structure is None
    assert r.json()["patient_id"] is None


def test_registration_rejects_weak_password_and_duplicates(anon_client, sage_femme):
    data = {"email": "x@example.org", "password": "123", "first_name": "a", "last_name": "b"}
    assert anon_client.post("/api/v1/auth/register/", data).status_code == 400
    data = {**data, "email": sage_femme.email, "password": "Un-secret-solide-2026"}
    r = anon_client.post("/api/v1/auth/register/", data)
    assert r.status_code == 400 and r.json()["code"] == "validation_error"


@override_settings(PATIENT_SELF_REGISTRATION=False)
def test_registration_can_be_disabled(anon_client):
    data = {"email": "y@example.org", "password": "Un-secret-solide-2026", "first_name": "a",
            "last_name": "b"}  # fmt: skip
    assert anon_client.post("/api/v1/auth/register/", data).status_code == 403
