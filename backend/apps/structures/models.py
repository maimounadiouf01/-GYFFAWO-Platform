from django.db import models

from apps.core.models import TimestampedModel, UUIDModel


class Structure(UUIDModel, TimestampedModel):
    """Poste de santé, centre de santé ou structure de référence."""

    class Kind(models.TextChoices):
        POSTE_SANTE = "poste_sante", "Poste de santé"
        CENTRE_SANTE = "centre_sante", "Centre de santé"
        HOPITAL = "hopital", "Hôpital / structure de référence"

    name = models.CharField("nom", max_length=200)
    kind = models.CharField("type", max_length=20, choices=Kind.choices)
    region = models.CharField("région", max_length=100, blank=True)
    district = models.CharField("district sanitaire", max_length=100, blank=True)
    is_active = models.BooleanField("active", default=True)

    class Meta:
        ordering = ["name"]

    def __str__(self) -> str:
        return self.name
