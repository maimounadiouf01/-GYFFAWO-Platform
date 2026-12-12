import uuid

from django.db import models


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
