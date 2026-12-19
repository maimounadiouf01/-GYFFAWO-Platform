"""Messagerie interne : conversations privées entre deux comptes.

Les messages ne sont ni modifiables ni supprimables par l'API (historique
persistant). Le contenu peut être de nature médicale : il n'est jamais recopié
dans les notifications ni dans le journal d'audit.
"""

from django.conf import settings
from django.db import models

from apps.core.models import UUIDModel


class Conversation(UUIDModel):
    # Clé déterministe « id_min:id_max » : une seule conversation par paire de comptes.
    pair_key = models.CharField(max_length=80, unique=True)
    created_at = models.DateTimeField(auto_now_add=True)
    last_message_at = models.DateTimeField(null=True, blank=True, db_index=True)

    class Meta:
        ordering = ["-last_message_at", "-created_at"]

    def __str__(self) -> str:
        return f"Conversation {self.pk}"

    @staticmethod
    def key_for(a, b) -> str:
        return ":".join(sorted([str(a.pk), str(b.pk)]))


class Participant(models.Model):
    conversation = models.ForeignKey(
        Conversation, on_delete=models.CASCADE, related_name="participants"
    )
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="conversations"
    )
    last_read_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["conversation", "user"], name="uniq_participant")
        ]

    def __str__(self) -> str:
        return f"{self.user_id} @ {self.conversation_id}"


class Message(UUIDModel):
    conversation = models.ForeignKey(
        Conversation, on_delete=models.PROTECT, related_name="messages"
    )
    sender = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")
    body = models.TextField(max_length=4000)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ["created_at"]
        indexes = [models.Index(fields=["conversation", "created_at"])]

    def __str__(self) -> str:
        return f"Message {self.pk}"
