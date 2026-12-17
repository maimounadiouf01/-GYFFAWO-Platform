import uuid

from django.conf import settings
from django.core.serializers.json import DjangoJSONEncoder
from django.db import connection, models


class UUIDModel(models.Model):
    """Clé primaire UUID.

    Un UUID peut être généré côté client : indispensable pour créer des données
    hors ligne et les synchroniser plus tard sans collision ni doublon.
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)

    class Meta:
        abstract = True


class TimestampedModel(models.Model):
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        abstract = True


SYNC_SEQUENCE = "gyffawo_sync_seq"


def next_sync_seq() -> int:
    """Valeur suivante de la séquence PostgreSQL globale de synchronisation.

    Une séquence serveur (et non l'horloge) sert de curseur : les horloges des
    terminaux de terrain ne sont pas fiables.
    """
    with connection.cursor() as cursor:
        cursor.execute("SELECT nextval(%s)", [SYNC_SEQUENCE])
        return cursor.fetchone()[0]


class SyncedModel(UUIDModel, TimestampedModel):
    """Enregistrement synchronisable hors ligne.

    - `version` : incrémentée à chaque modification. Toute mise à jour doit
      fournir la version connue du client ; un écart = conflit (HTTP 409).
    - `sync_seq` : position dans le flux de changements (`GET /sync/pull/`).
    """

    version = models.PositiveIntegerField(default=1, editable=False)
    sync_seq = models.BigIntegerField(default=0, db_index=True, editable=False)

    class Meta:
        abstract = True

    def save(self, *args, **kwargs):
        if not self._state.adding:
            self.version += 1
        self.sync_seq = next_sync_seq()
        update_fields = kwargs.get("update_fields")
        if update_fields is not None:
            kwargs["update_fields"] = {*update_fields, "version", "sync_seq", "updated_at"}
        super().save(*args, **kwargs)


class EntryStatus(models.TextChoices):
    ACTIVE = "active", "Active"
    ENTERED_IN_ERROR = "entered_in_error", "Saisie erronée (annulée)"


class ClinicalEntry(SyncedModel):
    """Base de toute donnée du dossier médical rattachée à une patiente.

    Une donnée médicale n'est jamais supprimée : elle est marquée « saisie
    erronée » avec un motif (traçabilité, et propagation hors ligne).
    """

    patient = models.ForeignKey("patients.Patient", on_delete=models.PROTECT, related_name="+")
    recorded_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+"
    )
    status = models.CharField(
        max_length=20, choices=EntryStatus.choices, default=EntryStatus.ACTIVE
    )
    void_reason = models.CharField("motif d'annulation", max_length=500, blank=True)

    class Meta:
        abstract = True


class AppendOnlyQuerySet(models.QuerySet):
    def update(self, **kwargs):
        raise PermissionError("Historique en ajout seul.")

    def delete(self):
        raise PermissionError("Historique en ajout seul.")


class RecordRevision(UUIDModel):
    """Historique des modifications du dossier (état AVANT chaque modification).

    Contient des données médicales : n'est exposé que par les vues qui vérifient
    la politique d'accès au dossier de la patiente. En ajout seul.
    """

    class Change(models.TextChoices):
        UPDATE = "update", "Modification"
        VOID = "void", "Annulation (saisie erronée)"

    entity = models.CharField(max_length=40)
    object_id = models.UUIDField(db_index=True)
    patient_id = models.UUIDField(null=True, blank=True, db_index=True)
    version = models.PositiveIntegerField(help_text="Version de l'état sauvegardé.")
    change = models.CharField(max_length=10, choices=Change.choices)
    snapshot = models.JSONField(encoder=DjangoJSONEncoder)
    changed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+"
    )
    changed_at = models.DateTimeField(auto_now_add=True)

    objects = AppendOnlyQuerySet.as_manager()

    class Meta:
        ordering = ["-changed_at"]

    def __str__(self) -> str:
        return f"{self.entity}:{self.object_id} v{self.version} ({self.change})"

    def save(self, *args, **kwargs):
        if not self._state.adding:
            raise PermissionError("Historique en ajout seul.")
        super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        raise PermissionError("Historique en ajout seul.")
