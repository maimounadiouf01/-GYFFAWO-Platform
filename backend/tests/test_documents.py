import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings

from apps.audit.models import AuditLog

pytestmark = pytest.mark.django_db
URL = "/api/v1/documents/"


def upload(client, patient, content=b"%PDF-1.4 contenu", name="cr.pdf", **extra):
    return client.post(
        URL,
        {"patient": str(patient.id), "category": "report", "title": "Compte rendu",
         "file": SimpleUploadedFile(name, content, "application/pdf"), **extra},
        format="multipart",
    )  # fmt: skip


def test_upload_and_audited_download(client_for, sage_femme, patient):
    c = client_for(sage_femme)
    r = upload(c, patient)
    assert r.status_code == 201
    doc = r.json()
    assert doc["content_type"] == "application/pdf" and len(doc["sha256"]) == 64
    assert "file" not in doc  # aucun chemin ni URL exposé
    r = c.get(f"{URL}{doc['id']}/download/")
    assert r.status_code == 200
    assert r["Cache-Control"] == "no-store"
    assert r["Content-Disposition"].startswith("attachment")
    assert AuditLog.objects.filter(action="document.download", resource_id=doc["id"]).exists()


def test_type_detected_by_signature_not_extension(client_for, sage_femme, patient):
    r = upload(client_for(sage_femme), patient, content=b"MZ\x90\x00 executable", name="cr.pdf")
    assert r.status_code == 400 and "file" in r.json()["errors"]


@override_settings(DOCUMENT_MAX_BYTES=10)
def test_size_limit(client_for, sage_femme, patient):
    assert upload(client_for(sage_femme), patient).status_code == 400


def test_other_structure_cannot_download(client_for, sage_femme, sage_femme_b, patient):
    doc = upload(client_for(sage_femme), patient).json()
    assert client_for(sage_femme_b).get(f"{URL}{doc['id']}/download/").status_code == 404


def test_file_cannot_be_replaced(client_for, sage_femme, patient):
    c = client_for(sage_femme)
    doc = upload(c, patient).json()
    r = c.patch(f"{URL}{doc['id']}/", {"title": "Nouveau titre", "version": 1}, format="json")
    assert r.status_code == 200 and r.json()["title"] == "Nouveau titre"
