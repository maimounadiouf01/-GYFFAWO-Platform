"""Déclarations des patientes : contexte, filtres, prise en compte tracée, cloisonnement."""

from apps.audit.models import AuditLog

R = "/api/v1/care/self-reports/"
PORTAL = "/api/v1/portal/self-reports/"


def _declare(client, category="symptom", content="Maux de tête"):
    r = client.post(PORTAL, {"category": category, "content": content})
    assert r.status_code == 201
    return r.json()


def test_staff_view_has_context_and_status(client_for, linked_patient, patient_user, sage_femme):
    _declare(client_for(patient_user))
    item = client_for(sage_femme).get(R).json()["results"][0]
    assert item["reference"].startswith("DEC-")
    assert item["status"] == "pending"
    assert item["patient_record_number"] == linked_patient.record_number
    assert item["submitted_by_role"] == "patiente"
    assert item["structure_name"] == linked_patient.structure.name


def test_filters(client_for, linked_patient, patient_user, sage_femme):
    pc = client_for(patient_user)
    _declare(pc, "symptom")
    q = _declare(pc, "question", "Quand revenir ?")
    c = client_for(sage_femme)
    assert c.get(R, {"category": "question"}).json()["count"] == 1
    assert c.get(R, {"search": linked_patient.record_number}).json()["count"] == 2
    ref = c.get(f"{R}{q['id']}/").json()["reference"]
    assert c.get(R, {"search": ref}).json()["results"][0]["id"] == q["id"]
    assert c.get(R, {"reviewed": "true"}).json()["count"] == 0


def test_review_is_logged_and_notifies_patient(
    client_for, linked_patient, patient_user, sage_femme
):
    d = _declare(client_for(patient_user))
    r = client_for(sage_femme).post(f"{R}{d['id']}/review/").json()
    assert r["status"] == "reviewed" and r["reviewed_by_name"] == "Test sage_femme"
    log = AuditLog.objects.get(action="self_report.review")
    assert log.metadata["to"] == "reviewed" and log.structure_id == linked_patient.structure_id
    assert patient_user.notifications.filter(kind="declaration").exists()
    assert AuditLog.objects.filter(action="self_report.read").exists() is False


def test_other_structure_cannot_see(client_for, linked_patient, patient_user, sage_femme_b):
    d = _declare(client_for(patient_user))
    c = client_for(sage_femme_b)
    assert c.get(R).json()["count"] == 0
    assert c.get(f"{R}{d['id']}/").status_code == 404
