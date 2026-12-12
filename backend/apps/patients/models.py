from django.conf import settings
from django.db import models

from apps.core.models import TimestampedModel, UUIDModel


class Patient(UUIDModel, TimestampedModel):
    """Identité administrative d'une patiente (socle).

    Le contenu clinique (antécédents, grossesses, consultations) vivra dans le
    module `care`, relié à cette table. Aucune donnée clinique ici.
    """

    structure = models.ForeignKey(
        "structures.Structure", on_delete=models.PROTECT, related_name="patients"
    )
    record_number = models.CharField("n° de dossier", max_length=50)
    first_name = models.CharField("prénom", max_length=100)
    last_name = models.CharField("nom", max_length=100)
    birth_date = models.DateField("date de naissance", null=True, blank=True)
    phone = models.CharField("téléphone", max_length=30, blank=True)
    locality = models.CharField("localité / village", max_length=150, blank=True)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+"
    )

    class Meta:
        ordering = ["last_name", "first_name"]
        constraints = [
            models.UniqueConstraint(
                fields=["structure", "record_number"], name="uniq_patient_record_per_structure"
            )
        ]

    def __str__(self) -> str:
        return f"{self.record_number}"
