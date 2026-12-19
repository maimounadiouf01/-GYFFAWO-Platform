from django.conf import settings
from django.db import models

from apps.core.models import UUIDModel


class Notification(UUIDModel):
    """Notification dans l'application.

    RÈGLE : le titre et le corps ne contiennent JAMAIS de donnée médicale ni
    d'identité de patiente ; ils pointent vers la ressource (type + UUID), que le
    destinataire ouvrira avec ses propres droits.

    Contexte figé à la création (pour l'affichage, sans jointure ni fuite) :
    auteur de l'action, son rôle, la structure concernée, le n° de dossier
    (identifiant pseudonyme, jamais le nom) et le statut de l'objet à cet instant.
    """

    class Kind(models.TextChoices):
        TELEEXPERTISE = "teleexpertise", "Téléexpertise"
        ALERT = "alert", "Alerte"
        REFERRAL = "referral", "Référence"
        APPOINTMENT = "appointment", "Rendez-vous"
        RECORD = "record", "Dossier"
        SECURITY = "security", "Sécurité"
        MESSAGE = "message", "Message"
        DECLARATION = "declaration", "Déclaration"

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
    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="+",
    )
    actor_role = models.CharField(max_length=20, blank=True)
    structure = models.ForeignKey(
        "structures.Structure",
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="+",
    )
    record_number = models.CharField(max_length=40, blank=True)
    status = models.CharField(max_length=30, blank=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [models.Index(fields=["recipient", "read_at"])]
