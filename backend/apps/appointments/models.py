from django.conf import settings
from django.db import models
from django.db.models import Q

from apps.core.models import SyncedModel


class Appointment(SyncedModel):
    """Rendez-vous dans une structure.

    Demandé par une patiente depuis son espace (statut « demandé »), ou fixé
    directement par un soignant (statut « confirmé »). Une patiente sans dossier
    relié peut demander un rendez-vous : `patient_account` est alors renseigné seul.
    """

    class Status(models.TextChoices):
        REQUESTED = "requested", "Demandé"
        CONFIRMED = "confirmed", "Confirmé"
        DECLINED = "declined", "Refusé"
        CANCELLED = "cancelled", "Annulé"
        COMPLETED = "completed", "Honoré"
        NO_SHOW = "no_show", "Absence"

    structure = models.ForeignKey(
        "structures.Structure", on_delete=models.PROTECT, related_name="appointments"
    )
    patient = models.ForeignKey(
        "patients.Patient", on_delete=models.PROTECT, null=True, blank=True, related_name="+"
    )
    patient_account = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="appointments",
    )
    requested_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+"
    )
    requested_start = models.DateTimeField("créneau souhaité")
    scheduled_start = models.DateTimeField("créneau retenu", null=True, blank=True)
    reason = models.CharField("motif (facultatif, sans détail médical)", max_length=300, blank=True)
    status = models.CharField(max_length=15, choices=Status.choices, default=Status.REQUESTED)
    response_note = models.CharField("message de la structure", max_length=500, blank=True)
    handled_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, null=True, blank=True, related_name="+"
    )

    class Meta:
        ordering = ["-requested_start"]
        constraints = [
            models.CheckConstraint(
                condition=Q(patient__isnull=False) | Q(patient_account__isnull=False),
                name="appointment_has_patient",
            )
        ]
