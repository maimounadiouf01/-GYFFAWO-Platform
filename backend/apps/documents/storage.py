"""Stockage PRIVÉ des documents médicaux.

MVP : système de fichiers (volume Docker dédié, à chiffrer au niveau du disque
selon l'hébergeur). Cible : stockage objet S3 compatible privé (django-storages),
sans changer le reste du code : seul ce module évolue.
"""

from django.conf import settings
from django.core.files.storage import FileSystemStorage
from django.utils.functional import LazyObject


class PrivateStorage(FileSystemStorage):
    def __init__(self, **kwargs):
        kwargs.setdefault("location", settings.PRIVATE_FILES_ROOT)
        kwargs["base_url"] = None  # aucune URL publique
        super().__init__(**kwargs)

    def url(self, name):
        raise NotImplementedError("Les documents médicaux ne sont pas servis par URL publique.")


class _LazyPrivateStorage(LazyObject):
    def _setup(self):
        self._wrapped = PrivateStorage()


private_storage = _LazyPrivateStorage()
