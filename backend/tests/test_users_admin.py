import pytest

from apps.accounts.models import User
from apps.audit.models import AuditLog

pytestmark = pytest.mark.django_db
URL = "/api/v1/users/"
STRONG = "Un-secret-solide-2026"


def new_user(**overrides):
    return {
        "email": "nouvelle@example.org",
        "first_name": "Nouvelle",
        "last_name": "Recrue",
        "role": "sage_femme",
        "password": STRONG,
        **overrides,
    }


def test_admin_creates_clinician_in_own_structure(client_for, admin_a, structure_a):
    r = client_for(admin_a).post(URL, new_user(structure_id=str(structure_a.id)))
    assert r.status_code == 201
    assert "password" not in r.json()
    assert AuditLog.objects.filter(action="account.create").exists()


def test_admin_cannot_create_in_other_structure(client_for, admin_a, structure_b):
    r = client_for(admin_a).post(URL, new_user(structure_id=str(structure_b.id)))
    assert r.status_code == 403


@pytest.mark.parametrize("role", ["admin", "super_admin", "patiente"])
def test_admin_cannot_grant_privileged_or_patient_roles(client_for, admin_a, structure_a, role):
    r = client_for(admin_a).post(URL, new_user(role=role, structure_id=str(structure_a.id)))
    assert r.status_code == 403


def test_admin_only_sees_own_structure_staff(
    client_for, admin_a, sage_femme, sage_femme_b, patient_user
):
    emails = {u["email"] for u in client_for(admin_a).get(URL).json()["results"]}
    assert sage_femme.email in emails
    assert sage_femme_b.email not in emails and patient_user.email not in emails


def test_super_admin_creates_admin_but_never_super_admin(client_for, super_admin, structure_a):
    c = client_for(super_admin)
    assert c.post(URL, new_user(role="admin", structure_id=str(structure_a.id))).status_code == 201
    r = c.post(URL, new_user(email="x@example.org", role="super_admin"))
    assert r.status_code == 403


def test_structure_is_required_for_field_roles(client_for, super_admin):
    r = client_for(super_admin).post(URL, new_user())
    assert r.status_code == 400 and "structure_id" in r.json()["errors"]


def test_weak_password_rejected(client_for, super_admin, structure_a):
    r = client_for(super_admin).post(
        URL, new_user(password="123", structure_id=str(structure_a.id))
    )
    assert r.status_code == 400 and "password" in r.json()["errors"]


def test_deactivation_revokes_access(client_for, anon_client, admin_a, sage_femme):
    from tests.conftest import PASSWORD

    anon_client.post("/api/v1/auth/login/", {"email": sage_femme.email, "password": PASSWORD})
    r = client_for(admin_a).post(f"{URL}{sage_femme.id}/deactivate/")
    assert r.status_code == 200 and r.json()["is_active"] is False
    assert anon_client.post("/api/v1/auth/refresh/").status_code == 401


def test_cannot_deactivate_self(client_for, super_admin):
    assert client_for(super_admin).post(f"{URL}{super_admin.id}/deactivate/").status_code == 403


def test_role_change_by_super_admin(client_for, super_admin, sage_femme):
    r = client_for(super_admin).patch(f"{URL}{sage_femme.id}/", {"role": "infirmier"})
    assert r.status_code == 200
    assert User.objects.get(pk=sage_femme.pk).role == "infirmier"


@pytest.mark.parametrize("fixture", ["sage_femme", "gynecologue", "patient_user"])
def test_non_admins_cannot_manage_accounts(request, client_for, fixture):
    assert client_for(request.getfixturevalue(fixture)).get(URL).status_code == 403


def test_structures_read_and_write_permissions(client_for, sage_femme, super_admin, structure_a):
    assert client_for(sage_femme).get("/api/v1/structures/").json()["count"] == 1
    data = {"name": "Nouveau poste", "kind": "poste_sante"}
    assert client_for(sage_femme).post("/api/v1/structures/", data).status_code == 403
    assert client_for(super_admin).post("/api/v1/structures/", data).status_code == 201
