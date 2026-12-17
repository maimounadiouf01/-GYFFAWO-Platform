from django.core.management import call_command
from django.db import migrations

SEQUENCE_SQL = "CREATE SEQUENCE IF NOT EXISTS gyffawo_sync_seq"
DROP_SEQUENCE_SQL = "DROP SEQUENCE IF EXISTS gyffawo_sync_seq"


def create_cache_table(apps, schema_editor):
    # Cache partagé en base : la limitation de débit (connexion, inscription)
    # doit être commune à tous les processus gunicorn, sans service Redis.
    call_command("createcachetable", verbosity=0)


class Migration(migrations.Migration):
    initial = True
    dependencies = []
    operations = [
        migrations.RunSQL(SEQUENCE_SQL, reverse_sql=DROP_SEQUENCE_SQL),
        migrations.RunPython(create_cache_table, migrations.RunPython.noop),
    ]
