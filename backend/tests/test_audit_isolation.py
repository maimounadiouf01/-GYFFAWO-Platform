"""Cloisonnement du journal d'audit par structure (vérifié côté serveur)."""

import pytest

from apps.accounts.roles import Role
from apps.audit import services as audit
from apps.audit.models import AuditLog
from apps.patients.models import Patient

from .conftest import make_user

URL = "/api/v1/audit/logs/"


@pytest.fixture
def admin_b(structure_b):
    return make_user("admin.b@test.local", Role.ADMIN, structure_b)


@pytest.fixture
def patient_b(structure_b, sage_femme_b):
    return Patient.objects.create(
        structure=structure_b, first_name="Binta", last_name="Fall", created_by=sage_femme_b
    )


@pytest.fixture
def events(patient, patient_b, sage_femme, sage_femme_b, gynecologue):
    audit.record(
        action="patient.read",
        outcome="success",
        actor=sage_femme,
        resource_type="patient",
        resource_id=patient.pk,
    )
    audit.record(
        action="patient.read",
        outcome="success",
        actor=sage_femme_b,
        resource_type="patient",
        resource_id=patient_b.pk,
    )
    # Spécialiste sans structure consultant un dossier de A (téléexpertise).
    audit.record(
        action="consultation.read",
        outcome="success",
        actor=gynecologue,
        resource_type="consultation",
        resource_id="x",
        metadata={"patient_id": str(patient.pk)},
    )


def _actions(response):
    return {
        (e["action"], e["structure_id"])
        for e in response.json()["results"]
        if not e["action"].startswith("audit.")
    }


def test_structure_is_resolved_from_patient_then_actor(
    events, structure_a, structure_b, gynecologue
):
    assert (
        AuditLog.objects.filter(actor__role=Role.GYNECOLOGUE).get().structure_id == structure_a.pk
    )
    assert set(
        AuditLog.objects.filter(action="patient.read").values_list("structure_id", flat=True)
    ) == {structure_a.pk, structure_b.pk}
    audit.record(action="auth.login", outcome="success", actor=gynecologue)
    assert AuditLog.objects.get(action="auth.login").structure_id is None


def test_admin_sees_only_own_structure(
    events, client_for, admin_a, admin_b, structure_a, structure_b
):
    seen_a = _actions(client_for(admin_a).get(URL))
    assert seen_a == {
        ("patient.read", str(structure_a.pk)),
        ("consultation.read", str(structure_a.pk)),
    }
    seen_b = _actions(client_for(admin_b).get(URL))
    assert seen_b == {("patient.read", str(structure_b.pk))}


def test_admin_cannot_force_other_structure(events, client_for, admin_a, structure_b):
    response = client_for(admin_a).get(URL, {"structure": str(structure_b.pk)})
    assert all(e["structure_id"] != str(structure_b.pk) for e in response.json()["results"])


def test_admin_cannot_open_other_structure_entry(events, client_for, admin_a, structure_b):
    other = AuditLog.objects.filter(structure_id=structure_b.pk).first()
    assert client_for(admin_a).get(f"{URL}{other.pk}/").status_code == 404


def test_super_admin_global_view_and_structure_filter(events, client_for, super_admin, structure_b):
    c = client_for(super_admin)
    assert len(_actions(c.get(URL))) == 3
    filtered = c.get(URL, {"structure": str(structure_b.pk)}).json()["results"]
    assert filtered and all(e["structure_id"] == str(structure_b.pk) for e in filtered)
    entry = AuditLog.objects.filter(structure_id=structure_b.pk).first()
    detail = c.get(f"{URL}{entry.pk}/")
    assert detail.status_code == 200
    assert detail.json()["structure_name"] == structure_b.name
    assert AuditLog.objects.filter(action="audit.read").exists()


def test_search_and_role_filters(events, client_for, super_admin):
    c = client_for(super_admin)
    found = c.get(URL, {"search": "consultation"}).json()["results"]
    assert [e["action"] for e in found if not e["action"].startswith("audit.")] == [
        "consultation.read"
    ]
    by_role = c.get(URL, {"actor_role": Role.SAGE_FEMME}).json()["results"]
    assert by_role and all(e["actor_role"] == Role.SAGE_FEMME for e in by_role)


def test_clinicians_have_no_access(client_for, sage_femme):
    assert client_for(sage_femme).get(URL).status_code == 403


def test_patient_api_read_is_attached_to_patient_structure(
    client_for, sage_femme, patient, structure_a
):
    assert client_for(sage_femme).get(f"/api/v1/patients/{patient.pk}/").status_code == 200
    assert AuditLog.objects.filter(action="patient.read").get().structure_id == structure_a.pk
