import uuid

import pytest

from apps.audit.models import AuditLog
from apps.core.models import RecordRevision

pytestmark = pytest.mark.django_db
URL = "/api/v1/patients/"
PAYLOAD = {"record_number": "A-001", "first_name": "Awa", "last_name": "Diop"}


def test_sage_femme_creates_patient_in_own_structure(client_for, sage_femme, structure_a):
    r = client_for(sage_femme).post(URL, PAYLOAD)
    assert r.status_code == 201
    assert r.json()["structure_id"] == str(structure_a.id)
    assert r.json()["version"] == 1
    assert AuditLog.objects.filter(action="patient.create", outcome="success").count() == 1


def test_client_generated_uuid_supports_offline_creation(client_for, sage_femme):
    pid = str(uuid.uuid4())
    r = client_for(sage_femme).post(URL, {**PAYLOAD, "id": pid})
    assert r.status_code == 201 and r.json()["id"] == pid


def test_replaying_same_creation_is_idempotent(client_for, sage_femme):
    pid = str(uuid.uuid4())
    c = client_for(sage_femme)
    assert c.post(URL, {**PAYLOAD, "id": pid}).status_code == 201
    r = c.post(URL, {**PAYLOAD, "id": pid})
    assert r.status_code == 200 and r["X-Idempotent-Replay"] == "true"
    assert c.get(URL).json()["count"] == 1


def test_uuid_taken_by_other_user_is_a_conflict(client_for, sage_femme, sage_femme_b):
    pid = str(uuid.uuid4())
    client_for(sage_femme).post(URL, {**PAYLOAD, "id": pid})
    r = client_for(sage_femme_b).post(URL, {**PAYLOAD, "id": pid})
    assert r.status_code == 409 and r.json()["code"] == "id_conflict"


def test_cannot_set_structure_from_client(client_for, sage_femme, structure_a, structure_b):
    r = client_for(sage_femme).post(URL, {**PAYLOAD, "structure_id": str(structure_b.id)})
    assert r.json()["structure_id"] == str(structure_a.id)


def test_other_structure_cannot_see_patient(client_for, sage_femme, sage_femme_b):
    pid = client_for(sage_femme).post(URL, PAYLOAD).json()["id"]
    other = client_for(sage_femme_b)
    assert other.get(f"{URL}{pid}/").status_code == 404
    assert other.get(URL).json()["count"] == 0


def test_same_structure_can_read_and_read_is_audited(client_for, sage_femme, infirmier):
    pid = client_for(sage_femme).post(URL, PAYLOAD).json()["id"]
    assert client_for(infirmier).get(f"{URL}{pid}/").status_code == 200
    log = AuditLog.objects.get(action="patient.read", resource_id=pid)
    assert log.metadata["basis"] == "structure"


def test_search(client_for, sage_femme, patient):
    c = client_for(sage_femme)
    assert c.get(URL, {"search": "dio"}).json()["count"] == 1
    assert c.get(URL, {"search": "zzz"}).json()["count"] == 0


@pytest.mark.parametrize("fixture", ["admin_a", "patient_user"])
def test_roles_without_medical_access_are_denied_and_audited(request, client_for, fixture):
    user = request.getfixturevalue(fixture)
    r = client_for(user).get(URL)
    assert r.status_code == 403 and r.json()["code"] == "permission_denied"
    assert AuditLog.objects.filter(action="patient.access", outcome="denied", actor=user).exists()


@pytest.mark.parametrize("fixture", ["super_admin", "gynecologue"])
def test_super_admin_and_specialist_see_nothing_by_default(request, client_for, fixture, patient):
    user = request.getfixturevalue(fixture)
    r = client_for(user).get(URL)
    assert r.status_code == 200 and r.json()["count"] == 0
    assert client_for(user).get(f"{URL}{patient.id}/").status_code == 404


@pytest.mark.parametrize("fixture", ["super_admin", "gynecologue"])
def test_only_field_clinicians_create_patients(request, client_for, fixture):
    assert client_for(request.getfixturevalue(fixture)).post(URL, PAYLOAD).status_code == 403


def test_anonymous_denied(anon_client):
    assert anon_client.get(URL).status_code == 401


def test_record_numbers_are_generated_per_structure(client_for, sage_femme, sage_femme_b):
    """N° attribués par le serveur, séquentiels par structure, jamais pris du client."""
    a = client_for(sage_femme)
    first = a.post(URL, PAYLOAD).json()
    second = a.post(URL, PAYLOAD).json()
    code_a = sage_femme.structure.code
    assert first["record_number"] == f"{code_a}-PAT-000001"
    assert second["record_number"] == f"{code_a}-PAT-000002"
    other = client_for(sage_femme_b).post(URL, PAYLOAD).json()
    assert other["record_number"] == f"{sage_femme_b.structure.code}-PAT-000001"


def test_record_number_is_permanent(client_for, sage_femme):
    c = client_for(sage_femme)
    created = c.post(URL, PAYLOAD).json()
    r = c.patch(f"{URL}{created['id']}/", {"record_number": "AUTRE", "phone": "77", "version": 1})
    assert r.status_code == 200 and r.json()["record_number"] == created["record_number"]


def test_update_requires_version_and_detects_conflicts(client_for, sage_femme, patient):
    c = client_for(sage_femme)
    url = f"{URL}{patient.id}/"
    assert c.patch(url, {"phone": "77"}).status_code == 400  # version manquante
    r = c.patch(url, {"phone": "77", "version": 1})
    assert r.status_code == 200 and r.json()["version"] == 2
    stale = c.patch(url, {"phone": "78", "version": 1})
    assert stale.status_code == 409
    body = stale.json()
    assert body["code"] == "conflict" and body["current"]["phone"] == "77"
    revision = RecordRevision.objects.get(entity="patient", object_id=patient.id)
    assert revision.version == 1 and revision.snapshot["phone"] == ""


def test_other_structure_cannot_update(client_for, sage_femme_b, patient):
    r = client_for(sage_femme_b).patch(f"{URL}{patient.id}/", {"phone": "1", "version": 1})
    assert r.status_code == 404


def test_delete_is_not_allowed(client_for, sage_femme, patient):
    assert client_for(sage_femme).delete(f"{URL}{patient.id}/").status_code == 405


def test_consents_history(client_for, sage_femme, patient):
    c = client_for(sage_femme)
    url = f"{URL}{patient.id}/consents/"
    r = c.post(url, {"kind": "teleexpertise", "granted": True, "method": "oral"})
    assert r.status_code == 201
    assert (
        c.post(url, {"kind": "teleexpertise", "granted": True, "method": "online"}).status_code
        == 400
    )
    assert len(c.get(url).json()) == 1


def test_list_ordering_and_filters(client_for, sage_femme, patient, linked_patient):
    from apps.patients.models import Patient

    c = client_for(sage_femme)
    other = Patient.objects.create(
        structure=patient.structure, first_name="Zoé", last_name="Ba", created_by=sage_femme
    )
    names = [p["last_name"] for p in c.get(URL, {"ordering": "last_name"}).json()["results"]]
    assert names == sorted(names)
    newest = c.get(URL, {"ordering": "-created_at"}).json()["results"][0]
    assert newest["id"] == str(other.pk)
    with_account = c.get(URL, {"account": "true"}).json()["results"]
    assert [p["id"] for p in with_account] == [str(patient.pk)]
    assert c.get(URL, {"origin": "shared"}).json()["count"] == 0
    assert c.get(URL, {"origin": "own"}).json()["count"] == 2


def test_other_structure_cannot_open_record_by_id(client_for, sage_femme_b, patient):
    c = client_for(sage_femme_b)
    assert c.get(f"{URL}{patient.pk}/").status_code == 404
    assert c.get(f"/api/v1/patients/{patient.pk}/record/").status_code in (403, 404)
    assert c.patch(f"{URL}{patient.pk}/", {"phone": "1", "version": 1}).status_code in (403, 404)
