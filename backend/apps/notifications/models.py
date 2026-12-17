from django.conf import settings
from django.db import models

from apps.core.models import UUIDModel


class Notification(UUIDModel):
    """Notification dans l'application.

    RÈGLE : le titre et le corps ne contiennent JAMAIS de donnée médicale ni
    d'identité de patiente ; ils pointent vers la ressource (type + UUID), que le
    destinataire ouvrira avec ses propres droits.
    """

    class Kind(models.TextChoices):
        TELEEXPERTISE = "teleexpertise", "Téléexpertise"
        ALERT = "alert", "Alerte"
        REFERRAL = "referral", "Référence"
        APPOINTMENT = "appointment", "Rendez-vous"
        RECORD = "record", "Dossier"
        SECURITY = "security", "Sécurité"

    recipient = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="notifications"
    )
    kind = models.CharField(max_length=20, choices=Kind.choices)
    title = models.CharField(max_length=150)
    body = models.CharField(max_length=500, blank=True)
    resource_type = models.CharField(max_length=40, blank=True)
    resource_id = models.CharField(max_length=64, blank=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)
    read_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [models.Index(fields=["recipient", "read_at"])]
