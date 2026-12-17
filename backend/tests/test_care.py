import uuid

import pytest
from django.test import override_settings

from apps.audit.models import AuditLog
from apps.care.models import Consultation, Prescription
from apps.patients.models import Patient

pytestmark = pytest.mark.django_db
C = "/api/v1/care/consultations/"


def consultation_payload(patient, **extra):
    return {
        "patient": str(patient.id),
        "kind": "prenatal",
        "occurred_at": "2026-12-01T10:00:00Z",
        "reason": "Suivi",
        "examination": "Observation clinique confidentielle",
        **extra,
    }


def create_consultation(client, patient, **extra):
    r = client.post(C, consultation_payload(patient, **extra), format="json")
    assert r.status_code == 201, r.json()
    return r.json()


def test_full_consultation_lifecycle(client_for, sage_femme, patient):
    c = client_for(sage_femme)
    data = create_consultation(c, patient)
    assert data["status"] == "draft" and data["structure_id"] == str(sage_femme.structure_id)
    url = f"{C}{data['id']}/"
    r = c.patch(url, {"assessment": "Évaluation", "version": 1}, format="json")
    assert r.status_code == 200 and r.json()["version"] == 2
    r = c.post(f"{url}validate/", {"version": 2}, format="json")
    assert r.status_code == 200 and r.json()["status"] == "validated"
    # Verrouillée : les champs cliniques ne sont plus modifiables...
    r = c.patch(url, {"assessment": "Réécriture", "version": 3}, format="json")
    assert r.status_code == 409 and r.json()["code"] == "locked"
    # ...mais la décision de partage avec la patiente l'est.
    r = c.patch(
        url,
        {"shared_with_patient": True, "patient_summary": "Tout va bien", "version": 3},
        format="json",
    )
    assert r.status_code == 200
    history = c.get(f"{url}history/").json()
    assert [h["version"] for h in history] == [3, 2, 1]


def test_void_requires_reason_and_keeps_record(client_for, sage_femme, patient):
    c = client_for(sage_femme)
    data = create_consultation(c, patient)
    url = f"{C}{data['id']}/void/"
    assert c.post(url, {"reason": ""}, format="json").status_code == 400
    r = c.post(url, {"reason": "Erreur de patiente"}, format="json")
    assert r.status_code == 200 and r.json()["status"] == "entered_in_error"
    assert Consultation.objects.filter(pk=data["id"]).exists()  # jamais supprimée
    assert c.delete(f"{C}{data['id']}/").status_code == 405


def test_other_structure_cannot_read_or_write(client_for, sage_femme, sage_femme_b, patient):
    data = create_consultation(client_for(sage_femme), patient)
    other = client_for(sage_femme_b)
    assert other.get(f"{C}{data['id']}/").status_code == 404
    assert other.get(C).json()["count"] == 0
    r = other.post(C, consultation_payload(patient), format="json")
    assert r.status_code == 400  # patiente hors périmètre = inexistante pour elle


def test_relations_must_belong_to_same_patient(client_for, sage_femme, patient, structure_a):
    c = client_for(sage_femme)
    other = Patient.objects.create(
        structure=structure_a, record_number="A-2", first_name="B", last_name="C",
        created_by=sage_femme,
    )  # fmt: skip
    consultation = create_consultation(c, other)
    r = c.post(
        "/api/v1/care/vital-signs/",
        {"patient": str(patient.id), "consultation": consultation["id"],
         "measured_at": "2026-12-01T10:00:00Z", "systolic_bp": 120},
        format="json",
    )  # fmt: skip
    assert r.status_code == 400 and "consultation" in r.json()["errors"]


def test_vital_signs_and_antecedents(client_for, infirmier, patient):
    c = client_for(infirmier)
    r = c.post(
        "/api/v1/care/vital-signs/",
        {"patient": str(patient.id), "measured_at": "2026-12-01T10:00:00Z",
         "systolic_bp": 120, "diastolic_bp": 80, "weight_kg": "65.5"},
        format="json",
    )  # fmt: skip
    assert r.status_code == 201
    r = c.post(
        "/api/v1/care/antecedents/",
        {"patient": str(patient.id), "category": "obstetrical", "label": "Césarienne"},
        format="json",
    )
    assert r.status_code == 201
    assert c.get("/api/v1/care/antecedents/", {"patient": str(patient.id)}).json()["count"] == 1


def test_single_ongoing_pregnancy(client_for, sage_femme, patient):
    c = client_for(sage_femme)
    payload = {"patient": str(patient.id), "last_menstrual_period": "2026-06-01"}
    assert c.post("/api/v1/care/pregnancies/", payload, format="json").status_code == 201
    assert c.post("/api/v1/care/pregnancies/", payload, format="json").status_code == 400


def test_prescription_allowed_for_field_clinicians_only(
    client_for, sage_femme, infirmier, gynecologue, admin_a, patient
):
    payload = {"patient": str(patient.id), "medication": "Fer", "dosage": "1/j"}
    assert client_for(sage_femme).post("/api/v1/care/prescriptions/", payload).status_code == 201
    assert client_for(infirmier).post("/api/v1/care/prescriptions/", payload).status_code == 201
    # Gynécologue (dossier hors périmètre) et administrateur : refus, rien n'est créé.
    for user in (gynecologue, admin_a):
        response = client_for(user).post("/api/v1/care/prescriptions/", payload)
        assert response.status_code in (400, 403)
    assert Prescription.objects.filter(patient=patient).count() == 2


@override_settings(PRESCRIBER_ROLES=["sage_femme"])
def test_prescriber_roles_are_configurable(client_for, infirmier, patient):
    payload = {"patient": str(patient.id), "medication": "Fer"}
    assert client_for(infirmier).post("/api/v1/care/prescriptions/", payload).status_code == 403


def test_record_overview_and_timeline(client_for, sage_femme, patient):
    c = client_for(sage_femme)
    create_consultation(c, patient)
    c.post(
        "/api/v1/alerts/",
        {"patient": str(patient.id), "severity": "warning", "title": "Signalement"},
        format="json",
    )
    record = c.get(f"/api/v1/patients/{patient.id}/record/").json()
    assert record["patient"]["record_number"] == "A-001"
    assert len(record["recent_consultations"]) == 1 and len(record["open_alerts"]) == 1
    timeline = c.get(f"/api/v1/patients/{patient.id}/timeline/").json()["results"]
    assert {e["type"] for e in timeline} == {"consultation", "alert"}
    assert AuditLog.objects.filter(action="patient.record", resource_id=str(patient.id)).exists()


def test_record_overview_hidden_from_other_structure(client_for, sage_femme_b, patient):
    assert client_for(sage_femme_b).get(f"/api/v1/patients/{patient.id}/record/").status_code == 404


def test_idempotent_replay_of_clinical_entry(client_for, sage_femme, patient):
    c = client_for(sage_femme)
    cid = str(uuid.uuid4())
    assert c.post(C, consultation_payload(patient, id=cid), format="json").status_code == 201
    assert c.post(C, consultation_payload(patient, id=cid), format="json").status_code == 200


def test_alert_acknowledge_and_resolve(client_for, sage_femme, infirmier, patient):
    r = client_for(sage_femme).post(
        "/api/v1/alerts/",
        {"patient": str(patient.id), "severity": "critical", "title": "Signe de danger"},
        format="json",
    )
    assert r.status_code == 201 and r.json()["source"] == "manual"
    url = f"/api/v1/alerts/{r.json()['id']}/"
    c = client_for(infirmier)
    assert c.post(f"{url}acknowledge/").json()["state"] == "acknowledged"
    assert c.post(f"{url}acknowledge/").status_code == 409  # transition invalide
    r = c.post(f"{url}resolve/", {"resolution_note": "Pris en charge"}, format="json")
    assert r.json()["state"] == "resolved"
    # L'infirmier·ère de la structure a été notifié·e de l'alerte créée par la sage-femme.
    assert infirmier.notifications.filter(kind="alert").exists()


def test_self_reports_review_by_clinician(client_for, sage_femme, linked_patient, patient_user):
    client_for(patient_user).post(
        "/api/v1/portal/self-reports/", {"category": "symptom", "content": "Maux de tête"}
    )
    c = client_for(sage_femme)
    reports = c.get("/api/v1/care/self-reports/", {"reviewed": "false"}).json()["results"]
    assert len(reports) == 1
    r = c.post(f"/api/v1/care/self-reports/{reports[0]['id']}/review/")
    assert r.json()["reviewed_at"] is not None


class TestReferrals:
    URL = "/api/v1/care/referrals/"

    def create(self, client, patient, to_structure):
        r = client.post(
            self.URL,
            {"patient": str(patient.id), "decision": "referral", "reason": "Avis",
             "to_structure": str(to_structure.id)},
            format="json",
        )  # fmt: skip
        assert r.status_code == 201, r.json()
        return r.json()

    def test_transfer_requires_destination(self, client_for, sage_femme, patient):
        r = client_for(sage_femme).post(
            self.URL,
            {"patient": str(patient.id), "decision": "emergency_referral", "reason": "x"},
            format="json",
        )
        assert r.status_code == 400

    def test_sending_grants_access_to_receiving_structure(
        self, client_for, sage_femme, sage_femme_hospital, patient, hospital
    ):
        ref = self.create(client_for(sage_femme), patient, hospital)
        receiver = client_for(sage_femme_hospital)
        # Avant l'envoi : aucun accès.
        assert receiver.get(f"/api/v1/patients/{patient.id}/").status_code == 404
        assert client_for(sage_femme).post(f"{self.URL}{ref['id']}/send/").status_code == 200
        assert receiver.get(f"/api/v1/patients/{patient.id}/").status_code == 200
        assert sage_femme_hospital.notifications.filter(kind="referral").exists()
        r = receiver.post(f"{self.URL}{ref['id']}/receive/")
        assert r.status_code == 200 and r.json()["state"] == "received"
        # La structure d'accueil peut poursuivre la prise en charge.
        r = receiver.post(C, consultation_payload(patient), format="json")
        assert r.status_code == 201

    def test_only_receiving_structure_can_receive(
        self, client_for, sage_femme, infirmier, patient, hospital
    ):
        ref = self.create(client_for(sage_femme), patient, hospital)
        client_for(sage_femme).post(f"{self.URL}{ref['id']}/send/")
        assert client_for(infirmier).post(f"{self.URL}{ref['id']}/receive/").status_code == 403

    def test_sent_referral_is_locked(self, client_for, sage_femme, patient, hospital):
        c = client_for(sage_femme)
        ref = self.create(c, patient, hospital)
        c.post(f"{self.URL}{ref['id']}/send/")
        r = c.patch(f"{self.URL}{ref['id']}/", {"reason": "y", "version": 2}, format="json")
        assert r.status_code == 409
