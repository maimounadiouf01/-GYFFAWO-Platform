"""Rendez-vous : champs de liste, filtres, tri, indicateurs, historique, annulation motivée."""

from datetime import timedelta

import pytest
from django.utils import timezone

from apps.patients.models import Patient

URL = "/api/v1/appointments/"


@pytest.fixture
def second_patient(structure_a, sage_femme):
    return Patient.objects.create(
        structure=structure_a, first_name="Fatou", last_name="Sarr", created_by=sage_femme
    )


def _create(client, patient, days, reason=""):
    start = (timezone.now() + timedelta(days=days)).isoformat()
    r = client.post(URL, {"patient": str(patient.pk), "scheduled_start": start, "reason": reason})
    assert r.status_code == 201, r.json()
    return r.json()


def test_list_fields_reference_and_record_number(client_for, sage_femme, patient):
    item = _create(client_for(sage_femme), patient, 1, "Suivi")
    assert item["reference"].startswith("RDV-") and len(item["reference"]) == 12
    assert item["patient_record_number"] == patient.record_number
    assert item["patient_name"] == "Awa Diop"
    assert item["handled_by_name"] == "Test sage_femme"
    assert item["structure_name"]


def test_filters_search_and_ordering(client_for, sage_femme, patient, second_patient):
    c = client_for(sage_femme)
    far = _create(c, patient, 10, "Echographie")
    near = _create(c, second_patient, 2, "Bilan")

    by_date = [a["id"] for a in c.get(URL, {"ordering": "date"}).json()["results"]]
    assert by_date == [near["id"], far["id"]]
    assert c.get(URL, {"search": "sarr"}).json()["results"][0]["id"] == near["id"]
    assert c.get(URL, {"search": second_patient.record_number}).json()["count"] == 1
    assert c.get(URL, {"search": near["reference"]}).json()["results"][0]["id"] == near["id"]
    day = (timezone.now() + timedelta(days=10)).date().isoformat()
    ranged = c.get(URL, {"from": day, "to": day}).json()["results"]
    assert [a["id"] for a in ranged] == [far["id"]]
    assert c.get(URL, {"status": "requested,cancelled"}).json()["count"] == 0
    assert c.get(URL, {"handled_by": str(sage_femme.pk)}).json()["count"] == 2


def test_stats_follow_scope(client_for, sage_femme, sage_femme_b, patient):
    _create(client_for(sage_femme), patient, 3)
    stats = client_for(sage_femme).get(f"{URL}stats/").json()
    assert stats["confirmed_upcoming"] == 1 and stats["requested"] == 0
    assert client_for(sage_femme_b).get(f"{URL}stats/").json()["confirmed_upcoming"] == 0


def test_staff_cancellation_requires_reason_and_history(client_for, sage_femme, patient):
    c = client_for(sage_femme)
    appt = _create(c, patient, 3)
    assert c.post(f"{URL}{appt['id']}/cancel/").status_code == 400
    r = c.post(f"{URL}{appt['id']}/cancel/", {"reason": "Structure fermée ce jour"})
    assert r.status_code == 200
    assert r.json()["status"] == "cancelled"
    assert r.json()["response_note"] == "Structure fermée ce jour"
    history = c.get(f"{URL}{appt['id']}/history/").json()
    assert [(h["action"], h["to_status"]) for h in history] == [
        ("create", "confirmed"),
        ("cancel", "cancelled"),
    ]
    assert history[1]["from_status"] == "confirmed"
    assert history[1]["actor_name"] == "Test sage_femme"


def test_history_is_scoped(client_for, sage_femme, sage_femme_b, patient):
    appt = _create(client_for(sage_femme), patient, 3)
    assert client_for(sage_femme_b).get(f"{URL}{appt['id']}/history/").status_code == 404


def test_patient_sees_appointment_fixed_before_account_link(
    client_for, sage_femme, patient, patient_user, second_patient
):
    """Un rendez-vous fixé avant la liaison du compte reste visible après liaison."""
    item = _create(client_for(sage_femme), patient, 4, "CPN")
    _create(client_for(sage_femme), second_patient, 5, "Autre patiente")
    pc = client_for(patient_user)
    assert pc.get(URL).json()["count"] == 0  # compte non relié : rien

    patient.user = patient_user
    patient.save(update_fields=["user"])
    listed = pc.get(URL, {"upcoming": "true"}).json()["results"]
    assert [a["id"] for a in listed] == [item["id"]]  # le sien seulement
    assert pc.get(f"{URL}{item['id']}/").status_code == 200
