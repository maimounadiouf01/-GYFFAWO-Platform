"""Codes de structure et numérotation automatique des dossiers (CODE-PAT-000001)."""

import threading

import pytest
from django.db import connections

from apps.patients.models import Patient
from apps.structures.models import Structure, allocate_record_number, suggest_code

URL = "/api/v1/structures/"


def test_structures_receive_a_unique_code(structure_a, structure_b):
    assert structure_a.code and structure_b.code and structure_a.code != structure_b.code


def test_suggest_code_skips_taken_codes():
    assert suggest_code("Centre de santé Test Alpha", set()) == "CST001"
    assert suggest_code("Centre de santé Test Alpha", {"CST001"}) == "CST002"


def test_legacy_numbers_are_preserved_and_skipped(structure_a, sage_femme):
    """Un n° saisi avant la numérotation automatique n'est jamais réattribué."""
    legacy = f"{structure_a.code}-PAT-000001"
    Patient.objects.create(
        structure=structure_a,
        record_number=legacy,
        first_name="A",
        last_name="B",
        created_by=sage_femme,
    )
    created = Patient.objects.create(
        structure=structure_a, first_name="C", last_name="D", created_by=sage_femme
    )
    assert created.record_number == f"{structure_a.code}-PAT-000002"
    assert Patient.objects.get(record_number=legacy).first_name == "A"


@pytest.mark.django_db(transaction=True)
def test_concurrent_allocations_never_collide(structure_a):
    """Allocation atomique : des créations simultanées obtiennent des n° distincts."""
    numbers, errors = [], []

    def worker():
        try:
            numbers.append(allocate_record_number(structure_a.pk))
        except Exception as exc:  # pragma: no cover - diagnostic
            errors.append(exc)
        finally:
            connections.close_all()

    threads = [threading.Thread(target=worker) for _ in range(8)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()
    assert not errors
    assert len(numbers) == 8 and len(set(numbers)) == 8
    structure_a.refresh_from_db()
    assert structure_a.patient_sequence == 8


def test_super_admin_can_set_code_until_first_record(
    client_for, super_admin, structure_a, sage_femme
):
    c = client_for(super_admin)
    r = c.patch(f"{URL}{structure_a.id}/", {"code": "dkr001"})
    assert (
        r.status_code == 200 and r.json()["code"] == "DKR001" and r.json()["code_locked"] is False
    )
    client_for(sage_femme).post("/api/v1/patients/", {"first_name": "A", "last_name": "B"})
    structure_a.refresh_from_db()
    assert structure_a.code_locked
    r = c.patch(f"{URL}{structure_a.id}/", {"code": "AUTRE1"})
    assert r.status_code == 400


def test_code_must_be_unique_and_well_formed(client_for, super_admin, structure_a, structure_b):
    c = client_for(super_admin)
    assert c.patch(f"{URL}{structure_a.id}/", {"code": structure_b.code}).status_code == 400
    assert c.patch(f"{URL}{structure_a.id}/", {"code": "a b"}).status_code == 400


def test_new_structure_gets_suggested_code(client_for, super_admin):
    r = client_for(super_admin).post(
        URL, {"name": "Poste de santé de Pikine", "kind": "poste_sante"}
    )
    assert r.status_code == 201 and r.json()["code"].startswith("PSP")
    assert Structure.objects.filter(code=r.json()["code"]).count() == 1
