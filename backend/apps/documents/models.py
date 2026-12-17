from django.db import models

from apps.core.models import ClinicalEntry

from .storage import private_storage


def _upload_to(instance, filename):
    # Aucun nom de patiente ni nom de fichier d'origine dans le chemin.
    ext = instance.extension or "bin"
    return f"documents/{instance.created_at:%Y/%m}/{instance.pk}.{ext}"


class Document(ClinicalEntry):
    """Document médical (compte rendu, résultat, image, enregistrement audio).

    Stocké hors de toute URL publique ; servi uniquement par
    `GET /documents/{id}/download/` après contrôle d'accès et journalisation.
    """

    class Category(models.TextChoices):
        EXAM_RESULT = "exam_result", "Résultat d'examen"
        IMAGING = "imaging", "Image / échographie"
        REPORT = "report", "Compte rendu"
        AUDIO = "audio", "Enregistrement audio"
        OTHER = "other", "Autre"

    class Origin(models.TextChoices):
        PROFESSIONAL = "professional", "Professionnel de santé"
        PATIENT = "patient", "Patiente"

    consultation = models.ForeignKey(
        "care.Consultation", on_delete=models.PROTECT, null=True, blank=True, related_name="+"
    )
    category = models.CharField(max_length=20, choices=Category.choices)
    title = models.CharField(max_length=200)
    origin = models.CharField(max_length=20, choices=Origin.choices, default=Origin.PROFESSIONAL)
    file = models.FileField(storage=private_storage, upload_to=_upload_to, max_length=255)
    content_type = models.CharField(max_length=100, editable=False)
    extension = models.CharField(max_length=10, editable=False)
    size_bytes = models.PositiveIntegerField(editable=False)
    sha256 = models.CharField(max_length=64, editable=False)
    shared_with_patient = models.BooleanField(default=False)

    class Meta:
        ordering = ["-created_at"]
