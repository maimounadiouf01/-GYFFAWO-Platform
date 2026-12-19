import uuid

import pytest

from apps.patients.models import Patient
from apps.sync.models import SyncOperation

pytestmark = pytest.mark.django_db
PUSH = "/api/v1/sync/push/"
PULL = "/api/v1/sync/pull/"


def op(entity, action, obj_id, data, base_version=None):
    item = {"op_id": str(uuid.uuid4()), "entity": entity, "action": action, "id": str(obj_id),
            "data": data}  # fmt: skip
    if base_version is not None:
        item["base_version"] = base_version
    return item


def push(client, *ops):
    r = client.post(PUSH, {"device_id": "tablette-1", "operations": list(ops)}, format="json")
    assert r.status_code == 200, r.json()
    return r.json()["results"]


def test_offline_queue_is_applied_in_order(client_for, sage_femme):
    pid, cid = uuid.uuid4(), uuid.uuid4()
    results = push(
        client_for(sage_femme),
        op(
            "patient",
            "create",
            pid,
            {"record_number": "OFF-1", "first_name": "A", "last_name": "B"},
        ),
        op(
            "consultation",
            "create",
            cid,
            {"patient": str(pid), "kind": "prenatal", "occurred_at": "2026-12-01T09:00:00Z"},
        ),  # fmt: skip
    )
    assert [r["result"] for r in results] == ["applied", "applied"]
    assert results[1]["data"]["patient"] == str(pid)
    assert Patient.objects.filter(pk=pid).exists()


def test_replaying_an_operation_is_idempotent(client_for, sage_femme):
    c = client_for(sage_femme)
    pid = uuid.uuid4()
    operation = op("patient", "create", pid, {"record_number": "R", "first_name": "A",
                                              "last_name": "B"})  # fmt: skip
    first = push(c, operation)[0]
    again = push(c, operation)[0]
    assert first["result"] == "applied" and again["replayed"] is True
    assert Patient.objects.filter(pk=pid).count() == 1
    # Le n° est attribué par le serveur, même pour une création faite hors ligne.
    assert Patient.objects.get(pk=pid).record_number.endswith("-PAT-000001")
    # Même objet renvoyé avec un nouvel op_id (ex. file reconstruite) : doublon détecté.
    dup = push(c, {**operation, "op_id": str(uuid.uuid4())})[0]
    assert dup["result"] == "duplicate"


def test_concurrent_edit_produces_conflict_with_server_state(
    client_for, sage_femme, infirmier, patient
):
    # L'infirmier·ère modifie en ligne pendant que la sage-femme est hors ligne.
    client_for(infirmier).patch(
        f"/api/v1/patients/{patient.id}/", {"phone": "111", "version": 1}, format="json"
    )
    result = push(client_for(sage_femme), op("patient", "update", patient.id, {"phone": "222"}, 1))[
        0
    ]
    assert result["result"] == "conflict"
    assert result["current"]["phone"] == "111" and result["current"]["version"] == 2
    patient.refresh_from_db()
    assert patient.phone == "111"  # aucune écriture silencieuse par-dessus


def test_rejected_and_forbidden_operations_do_not_block_others(
    client_for, sage_femme, sage_femme_b, patient
):
    results = push(
        client_for(sage_femme_b),
        op("antecedent", "create", uuid.uuid4(), {"patient": str(patient.id), "category": "x"}),
        op("patient", "update", patient.id, {"phone": "1"}, 1),
        op(
            "patient",
            "create",
            uuid.uuid4(),
            {"record_number": "B-1", "first_name": "A", "last_name": "B"},
        ),  # fmt: skip
    )
    assert [r["result"] for r in results] == ["rejected", "not_found", "applied"]
    assert SyncOperation.objects.count() == 3


def test_specialist_cannot_push_clinical_data(client_for, gynecologue, patient):
    result = push(
        client_for(gynecologue),
        op("antecedent", "create", uuid.uuid4(),
           {"patient": str(patient.id), "category": "medical", "label": "x"}),
    )[0]  # fmt: skip
    assert result["result"] in ("rejected", "forbidden")


def test_update_requires_base_version(client_for, sage_femme, patient):
    bad = op("patient", "update", patient.id, {"phone": "1"})
    r = client_for(sage_femme).post(PUSH, {"operations": [bad]}, format="json")
    assert r.status_code == 400


def test_pull_returns_visible_changes_with_cursor(client_for, sage_femme, sage_femme_b, patient):
    c = client_for(sage_femme)
    c.post(
        "/api/v1/care/antecedents/",
        {"patient": str(patient.id), "category": "medical", "label": "HTA"},
        format="json",
    )
    page = c.get(PULL, {"since": 0, "limit": 1}).json()
    assert len(page["changes"]) == 1 and page["has_more"] is True
    page2 = c.get(PULL, {"since": page["next_cursor"]}).json()
    assert page2["has_more"] is False
    entities = {ch["entity"] for ch in page["changes"] + page2["changes"]}
    assert entities == {"patient", "antecedent"}
    assert c.get(PULL, {"since": page2["next_cursor"]}).json()["changes"] == []
    # Une autre structure ne reçoit rien.
    assert client_for(sage_femme_b).get(PULL, {"since": 0}).json()["changes"] == []


def test_pull_reflects_voided_entries(client_for, sage_femme, patient):
    c = client_for(sage_femme)
    ant = c.post(
        "/api/v1/care/antecedents/",
        {"patient": str(patient.id), "category": "medical", "label": "HTA"},
        format="json",
    ).json()
    cursor = c.get(PULL, {"since": 0}).json()["next_cursor"]
    c.post(f"/api/v1/care/antecedents/{ant['id']}/void/", {"reason": "Erreur de saisie"})
    changes = c.get(PULL, {"since": cursor}).json()["changes"]
    assert changes[0]["data"]["status"] == "entered_in_error"


def test_patient_pulls_only_own_appointments(client_for, patient_user, structure_a):
    from datetime import timedelta

    from django.utils import timezone

    pc = client_for(patient_user)
    pc.post(
        "/api/v1/appointments/",
        {"structure": str(structure_a.id),
         "requested_start": (timezone.now() + timedelta(days=2)).isoformat()},
    )  # fmt: skip
    changes = pc.get(PULL, {"since": 0}).json()["changes"]
    assert {c["entity"] for c in changes} == {"appointment"}


def test_manifest(client_for, sage_femme):
    data = client_for(sage_femme).get("/api/v1/sync/manifest/").json()
    assert data["entities"]["consultation"]["push"] is True
    assert data["entities"]["document"]["push"] is False
