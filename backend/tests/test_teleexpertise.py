from datetime import timedelta

import pytest
from django.test import override_settings
from django.utils import timezone

from apps.audit.models import AuditLog
from apps.teleexpertise.models import TeleexpertiseRequest

pytestmark = pytest.mark.django_db
URL = "/api/v1/teleexpertise/requests/"


def draft(client, patient, **extra):
    r = client.post(
        URL,
        {"patient": str(patient.id), "reason": "Saignements", "question": "Conduite ?",
         "priority": "urgent", **extra},
        format="json",
    )  # fmt: skip
    assert r.status_code == 201, r.json()
    return r.json()


def submit(client, req):
    r = client.post(
        f"{URL}{req['id']}/submit/",
        {"version": req["version"], "summary_reviewed": True},
        format="json",
    )
    assert r.status_code == 200, r.json()
    return r.json()


def test_draft_generates_minimised_clinical_summary(client_for, sage_femme, patient):
    client_for(sage_femme).post(
        "/api/v1/care/antecedents/",
        {"patient": str(patient.id), "category": "medical", "label": "HTA"},
        format="json",
    )
    req = draft(client_for(sage_femme), patient)
    summary = req["clinical_summary"]
    assert req["status"] == "draft"
    assert summary["patient"]["record_number"] == "A-001"
    assert summary["antecedents"][0]["label"] == "HTA"
    # Minimisation : ni nom ni téléphone dans le résumé transmis.
    assert "Diop" not in str(summary) and "Awa" not in str(summary)


def test_summary_is_editable_only_in_draft(client_for, sage_femme, patient):
    c = client_for(sage_femme)
    req = draft(c, patient)
    edited = {**req["clinical_summary"], "requester_notes": "Précision"}
    r = c.patch(f"{URL}{req['id']}/", {"clinical_summary": edited, "version": 1}, format="json")
    assert r.status_code == 200 and r.json()["clinical_summary"]["requester_notes"] == "Précision"
    req = submit(c, r.json())
    r = c.patch(f"{URL}{req['id']}/", {"question": "x", "version": req["version"]}, format="json")
    assert r.status_code == 409 and r.json()["code"] == "locked"


def test_submit_requires_explicit_review(client_for, sage_femme, patient):
    c = client_for(sage_femme)
    req = draft(c, patient)
    r = c.post(
        f"{URL}{req['id']}/submit/", {"version": 1, "summary_reviewed": False}, format="json"
    )
    assert r.status_code == 400


def test_full_teleexpertise_flow(client_for, sage_femme, gynecologue, gynecologue_2, patient):
    sf, gyn = client_for(sage_femme), client_for(gynecologue)
    req = submit(sf, draft(sf, patient))
    assert gynecologue.notifications.filter(kind="teleexpertise").exists()

    # File d'attente : vue réduite, pas de résumé ni d'accès au dossier avant acceptation.
    pool = gyn.get(URL, {"scope": "pool"}).json()["results"]
    assert len(pool) == 1 and "clinical_summary" not in pool[0]
    assert gyn.get(f"/api/v1/patients/{patient.id}/").status_code == 404

    accepted = gyn.post(f"{URL}{req['id']}/accept/").json()
    assert accepted["status"] == "accepted" and "clinical_summary" in accepted
    assert gyn.get(f"/api/v1/patients/{patient.id}/").status_code == 200
    assert gyn.get(f"/api/v1/patients/{patient.id}/record/").status_code == 200
    log = AuditLog.objects.filter(action="patient.read", actor=gynecologue).first()
    assert log.metadata["basis"] == "teleexpertise"

    # Un autre spécialiste ne peut plus la prendre ni la voir.
    assert client_for(gynecologue_2).post(f"{URL}{req['id']}/accept/").status_code == 404

    # Le spécialiste ne peut pas écrire dans le dossier (avis seulement).
    r = gyn.post(
        "/api/v1/care/antecedents/",
        {"patient": str(patient.id), "category": "medical", "label": "x"},
        format="json",
    )
    assert r.status_code == 403

    # Demande de compléments ↔ réponse.
    r = gyn.post(
        f"{URL}{req['id']}/messages/", {"kind": "info_request", "body": "TA ?"}, format="json"
    )
    assert r.status_code == 201
    assert sf.get(f"{URL}{req['id']}/").json()["status"] == "info_requested"
    r = sf.post(
        f"{URL}{req['id']}/messages/", {"kind": "info_response", "body": "14/9"}, format="json"
    )
    assert r.status_code == 201
    assert sf.get(f"{URL}{req['id']}/").json()["status"] == "accepted"

    # Avis, puis clôture avec décision finale.
    r = gyn.post(
        f"{URL}{req['id']}/opinions/",
        {"opinion": "Référer", "recommendation": "referral"},
        format="json",
    )
    assert r.status_code == 201
    assert sage_femme.notifications.filter(title="Avis spécialisé disponible").exists()
    assert (
        sf.post(f"{URL}{req['id']}/close/", {"final_decision": ""}, format="json").status_code
        == 400
    )
    r = sf.post(f"{URL}{req['id']}/close/", {"final_decision": "Référée"}, format="json")
    assert r.json()["status"] == "closed"

    timeline = sf.get(f"/api/v1/patients/{patient.id}/timeline/").json()["results"]
    assert {"teleexpertise_request", "specialist_opinion"} <= {e["type"] for e in timeline}


def test_only_requester_side_and_assigned_specialist_participate(
    client_for, sage_femme, sage_femme_b, gynecologue, gynecologue_2, patient
):
    sf = client_for(sage_femme)
    req = submit(sf, draft(sf, patient))
    client_for(gynecologue).post(f"{URL}{req['id']}/accept/")
    assert client_for(sage_femme_b).get(f"{URL}{req['id']}/").status_code == 404
    r = client_for(gynecologue_2).post(
        f"{URL}{req['id']}/opinions/", {"opinion": "x", "recommendation": "other"}, format="json"
    )
    assert r.status_code == 404
    # La sage-femme ne peut pas rendre un avis.
    r = sf.post(
        f"{URL}{req['id']}/opinions/", {"opinion": "x", "recommendation": "other"}, format="json"
    )
    assert r.status_code == 403


def test_request_addressed_to_specific_specialist(
    client_for, sage_femme, gynecologue, gynecologue_2, patient
):
    sf = client_for(sage_femme)
    req = submit(sf, draft(sf, patient, specialist=str(gynecologue.id)))
    assert client_for(gynecologue_2).get(URL, {"scope": "pool"}).json()["count"] == 0
    assert client_for(gynecologue).post(f"{URL}{req['id']}/accept/").status_code == 200


def _closed_request(sf, gyn, patient, **extra):
    req = submit(sf, draft(sf, patient, **extra))
    assert gyn.post(f"{URL}{req['id']}/accept/").status_code == 200
    r = gyn.post(
        f"{URL}{req['id']}/opinions/", {"opinion": "x", "recommendation": "other"}, format="json"
    )
    assert r.status_code == 201
    r = sf.post(f"{URL}{req['id']}/close/", {"final_decision": "Suivi local"}, format="json")
    assert r.json()["status"] == "closed"
    return req


def _close_days_ago(req, days):
    TeleexpertiseRequest.objects.filter(pk=req["id"]).update(
        closed_at=timezone.now() - timedelta(days=days)
    )


def test_specialist_access_ends_30_days_after_closure(client_for, sage_femme, gynecologue, patient):
    sf, gyn = client_for(sage_femme), client_for(gynecologue)
    req = _closed_request(sf, gyn, patient)
    detail = f"/api/v1/patients/{patient.id}/"

    assert gyn.get(detail).status_code == 200  # juste après la clôture
    _close_days_ago(req, 29)
    assert gyn.get(detail).status_code == 200
    _close_days_ago(req, 31)
    assert gyn.get(detail).status_code == 404
    assert gyn.get(f"/api/v1/patients/{patient.id}/record/").status_code == 404
    assert gyn.get("/api/v1/care/consultations/", {"patient": str(patient.id)}).json()["count"] == 0
    # La demande elle-même (avis rendu) reste consultable par le spécialiste.
    assert gyn.get(f"{URL}{req['id']}/").status_code == 200

    # Recontacter : nouvelle demande adressée au même spécialiste, l'accès se rouvre.
    new = submit(sf, draft(sf, patient, specialist=str(gynecologue.id)))
    assert gyn.get(detail).status_code == 404  # pas avant l'acceptation
    assert gyn.post(f"{URL}{new['id']}/accept/").status_code == 200
    assert gyn.get(detail).status_code == 200


@override_settings(TELEEXPERTISE_ACCESS_AFTER_CLOSE_DAYS=0)
def test_access_after_closure_is_configurable(client_for, sage_femme, gynecologue, patient):
    sf, gyn = client_for(sage_femme), client_for(gynecologue)
    req = _closed_request(sf, gyn, patient)
    _close_days_ago(req, 1)
    assert gyn.get(f"/api/v1/patients/{patient.id}/").status_code == 404


def test_cancel(client_for, sage_femme, patient):
    sf = client_for(sage_femme)
    req = draft(sf, patient)
    assert sf.post(f"{URL}{req['id']}/cancel/").json()["status"] == "cancelled"
    assert sf.post(f"{URL}{req['id']}/cancel/").status_code == 409


@override_settings(TELEEXPERTISE_REQUIRES_CONSENT=True)
def test_consent_can_be_required(client_for, sage_femme, patient):
    sf = client_for(sage_femme)
    req = draft(sf, patient)
    r = sf.post(
        f"{URL}{req['id']}/submit/", {"version": 1, "summary_reviewed": True}, format="json"
    )
    assert r.status_code == 400 and "consent" in r.json()["errors"]
    sf.post(
        f"/api/v1/patients/{patient.id}/consents/",
        {"kind": "teleexpertise", "granted": True, "method": "oral"},
    )
    assert submit(sf, req)["status"] == "submitted"


@pytest.mark.parametrize("fixture", ["admin_a", "super_admin", "patient_user"])
def test_non_clinicians_have_no_access(request, client_for, fixture):
    assert client_for(request.getfixturevalue(fixture)).get(URL).status_code == 403


def test_attachment_then_transition(client_for, sage_femme, gynecologue, patient):
    """Régression : après une pièce jointe, l'historique (snapshot M2M) provoquait une 500."""
    from django.core.files.uploadedfile import SimpleUploadedFile

    sf = client_for(sage_femme)
    doc = sf.post(
        "/api/v1/documents/",
        {"patient": str(patient.id), "category": "report", "title": "Écho",
         "file": SimpleUploadedFile("echo.pdf", b"%PDF-1.4 contenu", "application/pdf")},
        format="multipart",
    )  # fmt: skip
    assert doc.status_code == 201, doc.json()
    req = draft(sf, patient)
    r = sf.post(f"{URL}{req['id']}/attachments/", {"document": doc.json()["id"]}, format="json")
    assert r.status_code == 200
    submitted = submit(sf, r.json())
    assert submitted["status"] == "submitted"
    accepted = client_for(gynecologue).post(f"{URL}{req['id']}/accept/")
    assert accepted.status_code == 200


def test_specialists_directory(client_for, sage_femme, gynecologue, admin_a, patient_user):
    r = client_for(sage_femme).get(f"{URL}specialists/")
    assert r.status_code == 200
    assert r.json() == [
        {"id": str(gynecologue.id), "first_name": gynecologue.first_name,
         "last_name": gynecologue.last_name}
    ]  # fmt: skip
    assert client_for(gynecologue).get(f"{URL}specialists/").status_code == 403
    assert client_for(admin_a).get(f"{URL}specialists/").status_code == 403
    assert client_for(patient_user).get(f"{URL}specialists/").status_code == 403


def test_list_filters_urgency_order_and_context(client_for, sage_femme, patient):
    c = client_for(sage_femme)
    routine = submit(c, draft(c, patient, priority="routine"))
    emergency = submit(c, draft(c, patient, priority="emergency"))
    ordered = [r["id"] for r in c.get(URL, {"ordering": "urgency"}).json()["results"]]
    assert ordered[0] == emergency["id"] and routine["id"] in ordered
    only = c.get(URL, {"priority": "emergency,urgent"}).json()["results"]
    assert [r["id"] for r in only] == [emergency["id"]]
    item = c.get(f"{URL}{emergency['id']}/").json()
    assert item["patient_record_number"] == patient.record_number
    assert item["requester_name"] == "Test sage_femme"
    assert item["requester_structure_name"] == patient.structure.name
