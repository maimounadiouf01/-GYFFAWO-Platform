import pytest

from apps.accounts.models import User
from apps.accounts.roles import Role

pytestmark = pytest.mark.django_db


def test_create_superuser_has_super_admin_role():
    u = User.objects.create_superuser(
        email="A@B.org", password="x" * 12, first_name="a", last_name="b"
    )
    assert u.role == Role.SUPER_ADMIN and u.is_staff and u.email == "a@b.org"


def test_password_is_hashed(sage_femme):
    assert sage_femme.password != "Mot-de-passe-test-123"
