import shutil

import pytest
from django.conf import settings
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.accounts.roles import Role
from apps.patients.models import Patient
from apps.structures.models import Structure

PASSWORD = "Mot-de-passe-test-123"


@pytest.fixture(autouse=True, scope="session")
def _private_files_cleanup():
    yield
    shutil.rmtree(settings.PRIVATE_FILES_ROOT, ignore_errors=True)


@pytest.fixture
def structure_a(db):
    return Structure.objects.create(name="Poste de santé A", kind=Structure.Kind.POSTE_SANTE)


@pytest.fixture
def structure_b(db):
    return Structure.objects.create(name="Centre de santé B", kind=Structure.Kind.CENTRE_SANTE)


@pytest.fixture
def hospital(db):
    return Structure.objects.create(name="Hôpital régional", kind=Structure.Kind.HOPITAL)


def make_user(email, role, structure=None, **extra):
    return User.objects.create_user(
        email=email,
        password=PASSWORD,
        first_name="Test",
        last_name=role,
        role=role,
        structure=structure,
        **extra,
    )


@pytest.fixture
def sage_femme(structure_a):
    return make_user("sf@example.org", Role.SAGE_FEMME, structure_a)


@pytest.fixture
def infirmier(structure_a):
    return make_user("inf@example.org", Role.INFIRMIER, structure_a)


@pytest.fixture
def sage_femme_b(structure_b):
    return make_user("sfb@example.org", Role.SAGE_FEMME, structure_b)


@pytest.fixture
def sage_femme_hospital(hospital):
    return make_user("sfh@example.org", Role.SAGE_FEMME, hospital)


@pytest.fixture
def gynecologue(db):
    return make_user("gyn@example.org", Role.GYNECOLOGUE)


@pytest.fixture
def gynecologue_2(db):
    return make_user("gyn2@example.org", Role.GYNECOLOGUE)


@pytest.fixture
def admin_a(structure_a):
    return make_user("admin@example.org", Role.ADMIN, structure_a)


@pytest.fixture
def super_admin(db):
    return User.objects.create_superuser(
        email="root@example.org", password=PASSWORD, first_name="Root", last_name="Admin"
    )


@pytest.fixture
def patient_user(db):
    return make_user("awa@example.org", Role.PATIENTE)


@pytest.fixture
def patient(structure_a, sage_femme):
    return Patient.objects.create(
        structure=structure_a,
        record_number="A-001",
        first_name="Awa",
        last_name="Diop",
        created_by=sage_femme,
    )


@pytest.fixture
def linked_patient(patient, patient_user):
    patient.user = patient_user
    patient.save()
    return patient


@pytest.fixture
def client_for():
    def _make(user):
        client = APIClient()
        client.force_authenticate(user=user)
        return client

    return _make


@pytest.fixture
def anon_client():
    return APIClient()
