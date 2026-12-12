import pytest
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.accounts.roles import Role
from apps.structures.models import Structure

PASSWORD = "Mot-de-passe-test-123"


@pytest.fixture
def structure_a(db):
    return Structure.objects.create(name="Poste de santé A", kind=Structure.Kind.POSTE_SANTE)


@pytest.fixture
def structure_b(db):
    return Structure.objects.create(name="Centre de santé B", kind=Structure.Kind.CENTRE_SANTE)


def _user(email, role, structure=None, **extra):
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
    return _user("sf@example.org", Role.SAGE_FEMME, structure_a)


@pytest.fixture
def sage_femme_b(structure_b):
    return _user("sfb@example.org", Role.SAGE_FEMME, structure_b)


@pytest.fixture
def gynecologue(db):
    return _user("gyn@example.org", Role.GYNECOLOGUE)


@pytest.fixture
def super_admin(db):
    return User.objects.create_superuser(
        email="root@example.org", password=PASSWORD, first_name="Root", last_name="Admin"
    )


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
