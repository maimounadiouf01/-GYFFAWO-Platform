from django.http import FileResponse
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import extend_schema
from rest_framework import serializers
from rest_framework.decorators import action
from rest_framework.parsers import JSONParser, MultiPartParser

from apps.accounts.roles import FIELD_CLINICIANS, SPECIALISTS
from apps.audit import services as audit
from apps.care.framework import PatientRecordViewSet
from apps.care.serializers import COMMON_FIELDS, COMMON_READ_ONLY, PatientRecordSerializer
from apps.patients import policies

from . import services
from .models import Document


class DocumentSerializer(PatientRecordSerializer):
    file = serializers.FileField(write_only=True)

    class Meta:
        model = Document
        fields = COMMON_FIELDS + (
            "consultation",
            "category",
            "title",
            "origin",
            "file",
            "content_type",
            "size_bytes",
            "sha256",
            "shared_with_patient",
        )
        read_only_fields = COMMON_READ_ONLY + ("origin", "content_type", "size_bytes", "sha256")


def file_response(doc: Document, request) -> FileResponse:
    audit.record(
        action="document.download",
        outcome=audit.Outcome.SUCCESS,
        request=request,
        resource_type="document",
        resource_id=doc.pk,
        metadata={"patient_id": str(doc.patient_id)},
    )
    response = FileResponse(
        doc.file.open("rb"),
        as_attachment=True,
        filename=f"{doc.pk}.{doc.extension}",
        content_type=doc.content_type,
    )
    response["Cache-Control"] = "no-store"
    response["X-Content-Type-Options"] = "nosniff"
    return response


class DocumentViewSet(PatientRecordViewSet):
    """Documents médicaux (multipart pour le téléversement : champ `file`).

    Téléversement : soignants de terrain du périmètre, et gynécologue ayant accepté
    une demande de téléexpertise (ex. réponse audio). Téléchargement : `download/`.
    """

    model = Document
    serializer_class = DocumentSerializer
    entity = "document"
    parser_classes = [MultiPartParser, JSONParser]

    def check_can_create(self, serializer):
        user = self.request.user
        patient = serializer.validated_data["patient"]
        if user.role in SPECIALISTS and policies.can_view(user, patient):
            return
        if user.role in FIELD_CLINICIANS and policies.can_write(user, patient):
            return
        self.permission_denied(self.request, "Téléversement non autorisé sur ce dossier.")

    def check_update_allowed(self, instance, data):
        super().check_update_allowed(instance, data)
        if "file" in data:
            raise serializers.ValidationError({"file": ["Le fichier ne peut pas être remplacé."]})

    def perform_create(self, serializer):
        self.check_can_create(serializer)
        serializer.instance = services.store(
            serializer,
            user=self.request.user,
            origin=Document.Origin.PROFESSIONAL,
            request=self.request,
        )

    @extend_schema(responses={(200, "application/octet-stream"): OpenApiTypes.BINARY})
    @action(detail=True, methods=["get"])
    def download(self, request, pk=None):
        return file_response(self.get_object(), request)
