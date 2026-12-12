import uuid

import pytest

from apps.audit.models import AuditLog

pytestmark = pytest.mark.django_db
URL = "/api/v1/patients/"
PAYLOAD = {"record_number": "A-001", "first_name": "Awa", "last_name": "Diop"}


def test_sage_femme_creates_patient_in_own_structure(client_for, sage_femme, structure_a):
    r = client_for(sage_femme).post(URL, PAYLOAD)
    assert r.status_code == 201
    assert r.json()["structure_id"] == str(structure_a.id)
    assert AuditLog.objects.filter(action="patient.create", outcome="success").count() == 1


def test_client_generated_uuid_supports_offline_creation(client_for, sage_femme):
    pid = str(uuid.uuid4())
    r = client_for(sage_femme).post(URL, {**PAYLOAD, "id": pid})
    assert r.status_code == 201 and r.json()["id"] == pid


def test_cannot_set_structure_from_client(client_for, sage_femme, structure_a, structure_b):
    r = client_for(sage_femme).post(URL, {**PAYLOAD, "structure_id": str(structure_b.id)})
    assert r.json()["structure_id"] == str(structure_a.id)


def test_other_structure_cannot_see_patient(client_for, sage_femme, sage_femme_b):
    pid = client_for(sage_femme).post(URL, PAYLOAD).json()["id"]
    other = client_for(sage_femme_b)
    assert other.get(f"{URL}{pid}/").status_code == 404
    assert other.get(URL).json()["count"] == 0


def test_same_structure_can_read_and_read_is_audited(client_for, sage_femme):
    pid = client_for(sage_femme).post(URL, PAYLOAD).json()["id"]
    assert client_for(sage_femme).get(f"{URL}{pid}/").status_code == 200
    assert AuditLog.objects.filter(action="patient.read", resource_id=pid).exists()


@pytest.mark.parametrize("fixture", ["super_admin", "gynecologue"])
def test_non_field_roles_denied_and_denial_audited(request, client_for, fixture):
    user = request.getfixturevalue(fixture)
    r = client_for(user).get(URL)
    assert r.status_code == 403
    assert AuditLog.objects.filter(action="patient.access", outcome="denied", actor=user).exists()


def test_anonymous_denied(anon_client):
    assert anon_client.get(URL).status_code == 401


def test_duplicate_record_number_rejected_per_structure(client_for, sage_femme):
    c = client_for(sage_femme)
    assert c.post(URL, PAYLOAD).status_code == 201
    assert c.post(URL, PAYLOAD).status_code == 400
