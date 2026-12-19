"""Espace patiente (`/api/v1/portal/`).

Règles :
- la patiente n'accède qu'à SON dossier, relié à son compte par un code remis
  par un soignant (`POST /portal/link/`) ;
- elle ne voit que ce qui lui est DESTINÉ : consignes, synthèses de consultation
  partagées, prescriptions partagées, documents partagés, ses rendez-vous et ses
  propres déclarations —
  jamais les observations cliniques, évaluations ou conduites à tenir brutes ;
- elle peut compléter ses coordonnées et déclarer des informations, qui restent
  distinguées des données cliniques et ne modifient jamais ces dernières.
"""

from django.core.exceptions import ObjectDoesNotExist
from django.db.models import Q
from django.shortcuts import get_object_or_404
from drf_spectacular.utils import extend_schema
from rest_framework import exceptions, generics, serializers, status
from rest_framework.parsers import JSONParser, MultiPartParser
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from apps.accounts.permissions import IsPatient
from apps.accounts.roles import FIELD_CLINICIANS
from apps.audit import services as audit
from apps.care import models as care
from apps.care.serializers import PatientSelfReportSerializer
from apps.core import records
from apps.core.utils import is_uuid
from apps.documents import services as document_services
from apps.documents.models import Document
from apps.documents.views import file_response
from apps.notifications import services as notifications
from apps.patients import services as patient_services
from apps.patients.models import Patient


class RecordNotLinked(exceptions.APIException):
    status_code = status.HTTP_409_CONFLICT
    default_detail = "Aucun dossier médical n'est encore relié à votre compte."
    default_code = "record_not_linked"


class PortalView(APIView):
    permission_classes = [IsPatient]
    audit_action = ""

    def patient(self, request) -> Patient:
        try:
            patient = request.user.patient_record
        except ObjectDoesNotExist:
            raise RecordNotLinked() from None
        if self.audit_action:
            audit.record(
                action=f"portal.{self.audit_action}",
                outcome=audit.Outcome.SUCCESS,
                request=request,
                resource_type="patient",
                resource_id=patient.pk,
            )
        return patient


# --- Profil ------------------------------------------------------------------


class PortalProfileSerializer(serializers.ModelSerializer):
    """Coordonnées modifiables par la patiente (pas l'identité de référence ni le n° de dossier)."""

    structure_name = serializers.CharField(source="structure.name", read_only=True)

    class Meta:
        model = Patient
        fields = (
            "id",
            "record_number",
            "first_name",
            "last_name",
            "birth_date",
            "structure_name",
            "phone",
            "locality",
            "emergency_contact_name",
            "emergency_contact_phone",
            "version",
        )
        read_only_fields = (
            "id",
            "record_number",
            "first_name",
            "last_name",
            "birth_date",
            "structure_name",
            "version",
        )


class ProfileView(PortalView):
    """Fiche de la patiente (dossier relié). PATCH : coordonnées, avec `version`."""

    audit_action = "profile"

    @extend_schema(responses={200: PortalProfileSerializer})
    def get(self, request):
        return Response(PortalProfileSerializer(self.patient(request)).data)

    @extend_schema(request=PortalProfileSerializer, responses={200: PortalProfileSerializer})
    def patch(self, request):
        patient = self.patient(request)
        version = records.parse_version(request.data.get("version"))
        serializer = PortalProfileSerializer(patient, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        patient = records.update(
            serializer,
            user=request.user,
            entity="patient",
            version=version,
            request=request,
            current=lambda obj: PortalProfileSerializer(obj).data,
        )
        return Response(PortalProfileSerializer(patient).data)


class LinkSerializer(serializers.Serializer):
    code = serializers.CharField(max_length=20)


class LinkView(PortalView):
    """Relie le compte au dossier grâce au code remis par la sage-femme / l'infirmier·ère."""

    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "link_code"

    @extend_schema(request=LinkSerializer, responses={200: PortalProfileSerializer})
    def post(self, request):
        payload = LinkSerializer(data=request.data)
        payload.is_valid(raise_exception=True)
        patient = patient_services.link_account(
            request.user, payload.validated_data["code"], request=request
        )
        return Response(PortalProfileSerializer(patient).data)


# --- Dossier : ce qui est destiné à la patiente ------------------------------


def _shared_consultations(patient):
    return care.Consultation.objects.filter(
        patient=patient, status=care.Consultation.Status.VALIDATED, shared_with_patient=True
    ).select_related("structure")


def _instructions(patient):
    return care.CareInstruction.objects.filter(
        patient=patient, status="active", visible_to_patient=True
    )


def _prescriptions(patient):
    return care.Prescription.objects.filter(
        patient=patient, status="active", shared_with_patient=True
    )


def _documents(patient):
    return Document.objects.filter(patient=patient, status="active").filter(
        Q(shared_with_patient=True) | Q(origin=Document.Origin.PATIENT)
    )


class SharedConsultationSerializer(serializers.ModelSerializer):
    structure_name = serializers.CharField(source="structure.name")

    class Meta:
        model = care.Consultation
        fields = ("id", "kind", "occurred_at", "structure_name", "patient_summary")


class InstructionSerializer(serializers.ModelSerializer):
    class Meta:
        model = care.CareInstruction
        fields = ("id", "title", "content", "created_at")


class PortalPrescriptionSerializer(serializers.ModelSerializer):
    class Meta:
        model = care.Prescription
        fields = (
            "id",
            "medication",
            "dosage",
            "frequency",
            "duration",
            "instructions",
            "stopped_at",
            "created_at",
        )


class PortalDocumentSerializer(serializers.ModelSerializer):
    class Meta:
        model = Document
        fields = ("id", "category", "title", "origin", "content_type", "size_bytes", "created_at")


class RecordView(PortalView):
    """Mon dossier : informations médicales qui me sont destinées et autorisées."""

    audit_action = "record"

    @extend_schema(responses={200: dict})
    def get(self, request):
        patient = self.patient(request)
        pregnancies = care.Pregnancy.objects.filter(patient=patient, status="active")
        return Response(
            {
                "profile": PortalProfileSerializer(patient).data,
                "pregnancies": [
                    {
                        "id": str(p.pk),
                        "state": p.state,
                        "estimated_due_date": p.estimated_due_date,
                    }
                    for p in pregnancies
                ],
                "consultations": SharedConsultationSerializer(
                    _shared_consultations(patient), many=True
                ).data,
                "instructions": InstructionSerializer(_instructions(patient), many=True).data,
                "prescriptions": PortalPrescriptionSerializer(
                    _prescriptions(patient), many=True
                ).data,
                "documents": PortalDocumentSerializer(_documents(patient), many=True).data,
            }
        )


class InstructionsView(PortalView):
    audit_action = "instructions"

    @extend_schema(responses={200: InstructionSerializer(many=True)})
    def get(self, request):
        return Response(InstructionSerializer(_instructions(self.patient(request)), many=True).data)


class PrescriptionsView(PortalView):
    """Mes prescriptions (uniquement celles que le soignant a partagées avec moi)."""

    audit_action = "prescriptions"

    @extend_schema(responses={200: PortalPrescriptionSerializer(many=True)})
    def get(self, request):
        return Response(
            PortalPrescriptionSerializer(_prescriptions(self.patient(request)), many=True).data
        )


class TimelineView(PortalView):
    """Mon historique de suivi autorisé (consultations partagées, consignes, prescriptions
    et documents partagés, rendez-vous, mes déclarations)."""

    audit_action = "timeline"

    @extend_schema(responses={200: dict})
    def get(self, request):
        patient = self.patient(request)
        events = []
        for c in _shared_consultations(patient):
            events.append({"type": "consultation", "id": str(c.pk), "occurred_at": c.occurred_at,
                           "title": c.get_kind_display()})  # fmt: skip
        for i in _instructions(patient):
            events.append({"type": "instruction", "id": str(i.pk), "occurred_at": i.created_at,
                           "title": i.title})  # fmt: skip
        for p in _prescriptions(patient):
            events.append({"type": "prescription", "id": str(p.pk), "occurred_at": p.created_at,
                           "title": p.medication})  # fmt: skip
        for d in _documents(patient):
            events.append({"type": "document", "id": str(d.pk), "occurred_at": d.created_at,
                           "title": d.title})  # fmt: skip
        for a in request.user.appointments.all():
            events.append({"type": "appointment", "id": str(a.pk),
                           "occurred_at": a.scheduled_start or a.requested_start,
                           "title": a.get_status_display()})  # fmt: skip
        for r in care.PatientSelfReport.objects.filter(patient=patient):
            events.append({"type": "self_report", "id": str(r.pk), "occurred_at": r.created_at,
                           "title": r.get_category_display()})  # fmt: skip
        events.sort(key=lambda e: e["occurred_at"], reverse=True)
        return Response({"results": events})


class PortalDocumentUploadSerializer(serializers.Serializer):
    id = serializers.UUIDField(required=False)
    category = serializers.ChoiceField(choices=Document.Category.choices)
    title = serializers.CharField(max_length=200)
    file = serializers.FileField()


class DocumentsView(PortalView):
    """Mes documents (partagés par la structure, ou que j'ai déposés)."""

    audit_action = "documents"
    parser_classes = [MultiPartParser, JSONParser]

    @extend_schema(responses={200: PortalDocumentSerializer(many=True)})
    def get(self, request):
        return Response(PortalDocumentSerializer(_documents(self.patient(request)), many=True).data)

    @extend_schema(
        request=PortalDocumentUploadSerializer, responses={201: PortalDocumentSerializer}
    )
    def post(self, request):
        """Déposer un document (ex. photo d'un résultat) : marqué « déposé par la patiente »."""
        patient = self.patient(request)
        payload = PortalDocumentUploadSerializer(data=request.data)
        payload.is_valid(raise_exception=True)
        payload.validated_data["patient"] = patient
        doc = document_services.store(
            payload, user=request.user, origin=Document.Origin.PATIENT, request=request
        )
        return Response(PortalDocumentSerializer(doc).data, status=status.HTTP_201_CREATED)


class DocumentDownloadView(PortalView):
    @extend_schema(responses={(200, "application/octet-stream"): bytes})
    def get(self, request, document_id):
        patient = self.patient(request)
        return file_response(get_object_or_404(_documents(patient), pk=document_id), request)


class SelfReportsView(PortalView, generics.GenericAPIView):
    """Mes déclarations (symptômes, mesures, questions) : lues et acquittées par la structure."""

    serializer_class = PatientSelfReportSerializer

    def get(self, request):
        patient = self.patient(request)
        qs = care.PatientSelfReport.objects.filter(patient=patient)
        return Response(PatientSelfReportSerializer(qs, many=True).data)

    def post(self, request):
        patient = self.patient(request)
        client_id = request.data.get("id")
        if is_uuid(client_id):
            existing = care.PatientSelfReport.objects.filter(pk=client_id, patient=patient).first()
            if existing is not None:
                return Response(PatientSelfReportSerializer(existing).data)
        payload = PatientSelfReportSerializer(data=request.data)
        payload.is_valid(raise_exception=True)
        report = care.PatientSelfReport.objects.create(
            patient=patient, submitted_by=request.user, **payload.validated_data
        )
        audit.record(
            action="portal.self_report.create",
            outcome=audit.Outcome.SUCCESS,
            request=request,
            resource_type="self_report",
            resource_id=report.pk,
            metadata={"patient_id": str(patient.pk)},
        )
        notifications.notify(
            notifications.users_with_roles(FIELD_CLINICIANS, structure_id=patient.structure_id),
            kind=notifications.Kind.DECLARATION,
            title="Nouvelle déclaration d'une patiente",
            resource_type="self_report",
            resource_id=report.pk,
            actor=request.user,
            patient=patient,
            status="pending",
        )
        return Response(PatientSelfReportSerializer(report).data, status=status.HTTP_201_CREATED)
