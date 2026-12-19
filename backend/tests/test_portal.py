from datetime import timedelta

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.utils import timezone

from apps.audit.models import AuditLog

pytestmark = pytest.mark.django_db
P = "/api/v1/portal/"


def issue_code(client_for, clinician, patient):
    r = client_for(clinician).post(f"/api/v1/patients/{patient.id}/link-code/")
    assert r.status_code == 201
    return r.json()["code"]


def test_unlinked_patient_gets_explicit_error(client_for, patient_user):
    r = client_for(patient_user).get(f"{P}record/")
    assert r.status_code == 409 and r.json()["code"] == "record_not_linked"


def test_link_account_with_code(client_for, sage_femme, patient, patient_user):
    code = issue_code(client_for, sage_femme, patient)
    pc = client_for(patient_user)
    assert pc.post(f"{P}link/", {"code": "AAAA-BBBB"}).status_code == 400
    r = pc.post(f"{P}link/", {"code": code.lower()})  # insensible à la casse et au tiret
    assert r.status_code == 200 and r.json()["record_number"] == "A-001"
    assert client_for(patient_user).get("/api/v1/auth/me/").json()["patient_id"] == str(patient.id)
    # Code à usage unique ; dossier déjà relié.
    assert pc.post(f"{P}link/", {"code": code}).status_code == 409
    assert (
        client_for(sage_femme).post(f"/api/v1/patients/{patient.id}/link-code/").status_code == 409
    )
    assert AuditLog.objects.filter(action="patient.link", outcome="success").exists()


def test_new_code_invalidates_previous(client_for, sage_femme, patient, patient_user):
    first = issue_code(client_for, sage_femme, patient)
    issue_code(client_for, sage_femme, patient)
    assert client_for(patient_user).post(f"{P}link/", {"code": first}).status_code == 400


def test_patient_sees_only_what_is_shared(client_for, sage_femme, linked_patient, patient_user):
    sf = client_for(sage_femme)
    base = {"patient": str(linked_patient.id), "kind": "prenatal",
            "occurred_at": "2026-12-01T10:00:00Z", "examination": "SECRET-CLINIQUE"}  # fmt: skip
    hidden = sf.post("/api/v1/care/consultations/", base, format="json").json()
    shared = sf.post(
        "/api/v1/care/consultations/",
        {**base, "shared_with_patient": True, "patient_summary": "Grossesse normale"},
        format="json",
    ).json()
    for c in (hidden, shared):
        sf.post(f"/api/v1/care/consultations/{c['id']}/validate/", {"version": 1}, format="json")
    sf.post(
        "/api/v1/care/instructions/",
        {"patient": str(linked_patient.id), "title": "Repos", "content": "Bien dormir"},
        format="json",
    )
    record = client_for(patient_user).get(f"{P}record/").json()
    assert [c["id"] for c in record["consultations"]] == [shared["id"]]
    assert record["consultations"][0]["patient_summary"] == "Grossesse normale"
    assert "SECRET-CLINIQUE" not in str(record)
    assert record["instructions"][0]["title"] == "Repos"
    timeline = client_for(patient_user).get(f"{P}timeline/").json()["results"]
    assert {e["type"] for e in timeline} == {"consultation", "instruction"}


def test_patient_sees_only_shared_prescriptions(
    client_for, sage_femme, linked_patient, patient_user
):
    sf = client_for(sage_femme)
    url = "/api/v1/care/prescriptions/"
    base = {"patient": str(linked_patient.id), "dosage": "1/j"}
    hidden = sf.post(url, {**base, "medication": "Produit-non-partage"}, format="json")
    shared = sf.post(url, {**base, "medication": "Fer", "shared_with_patient": True}, format="json")
    voided = sf.post(
        url, {**base, "medication": "Erreur", "shared_with_patient": True}, format="json"
    )
    assert hidden.status_code == shared.status_code == voided.status_code == 201
    assert hidden.json()["shared_with_patient"] is False  # non partagée par défaut
    r = sf.post(f"{url}{voided.json()['id']}/void/", {"reason": "Mauvais produit"}, format="json")
    assert r.status_code == 200

    pc = client_for(patient_user)
    listed = pc.get(f"{P}prescriptions/").json()
    assert [p["medication"] for p in listed] == ["Fer"]
    assert "recorded_by_id" not in listed[0]
    record = pc.get(f"{P}record/").json()
    assert [p["medication"] for p in record["prescriptions"]] == ["Fer"]
    assert "Produit-non-partage" not in str(record) and "Erreur" not in str(record)
    timeline = pc.get(f"{P}timeline/").json()["results"]
    assert [e["title"] for e in timeline if e["type"] == "prescription"] == ["Fer"]

    # Partage décidé après coup par le soignant.
    h = hidden.json()
    r = sf.patch(f"{url}{h['id']}/", {"version": h["version"], "shared_with_patient": True},
                 format="json")  # fmt: skip
    assert r.status_code == 200
    assert len(pc.get(f"{P}prescriptions/").json()) == 2


@pytest.mark.parametrize(
    "url",
    [
        "/api/v1/patients/",
        "/api/v1/care/consultations/",
        "/api/v1/alerts/",
        "/api/v1/documents/",
        "/api/v1/teleexpertise/requests/",
        "/api/v1/users/",
        "/api/v1/audit/logs/",
    ],
)
def test_patient_cannot_use_professional_endpoints(client_for, linked_patient, patient_user, url):
    assert client_for(patient_user).get(url).status_code == 403


def test_patient_cannot_access_other_patient_record_by_id(client_for, linked_patient, patient_user):
    r = client_for(patient_user).get(f"/api/v1/patients/{linked_patient.id}/record/")
    assert r.status_code == 403


def test_patient_updates_contact_but_not_identity(client_for, linked_patient, patient_user):
    pc = client_for(patient_user)
    version = pc.get(f"{P}profile/").json()["version"]
    r = pc.patch(
        f"{P}profile/",
        {"phone": "771112233", "last_name": "Autre", "record_number": "X", "version": version},
        format="json",
    )
    assert r.status_code == 200
    linked_patient.refresh_from_db()
    assert linked_patient.phone == "771112233"
    assert linked_patient.last_name == "Diop" and linked_patient.record_number == "A-001"


def test_self_report_is_distinct_from_clinical_data(
    client_for, linked_patient, patient_user, sage_femme
):
    r = client_for(patient_user).post(
        f"{P}self-reports/", {"category": "measurement", "content": "Poids 70 kg"}
    )
    assert r.status_code == 201
    assert sage_femme.notifications.filter(kind="declaration").exists()
    vitals = client_for(sage_femme).get("/api/v1/care/vital-signs/").json()
    assert vitals["count"] == 0  # jamais transformé en donnée clinique automatiquement


def test_documents_shared_and_uploaded(client_for, sage_femme, linked_patient, patient_user):
    sf = client_for(sage_femme)
    for shared in (True, False):
        r = sf.post(
            "/api/v1/documents/",
            {"patient": str(linked_patient.id), "category": "report", "title": f"CR {shared}",
             "shared_with_patient": shared,
             "file": SimpleUploadedFile("cr.pdf", b"%PDF-1.4 test", "application/pdf")},
            format="multipart",
        )  # fmt: skip
        assert r.status_code == 201, r.json()
    pc = client_for(patient_user)
    r = pc.post(
        f"{P}documents/",
        {"category": "exam_result", "title": "Photo résultat",
         "file": SimpleUploadedFile("p.png", b"\x89PNG\r\n\x1a\n" + b"0" * 20, "image/png")},
        format="multipart",
    )  # fmt: skip
    assert r.status_code == 201 and r.json()["origin"] == "patient"
    docs = pc.get(f"{P}documents/").json()
    assert {d["title"] for d in docs} == {"CR True", "Photo résultat"}
    shared_id = next(d["id"] for d in docs if d["title"] == "CR True")
    r = pc.get(f"{P}documents/{shared_id}/download/")
    assert r.status_code == 200 and b"".join(r.streaming_content).startswith(b"%PDF")
    hidden = sf.get("/api/v1/documents/", {"patient": str(linked_patient.id)}).json()["results"]
    hidden_id = next(d["id"] for d in hidden if d["title"] == "CR False")
    assert pc.get(f"{P}documents/{hidden_id}/download/").status_code == 404


class TestAppointments:
    URL = "/api/v1/appointments/"

    def test_patient_request_confirm_and_notify(
        self, client_for, patient_user, linked_patient, sage_femme, structure_a
    ):
        start = (timezone.now() + timedelta(days=3)).isoformat()
        pc = client_for(patient_user)
        r = pc.post(self.URL, {"structure": str(structure_a.id), "requested_start": start})
        assert r.status_code == 201 and r.json()["status"] == "requested"
        assert r.json()["patient"] == str(linked_patient.id)
        assert sage_femme.notifications.filter(kind="appointment").exists()
        sf = client_for(sage_femme)
        assert sf.get(self.URL).json()["count"] == 1
        r = sf.post(f"{self.URL}{r.json()['id']}/confirm/", {"response_note": "OK"})
        assert r.json()["status"] == "confirmed"
        assert patient_user.notifications.filter(title="Votre rendez-vous est confirmé").exists()
        assert pc.get(self.URL).json()["results"][0]["status"] == "confirmed"

    def test_unlinked_patient_can_request(self, client_for, patient_user, structure_a):
        start = (timezone.now() + timedelta(days=1)).isoformat()
        r = client_for(patient_user).post(
            self.URL, {"structure": str(structure_a.id), "requested_start": start}
        )
        assert r.status_code == 201 and r.json()["patient"] is None

    def test_past_slot_rejected(self, client_for, patient_user, structure_a):
        start = (timezone.now() - timedelta(days=1)).isoformat()
        r = client_for(patient_user).post(
            self.URL, {"structure": str(structure_a.id), "requested_start": start}
        )
        assert r.status_code == 400

    def test_isolation_between_patients_and_structures(
        self, client_for, patient_user, structure_a, sage_femme_b, admin_a
    ):
        from tests.conftest import make_user

        start = (timezone.now() + timedelta(days=1)).isoformat()
        client_for(patient_user).post(
            self.URL, {"structure": str(structure_a.id), "requested_start": start}
        )
        other = make_user("autre@example.org", "patiente")
        assert client_for(other).get(self.URL).json()["count"] == 0
        assert client_for(sage_femme_b).get(self.URL).json()["count"] == 0
        assert client_for(admin_a).get(self.URL).status_code == 403

    def test_patient_cannot_confirm_but_can_cancel(self, client_for, patient_user, structure_a):
        start = (timezone.now() + timedelta(days=1)).isoformat()
        pc = client_for(patient_user)
        appt = pc.post(
            self.URL, {"structure": str(structure_a.id), "requested_start": start}
        ).json()
        assert pc.post(f"{self.URL}{appt['id']}/confirm/").status_code == 403
        assert pc.post(f"{self.URL}{appt['id']}/cancel/").json()["status"] == "cancelled"
