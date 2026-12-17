from django.conf import settings
from django.db import models


class SyncOperation(models.Model):
    """Journal des opérations reçues par `/sync/push/`.

    `op_id` (UUID généré par le terminal pour CHAQUE opération mise en file) rend le
    rejeu idempotent : une opération déjà traitée renvoie le résultat enregistré, sans
    être réappliquée. Ne contient pas les données métier, seulement le résultat.
    """

    op_id = models.UUIDField(primary_key=True)
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")
    device_id = models.CharField(max_length=100, blank=True)
    entity = models.CharField(max_length=40)
    action = models.CharField(max_length=10)
    object_id = models.UUIDField(null=True, blank=True)
    result = models.CharField(max_length=20)
    response = models.JSONField(default=dict)
    received_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-received_at"]

    def __str__(self) -> str:
        return f"{self.op_id} {self.entity}.{self.action} → {self.result}"
