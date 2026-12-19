from django.conf import settings
from django.db import models


class AppendOnlyError(Exception):
    pass


class AuditQuerySet(models.QuerySet):
    def update(self, **kwargs):
        raise AppendOnlyError("Le journal d'audit est en ajout seul.")

    def delete(self):
        raise AppendOnlyError("Le journal d'audit est en ajout seul.")


class AuditLog(models.Model):
    """Journal des accès et actions sensibles. EN AJOUT SEUL.

    Protection à deux niveaux : couche applicative (ci-dessous) et trigger
    PostgreSQL (migration 0002) qui refuse UPDATE/DELETE même en SQL direct.
    N'y stocker AUCUNE donnée médicale : acteur, action, ressource (UUID), résultat.
    """

    occurred_at = models.DateTimeField(auto_now_add=True, db_index=True)
    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT, related_name="+"
    )
    actor_role = models.CharField(max_length=20, blank=True)
    action = models.CharField(max_length=64, db_index=True)
    resource_type = models.CharField(max_length=64, blank=True)
    resource_id = models.CharField(max_length=64, blank=True, db_index=True)
    outcome = models.CharField(max_length=10)
    ip_address = models.GenericIPAddressField(null=True, blank=True)
    metadata = models.JSONField(default=dict, blank=True)
    # Structure de rattachement de l'évènement : celle du dossier patient concerné
    # s'il y en a un, sinon celle de l'acteur. Sert au cloisonnement par structure.
    structure = models.ForeignKey(
        "structures.Structure",
        null=True,
        blank=True,
        on_delete=models.PROTECT,
        related_name="+",
        db_index=True,
    )

    objects = AuditQuerySet.as_manager()

    class Meta:
        ordering = ["-occurred_at"]
        indexes = [models.Index(fields=["resource_type", "resource_id", "-occurred_at"])]

    def __str__(self) -> str:
        return f"{self.occurred_at:%Y-%m-%d %H:%M:%S} {self.action} [{self.outcome}]"

    def save(self, *args, **kwargs):
        if not self._state.adding:
            raise AppendOnlyError("Le journal d'audit est en ajout seul.")
        super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        raise AppendOnlyError("Le journal d'audit est en ajout seul.")
