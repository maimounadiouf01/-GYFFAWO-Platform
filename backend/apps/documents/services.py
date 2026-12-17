"""Validation et enregistrement des fichiers médicaux."""

import hashlib
import uuid

from django.conf import settings
from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from apps.audit import services as audit

from .models import Document

# Types acceptés, détectés par SIGNATURE binaire (le type déclaré par le client
# et l'extension du fichier sont ignorés).
SIGNATURES = (
    (b"%PDF-", "application/pdf", "pdf"),
    (b"\x89PNG\r\n\x1a\n", "image/png", "png"),
    (b"\xff\xd8\xff", "image/jpeg", "jpg"),
    (b"\x1aE\xdf\xa3", "audio/webm", "webm"),
    (b"OggS", "audio/ogg", "ogg"),
    (b"ID3", "audio/mpeg", "mp3"),
    (b"\xff\xfb", "audio/mpeg", "mp3"),
)


def detect_type(head: bytes) -> tuple[str, str] | None:
    for signature, content_type, ext in SIGNATURES:
        if head.startswith(signature):
            return content_type, ext
    if len(head) >= 12 and head[4:8] == b"ftyp":  # MP4 / M4A (audio des smartphones)
        return "audio/mp4", "m4a"
    return None


def validate_file(upload) -> tuple[str, str, str]:
    if upload.size > settings.DOCUMENT_MAX_BYTES:
        raise ValidationError(
            {"file": [f"Fichier trop volumineux (max {settings.DOCUMENT_MAX_BYTES} octets)."]}
        )
    if upload.size == 0:
        raise ValidationError({"file": ["Fichier vide."]})
    upload.seek(0)
    detected = detect_type(upload.read(16))
    if detected is None:
        raise ValidationError({"file": ["Type de fichier non autorisé (PDF, JPEG, PNG, audio)."]})
    upload.seek(0)
    digest = hashlib.sha256()
    for chunk in upload.chunks():
        digest.update(chunk)
    upload.seek(0)
    return detected[0], detected[1], digest.hexdigest()


def store(serializer, *, user, origin: str, request=None) -> Document:
    upload = serializer.validated_data["file"]
    content_type, ext, sha = validate_file(upload)
    data = dict(serializer.validated_data)
    doc = Document(
        id=data.pop("id", None) or uuid.uuid4(),
        recorded_by=user,
        origin=origin,
        content_type=content_type,
        extension=ext,
        size_bytes=upload.size,
        sha256=sha,
        created_at=timezone.now(),
        **{k: v for k, v in data.items() if k != "file"},
    )
    doc.file.save("upload", upload, save=False)
    try:
        with transaction.atomic():
            doc.save(force_insert=True)
    except Exception:
        doc.file.delete(save=False)  # pas de fichier orphelin
        raise
    audit.record(
        action="document.create",
        outcome=audit.Outcome.SUCCESS,
        actor=user,
        request=request,
        resource_type="document",
        resource_id=doc.pk,
        metadata={"patient_id": str(doc.patient_id), "origin": origin},
    )
    return doc
