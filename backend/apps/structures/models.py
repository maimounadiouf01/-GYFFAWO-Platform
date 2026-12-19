import re

from django.core.exceptions import ValidationError
from django.db import models, transaction

from apps.core.models import TimestampedModel, UUIDModel

CODE_PATTERN = re.compile(r"^[A-Z0-9]{3,10}$")
STOP_WORDS = {"de", "du", "des", "la", "le", "les", "d", "l", "et", "en", "a", "au", "aux"}


def suggest_code(name: str, taken: set[str]) -> str:
    """Code proposé à partir du nom : initiales (3 lettres) + numéro libre (ex. CST001)."""
    words = [w for w in re.split(r"[^A-Za-zÀ-ÿ0-9]+", name) if w and w.lower() not in STOP_WORDS]
    letters = "".join(w[0] for w in words).upper()
    letters = re.sub(r"[^A-Z0-9]", "", letters.encode("ascii", "ignore").decode())
    letters = (letters + "STR")[:3]
    for number in range(1, 1000):
        candidate = f"{letters}{number:03d}"
        if candidate not in taken:
            return candidate
    raise ValueError("Aucun code disponible pour ce préfixe.")


class Structure(UUIDModel, TimestampedModel):
    """Poste de santé, centre de santé ou structure de référence."""

    class Kind(models.TextChoices):
        POSTE_SANTE = "poste_sante", "Poste de santé"
        CENTRE_SANTE = "centre_sante", "Centre de santé"
        HOPITAL = "hopital", "Hôpital / structure de référence"

    name = models.CharField("nom", max_length=200)
    code = models.CharField(
        "code",
        max_length=10,
        unique=True,
        help_text="Code unique (3 à 10 lettres majuscules ou chiffres), préfixe des n° de dossier. "
        "Définitif dès qu'un dossier a été numéroté avec.",
    )
    kind = models.CharField("type", max_length=20, choices=Kind.choices)
    region = models.CharField("région", max_length=100, blank=True)
    district = models.CharField("district sanitaire", max_length=100, blank=True)
    is_active = models.BooleanField("active", default=True)
    # Dernier n° séquentiel de dossier attribué dans cette structure (jamais décrémenté).
    patient_sequence = models.PositiveIntegerField(default=0, editable=False)

    class Meta:
        ordering = ["name"]

    def __str__(self) -> str:
        return self.name

    def save(self, *args, **kwargs):
        if not self.code:
            taken = set(Structure.objects.exclude(pk=self.pk).values_list("code", flat=True))
            self.code = suggest_code(self.name, taken)
        super().save(*args, **kwargs)

    @property
    def code_locked(self) -> bool:
        return self.patient_sequence > 0


def allocate_record_number(structure_id) -> str:
    """Attribue le prochain n° de dossier de la structure (CODE-PAT-000001).

    Atomique : la ligne de la structure est verrouillée (SELECT … FOR UPDATE) le temps de
    l'incrément ; deux créations simultanées ne peuvent pas obtenir le même numéro. Les n°
    déjà présents (saisis avant la numérotation automatique) sont sautés s'ils coïncident.
    """
    from apps.patients.models import Patient

    with transaction.atomic():
        structure = Structure.objects.select_for_update().get(pk=structure_id)
        if not structure.code:
            raise ValidationError("La structure n'a pas de code : numérotation impossible.")
        while True:
            structure.patient_sequence += 1
            number = f"{structure.code}-PAT-{structure.patient_sequence:06d}"
            if not Patient.objects.filter(structure_id=structure.pk, record_number=number).exists():
                break
        structure.save(update_fields=["patient_sequence", "updated_at"])
        return number
