"""Code unique par structure + compteur de dossiers.

Les structures existantes reçoivent un code proposé à partir de leur nom (modifiable
par le super-administrateur tant qu'aucun dossier n'a été numéroté avec)."""

from django.db import migrations, models


def assign_codes(apps, schema_editor):
    from apps.structures.models import suggest_code

    Structure = apps.get_model("structures", "Structure")
    taken: set[str] = set()
    for structure in Structure.objects.order_by("created_at"):
        structure.code = suggest_code(structure.name, taken)
        taken.add(structure.code)
        structure.save(update_fields=["code"])


class Migration(migrations.Migration):
    dependencies = [("structures", "0001_initial")]

    operations = [
        migrations.AddField(
            model_name="structure",
            name="code",
            field=models.CharField(max_length=10, null=True, verbose_name="code"),
        ),
        migrations.AddField(
            model_name="structure",
            name="patient_sequence",
            field=models.PositiveIntegerField(default=0, editable=False),
        ),
        migrations.RunPython(assign_codes, migrations.RunPython.noop),
        migrations.AlterField(
            model_name="structure",
            name="code",
            field=models.CharField(
                help_text="Code unique (3 à 10 lettres majuscules ou chiffres), préfixe des n° de dossier. Définitif dès qu'un dossier a été numéroté avec.",
                max_length=10,
                unique=True,
                verbose_name="code",
            ),
        ),
    ]
