from django.conf import settings
from django.db.models import Q
from django.utils import timezone
from django.utils.dateparse import parse_date
from drf_spectacular.utils import extend_schema
from rest_framework import mixins, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.permissions import CanReadMedicalRecord, IsFieldClinician
from apps.accounts.roles import FIELD_CLINICIANS
from apps.audit import services as audit
from apps.core import records
from apps.core.exceptions import Locked
from apps.notifications import services as notifications
from apps.patients import policies

from . import models as m
from . import selectors
from . import serializers as s
from .framework import PatientRecordViewSet, _uuid_param


class MedicalProfileViewSet(PatientRecordViewSet):
    """Profil médical de base (groupe sanguin, allergies...). Un seul actif par patiente."""

    model = m.MedicalProfile
    serializer_class = s.MedicalProfileSerializer
    entity = "medical_profile"


class AntecedentViewSet(PatientRecordViewSet):
    model = m.Antecedent
    serializer_class = s.AntecedentSerializer
    entity = "antecedent"


class PregnancyViewSet(PatientRecordViewSet):
    """Grossesses. Une seule grossesse « en cours » active par patiente."""

    model = m.Pregnancy
    serializer_class = s.PregnancySerializer
    entity = "pregnancy"


class ConsultationViewSet(PatientRecordViewSet):
    """Consultations : brouillon modifiable → validée (verrouillée).

    Après validation, seuls `shared_with_patient` et `patient_summary` restent
    modifiables (décision de partage avec la patiente).
    """

    model = m.Consultation
    serializer_class = s.ConsultationSerializer
    entity = "consultation"
    related = ("pregnancy",)
    SHAREABLE_AFTER_VALIDATION = {"shared_with_patient", "patient_summary", "version"}

    def create_extra(self, serializer):
        return {"recorded_by": self.request.user, "structure_id": self.request.user.structure_id}

    def check_update_allowed(self, instance, data):
        if instance.status == m.Consultation.Status.ENTERED_IN_ERROR:
            raise Locked()
        if instance.status == m.Consultation.Status.VALIDATED and (
            set(data) - self.SHAREABLE_AFTER_VALIDATION
        ):
            raise Locked("Consultation validée : seuls les champs de partage sont modifiables.")

    @extend_schema(request=s.VersionSerializer, responses={200: s.ConsultationSerializer})
    @action(detail=True, methods=["post"])
    def validate(self, request, pk=None):
        """Valide (signe) la consultation : elle devient non modifiable."""
        consultation = self.get_object()
        self.check_can_write(consultation)
        payload = s.VersionSerializer(data=request.data)
        payload.is_valid(raise_exception=True)
        consultation = records.transition(
            consultation,
            user=request.user,
            entity=self.entity,
            field="status",
            allowed_from=(m.Consultation.Status.DRAFT,),
            changes={
                "status": "validated",
                "validated_at": timezone.now(),
                "validated_by": request.user,
            },
            action="validate",
            request=request,
            version=payload.validated_data["version"],
        )
        return Response(self.get_serializer(consultation).data)


class VitalSignsViewSet(PatientRecordViewSet):
    model = m.VitalSigns
    serializer_class = s.VitalSignsSerializer
    entity = "vital_signs"


class ExamResultViewSet(PatientRecordViewSet):
    model = m.ExamResult
    serializer_class = s.ExamResultSerializer
    entity = "exam_result"


class PrescriptionViewSet(PatientRecordViewSet):
    """Prescriptions : réservées aux rôles de PRESCRIBER_ROLES (à valider médicalement)."""

    model = m.Prescription
    serializer_class = s.PrescriptionSerializer
    entity = "prescription"

    def _require_writer(self, patient):
        if self.request.user.role not in settings.PRESCRIBER_ROLES:
            self.permission_denied(self.request, "Votre rôle ne permet pas de prescrire.")
        super()._require_writer(patient)


class CareInstructionViewSet(PatientRecordViewSet):
    """Consignes validées par le professionnel, visibles par la patiente dans son espace."""

    model = m.CareInstruction
    serializer_class = s.CareInstructionSerializer
    entity = "care_instruction"


class ReferralViewSet(PatientRecordViewSet):
    """Orientation / référence.

    décidée → envoyée (structure d'origine) → reçue (structure d'accueil) → terminée.
    L'envoi ouvre l'accès au dossier à la structure d'accueil.
    """

    model = m.Referral
    serializer_class = s.ReferralSerializer
    entity = "referral"
    related = ("from_structure", "to_structure")
    S = m.Referral.State

    def create_extra(self, serializer):
        return {
            "recorded_by": self.request.user,
            "from_structure_id": self.request.user.structure_id,
        }

    def check_update_allowed(self, instance, data):
        if instance.state != self.S.DECIDED or instance.status != "active":
            raise Locked("Seule une orientation non encore envoyée est modifiable.")

    def _origin_only(self, referral):
        if self.request.user.structure_id != referral.from_structure_id:
            self.permission_denied(self.request, "Réservé à la structure d'origine.")
        self.check_can_write(referral)

    def _move(self, referral, *, allowed, changes, name):
        return records.transition(
            referral,
            user=self.request.user,
            entity=self.entity,
            field="state",
            allowed_from=allowed,
            changes=changes,
            action=name,
            request=self.request,
        )

    @extend_schema(request=None, responses={200: s.ReferralSerializer})
    @action(detail=True, methods=["post"])
    def send(self, request, pk=None):
        referral = self.get_object()
        self._origin_only(referral)
        if referral.decision not in m.Referral.TRANSFER_DECISIONS:
            raise Locked("Seule une référence vers une autre structure peut être envoyée.")
        referral = self._move(
            referral,
            allowed=(self.S.DECIDED,),
            changes={"state": self.S.SENT, "sent_at": timezone.now()},
            name="send",
        )
        if referral.to_structure_id:
            notifications.notify(
                notifications.users_with_roles(
                    FIELD_CLINICIANS, structure_id=referral.to_structure_id
                ),
                kind=notifications.Kind.REFERRAL,
                title="Nouvelle patiente référée",
                body="Une patiente est référée vers votre structure.",
                resource_type="referral",
                resource_id=referral.pk,
                actor=request.user,
                patient=referral.patient,
                structure_id=referral.to_structure_id,
                status=referral.state,
            )
        return Response(self.get_serializer(referral).data)

    @extend_schema(request=None, responses={200: s.ReferralSerializer})
    @action(detail=True, methods=["post"])
    def receive(self, request, pk=None):
        """Accusé de réception par la structure d'accueil."""
        referral = self.get_object()
        if request.user.role not in FIELD_CLINICIANS or (
            request.user.structure_id != referral.to_structure_id
        ):
            self.permission_denied(request, "Réservé à la structure d'accueil.")
        referral = self._move(
            referral,
            allowed=(self.S.SENT,),
            changes={
                "state": self.S.RECEIVED,
                "received_at": timezone.now(),
                "received_by": request.user,
            },
            name="receive",
        )
        notifications.notify(
            [referral.recorded_by],
            kind=notifications.Kind.REFERRAL,
            title="Référence reçue",
            body="La structure d'accueil a confirmé la réception de la patiente.",
            resource_type="referral",
            resource_id=referral.pk,
            actor=request.user,
            patient=referral.patient,
            status=referral.state,
        )
        return Response(self.get_serializer(referral).data)

    @extend_schema(request=None, responses={200: s.ReferralSerializer})
    @action(detail=True, methods=["post"])
    def complete(self, request, pk=None):
        referral = self.get_object()
        self.check_can_write(referral)
        referral = self._move(
            referral,
            allowed=(self.S.DECIDED, self.S.RECEIVED),
            changes={"state": self.S.COMPLETED, "completed_at": timezone.now()},
            name="complete",
        )
        return Response(self.get_serializer(referral).data)

    @extend_schema(request=None, responses={200: s.ReferralSerializer})
    @action(detail=True, methods=["post"])
    def cancel(self, request, pk=None):
        referral = self.get_object()
        self._origin_only(referral)
        referral = self._move(
            referral,
            allowed=(self.S.DECIDED, self.S.SENT),
            changes={"state": self.S.CANCELLED},
            name="cancel",
        )
        return Response(self.get_serializer(referral).data)


class SelfReportViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, viewsets.GenericViewSet):
    """Déclarations des patientes (lecture et prise en compte par les soignants).

    Filtres : `patient`, `reviewed` (true/false), `category` (valeurs existantes,
    séparées par des virgules), `from` / `to` (AAAA-MM-JJ), `search` (n° de dossier,
    nom, référence DEC-…). Lectures et prise en compte journalisées.
    """

    serializer_class = s.StaffSelfReportSerializer
    permission_classes = [IsFieldClinician]

    def get_queryset(self):
        qs = m.PatientSelfReport.objects.filter(
            patient__in=policies.visible_patients(self.request.user)
        ).select_related("patient__structure", "submitted_by", "reviewed_by")
        params = self.request.query_params
        patient = _uuid_param(self.request, "patient")
        if patient:
            qs = qs.filter(patient_id=patient)
        if params.get("reviewed") == "false":
            qs = qs.filter(reviewed_at__isnull=True)
        elif params.get("reviewed") == "true":
            qs = qs.filter(reviewed_at__isnull=False)
        if params.get("category"):
            qs = qs.filter(category__in=[c for c in params["category"].split(",") if c])
        if params.get("from") and parse_date(params["from"]):
            qs = qs.filter(created_at__date__gte=parse_date(params["from"]))
        if params.get("to") and parse_date(params["to"]):
            qs = qs.filter(created_at__date__lte=parse_date(params["to"]))
        term = params.get("search", "").strip()[:100]
        if term:
            q = (
                Q(patient__record_number__icontains=term)
                | Q(patient__last_name__icontains=term)
                | Q(patient__first_name__icontains=term)
            )
            ref = term.upper().removeprefix("DEC-")
            if 4 <= len(ref) <= 8 and all(ch in "0123456789ABCDEF" for ch in ref):
                q |= Q(id__startswith=ref.lower())
            qs = qs.filter(q)
        return qs

    def list(self, request, *args, **kwargs):
        audit.record(
            action="self_report.list",
            outcome=audit.Outcome.SUCCESS,
            request=request,
            resource_type="self_report",
            metadata={k: v for k, v in request.query_params.items() if k == "patient"},
        )
        return super().list(request, *args, **kwargs)

    def retrieve(self, request, *args, **kwargs):
        report = self.get_object()
        audit.record(
            action="self_report.read",
            outcome=audit.Outcome.SUCCESS,
            request=request,
            resource_type="self_report",
            resource_id=report.pk,
            metadata={"patient_id": str(report.patient_id)},
        )
        return Response(self.get_serializer(report).data)

    @extend_schema(request=None, responses={200: s.StaffSelfReportSerializer})
    @action(detail=True, methods=["post"])
    def review(self, request, pk=None):
        report = self.get_object()
        if report.reviewed_at is None:
            report.reviewed_at = timezone.now()
            report.reviewed_by = request.user
            report.save(update_fields=["reviewed_at", "reviewed_by"])
            audit.record(
                action="self_report.review",
                outcome=audit.Outcome.SUCCESS,
                request=request,
                resource_type="self_report",
                resource_id=report.pk,
                metadata={
                    "patient_id": str(report.patient_id),
                    "from": "pending",
                    "to": "reviewed",
                },
            )
            notifications.notify(
                [report.submitted_by],
                kind=notifications.Kind.DECLARATION,
                title="Votre déclaration a été prise en compte",
                resource_type="self_report",
                resource_id=report.pk,
                actor=request.user,
                patient=report.patient,
                status="reviewed",
            )
        return Response(self.get_serializer(report).data)


class _PatientScopedView(APIView):
    permission_classes = [CanReadMedicalRecord]
    action_name = ""

    def get_patient(self, request, patient_id):
        from django.shortcuts import get_object_or_404

        patient = get_object_or_404(policies.visible_patients(request.user), pk=patient_id)
        audit.record(
            action=f"patient.{self.action_name}",
            outcome=audit.Outcome.SUCCESS,
            request=request,
            resource_type="patient",
            resource_id=patient.pk,
            metadata={"basis": policies.access_basis(request.user, patient)},
        )
        return patient


class RecordOverviewView(_PatientScopedView):
    """Carnet numérique : vue de synthèse du dossier (cahier des charges §5.1)."""

    action_name = "record"

    @extend_schema(responses={200: dict})
    def get(self, request, patient_id):
        return Response(selectors.record_overview(self.get_patient(request, patient_id)))


class TimelineView(_PatientScopedView):
    """Historique chronologique du suivi (`?limit=`, 200 par défaut, 1000 max)."""

    action_name = "timeline"

    @extend_schema(responses={200: dict})
    def get(self, request, patient_id):
        patient = self.get_patient(request, patient_id)
        try:
            limit = max(1, min(int(request.query_params.get("limit", 200)), 1000))
        except ValueError:
            limit = 200
        return Response({"results": selectors.timeline(patient, limit=limit)})
