import pytest
from django.db import connection

from apps.audit.models import AppendOnlyError, AuditLog

pytestmark = pytest.mark.django_db


@pytest.fixture
def entry():
    return AuditLog.objects.create(action="x.test", outcome="success")


def test_application_layer_blocks_update_and_delete(entry):
    entry.outcome = "failure"
    with pytest.raises(AppendOnlyError):
        entry.save()
    with pytest.raises(AppendOnlyError):
        entry.delete()
    with pytest.raises(AppendOnlyError):
        AuditLog.objects.all().update(outcome="failure")
    with pytest.raises(AppendOnlyError):
        AuditLog.objects.all().delete()


def test_database_trigger_blocks_raw_sql(entry):
    from django.db import transaction
    from django.db.utils import DatabaseError

    with pytest.raises(DatabaseError), transaction.atomic(), connection.cursor() as cur:
        cur.execute("UPDATE audit_auditlog SET outcome = 'failure'")
    with pytest.raises(DatabaseError), transaction.atomic(), connection.cursor() as cur:
        cur.execute("DELETE FROM audit_auditlog")
