from django.conf import settings
from django.contrib.auth import get_user_model
from django.db.models import Case, IntegerField, Value, When
from drf_spectacular.utils import extend_schema
from rest_framework import mixins, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response

from apps.accounts.permissions import IsClinician
from apps.accounts.roles import FIELD_CLINICIANS, SPECIALISTS
from apps.audit import services as audit
from apps.audit.mixins import AuditDeniedMixin
from apps.core import records
from apps.core.exceptions import Conflict, InvalidState, Locked
from apps.core.utils import is_uuid

from . import policies, services
from . import serializers as s
from .models import TeleexpertiseRequest as R


class TeleexpertiseRequestViewSet(
    AuditDeniedMixin,
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    mixins.CreateModelMixin,
    viewsets.GenericViewSet,
):
    """Demandes de téléexpertise / téléassistance.

    Filtres : `?status=` (une ou plusieurs valeurs séparées par des virgules),
    `?priority=` (idem), `?patient=`, `?scope=pool` (spécialiste : file d'attente)
    ou `?scope=mine` (spécialiste : demandes assignées).
    Tri : `?ordering=urgency` (très urgente d'abord, puis la plus ancienne) ; par
    défaut, la plus récemment soumise d'abord.

    Téléassistance : `video-status`, `session` (POST planifier, DELETE annuler, spécialiste en
    charge) et `session/join` (participants : jeton JaaS de courte durée).
    """

    serializer_class = s.TeleexpertiseRequestSerializer
    permission_classes = [IsClinician]
    audit_resource_type = services.ENTITY
    http_method_names = ["get", "post", "patch", "delete", "head", "options"]

    def get_queryset(self):
        qs = policies.visible_requests(self.request.user).select_related(
            "requester_structure", "patient", "requester", "specialist"
        )
        params = self.request.query_params
        if params.get("status"):
            qs = qs.filter(status__in=[v for v in params["status"].split(",") if v])
        if params.get("priority"):
            qs = qs.filter(priority__in=[v for v in params["priority"].split(",") if v])
        if params.get("patient"):
            if not is_uuid(params["patient"]):
                raise ValidationError({"patient": ["UUID invalide."]})
            qs = qs.filter(patient_id=params["patient"])
        if params.get("scope") == "pool":
            qs = qs.filter(specialist__isnull=True, status=R.Status.SUBMITTED)
        elif params.get("scope") == "mine":
            qs = qs.filter(specialist=self.request.user)
        if params.get("ordering") == "urgency":
            rank = Case(
                When(priority=R.Priority.EMERGENCY, then=Value(0)),
                When(priority=R.Priority.URGENT, then=Value(1)),
                default=Value(2),
                output_field=IntegerField(),
            )
            return qs.annotate(urgency=rank).order_by("urgency", "submitted_at", "created_at")
        return qs.order_by("-submitted_at", "-created_at")

    def _serialize(self, obj):
        if policies.is_assigned_specialist(self.request.user, obj) or policies.is_requester_side(
            self.request.user, obj
        ):
            return s.TeleexpertiseRequestSerializer(obj, context=self.get_serializer_context()).data
        return s.PoolItemSerializer(obj).data

    def list(self, request, *args, **kwargs):
        page = self.paginate_queryset(self.get_queryset())
        audit.record(
            action=f"{services.ENTITY}.list", outcome=audit.Outcome.SUCCESS, request=request
        )
        return self.get_paginated_response([self._serialize(obj) for obj in page])

    def retrieve(self, request, *args, **kwargs):
        obj = self.get_object()
        audit.record(
            action=f"{services.ENTITY}.read",
            outcome=audit.Outcome.SUCCESS,
            request=request,
            resource_type=services.ENTITY,
            resource_id=obj.pk,
            metadata={"patient_id": str(obj.patient_id)},
        )
        return Response(self._serialize(obj))

    def _requester_only(self, obj):
        if not policies.is_requester_side(self.request.user, obj):
            self.permission_denied(self.request, "Réservé à la structure demandeuse.")

    def create(self, request, *args, **kwargs):
        if request.user.role not in FIELD_CLINICIANS:
            self.permission_denied(request, "Demande réservée aux soignants de terrain.")
        client_id = request.data.get("id")
        if client_id:
            existing = R.objects.filter(pk=client_id).first() if is_uuid(client_id) else None
            if existing is not None:
                if existing.requester_id == request.user.pk:
                    response = Response(self._serialize(existing))
                    response["X-Idempotent-Replay"] = "true"
                    return response
                raise Conflict("Cet identifiant est déjà utilisé.", code="id_conflict")
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        obj = services.create_draft(serializer, user=request.user, http_request=request)
        return Response(self._serialize(obj), status=status.HTTP_201_CREATED)

    @extend_schema(description="Brouillon uniquement ; `version` obligatoire.")
    def partial_update(self, request, *args, **kwargs):
        obj = self.get_object()
        self._requester_only(obj)
        if obj.status != R.Status.DRAFT:
            raise Locked("Seul un brouillon est modifiable.")
        version = records.parse_version(request.data.get("version"))
        serializer = self.get_serializer(obj, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        extra = {}
        if "clinical_summary" in serializer.validated_data:
            extra = {"summary_validated_at": None, "summary_validated_by": None}
        obj = records.update(
            serializer,
            user=request.user,
            entity=services.ENTITY,
            version=version,
            request=request,
            current=self._serialize,
            **extra,
        )
        return Response(self._serialize(obj))

    @extend_schema(request=None, responses={200: s.TeleexpertiseRequestSerializer})
    @action(detail=True, methods=["post"], url_path="regenerate-summary")
    def regenerate_summary(self, request, pk=None):
        """Régénère le résumé à partir du dossier (écrase les modifications manuelles)."""
        obj = self.get_object()
        self._requester_only(obj)
        return Response(self._serialize(services.regenerate_summary(obj, user=request.user)))

    @extend_schema(request=None, responses={200: s.SpecialistSerializer(many=True)})
    @action(detail=False, methods=["get"], pagination_class=None)
    def specialists(self, request):
        """Spécialistes actifs pouvant être sollicités nommément (demandeurs uniquement).
        Identité professionnelle minimale : ni e-mail, ni téléphone."""
        if request.user.role not in FIELD_CLINICIANS:
            self.permission_denied(request, "Réservé aux soignants demandeurs.")
        qs = (
            get_user_model()
            .objects.filter(role__in=SPECIALISTS, is_active=True)
            .order_by("last_name", "first_name")
        )
        return Response(s.SpecialistSerializer(qs, many=True).data)

    @extend_schema(request=s.AttachSerializer, responses={200: s.TeleexpertiseRequestSerializer})
    @action(detail=True, methods=["post"])
    def attachments(self, request, pk=None):
        """Joint un document du dossier de la patiente à la demande."""
        obj = self.get_object()
        self._requester_only(obj)
        if obj.status not in (R.Status.DRAFT, R.Status.INFO_REQUESTED, R.Status.ACCEPTED):
            raise InvalidState()
        payload = s.AttachSerializer(data=request.data)
        payload.is_valid(raise_exception=True)
        document = payload.validated_data["document"]
        if document.patient_id != obj.patient_id:
            raise ValidationError({"document": ["N'appartient pas à cette patiente."]})
        obj.attachments.add(document)
        audit.record(
            action=f"{services.ENTITY}.attach",
            outcome=audit.Outcome.SUCCESS,
            request=request,
            resource_type=services.ENTITY,
            resource_id=obj.pk,
            metadata={"document_id": str(document.pk), "patient_id": str(obj.patient_id)},
        )
        return Response(self._serialize(obj))

    @extend_schema(request=s.SubmitSerializer, responses={200: s.TeleexpertiseRequestSerializer})
    @action(detail=True, methods=["post"])
    def submit(self, request, pk=None):
        obj = self.get_object()
        self._requester_only(obj)
        payload = s.SubmitSerializer(data=request.data)
        payload.is_valid(raise_exception=True)
        obj = services.submit(
            obj, user=request.user, version=payload.validated_data["version"], http_request=request
        )
        return Response(self._serialize(obj))

    @extend_schema(request=None, responses={200: s.TeleexpertiseRequestSerializer})
    @action(detail=True, methods=["post"])
    def accept(self, request, pk=None):
        """Le gynécologue prend en charge la demande (accès au dossier ouvert)."""
        obj = self.get_object()
        obj = services.accept(obj, user=request.user, http_request=request)
        return Response(self._serialize(obj))

    @extend_schema(methods=["get"], responses={200: s.MessageSerializer(many=True)})
    @extend_schema(
        methods=["post"], request=s.MessageSerializer, responses={201: s.MessageSerializer}
    )
    @action(detail=True, methods=["get", "post"])
    def messages(self, request, pk=None):
        obj = self.get_object()
        if not (
            policies.is_assigned_specialist(request.user, obj)
            or policies.is_requester_side(request.user, obj)
        ):
            self.permission_denied(request, "Vous ne participez pas à cette demande.")
        if request.method == "GET":
            return Response(
                s.MessageSerializer(obj.messages.select_related("author"), many=True).data
            )
        payload = s.MessageSerializer(data=request.data)
        payload.is_valid(raise_exception=True)
        message = services.add_message(
            obj, user=request.user, http_request=request, **payload.validated_data
        )
        return Response(s.MessageSerializer(message).data, status=status.HTTP_201_CREATED)

    @extend_schema(methods=["get"], responses={200: s.OpinionSerializer(many=True)})
    @extend_schema(
        methods=["post"], request=s.OpinionSerializer, responses={201: s.OpinionSerializer}
    )
    @action(detail=True, methods=["get", "post"])
    def opinions(self, request, pk=None):
        """Avis du spécialiste (POST : spécialiste assigné uniquement)."""
        obj = self.get_object()
        if request.method == "GET":
            if not (
                policies.is_assigned_specialist(request.user, obj)
                or policies.is_requester_side(request.user, obj)
            ):
                self.permission_denied(request, "Accès réservé aux participants.")
            return Response(s.OpinionSerializer(obj.opinions.all(), many=True).data)
        payload = s.OpinionSerializer(data=request.data)
        payload.is_valid(raise_exception=True)
        opinion = services.give_opinion(
            obj, user=request.user, http_request=request, **payload.validated_data
        )
        return Response(s.OpinionSerializer(opinion).data, status=status.HTTP_201_CREATED)

    @extend_schema(request=s.CloseSerializer, responses={200: s.TeleexpertiseRequestSerializer})
    @action(detail=True, methods=["post"])
    def close(self, request, pk=None):
        """Clôture avec la décision finale de la sage-femme (intégrée au dossier)."""
        obj = self.get_object()
        payload = s.CloseSerializer(data=request.data)
        payload.is_valid(raise_exception=True)
        obj = services.close(
            obj,
            user=request.user,
            final_decision=payload.validated_data["final_decision"],
            http_request=request,
        )
        return Response(self._serialize(obj))

    @extend_schema(request=None, responses={200: s.TeleexpertiseRequestSerializer})
    @action(detail=True, methods=["post"])
    def cancel(self, request, pk=None):
        obj = self.get_object()
        return Response(
            self._serialize(services.cancel(obj, user=request.user, http_request=request))
        )

    @extend_schema(request=None, responses={200: s.VideoStatusSerializer})
    @action(detail=False, methods=["get"], url_path="video-status", pagination_class=None)
    def video_status(self, request):
        """Disponibilité de la vidéo de téléassistance sur ce serveur (aucun secret exposé)."""
        from . import video

        return Response(
            {
                "enabled": video.is_configured(),
                "provider": "jaas",
                "join_early_minutes": settings.TELEASSISTANCE_JOIN_EARLY_MINUTES,
            }
        )

    @extend_schema(
        methods=["post"],
        request=s.SessionScheduleSerializer,
        responses={200: s.TeleexpertiseRequestSerializer},
        description="Planifie ou replanifie la séance (spécialiste en charge).",
    )
    @extend_schema(
        methods=["delete"],
        request=None,
        responses={200: s.TeleexpertiseRequestSerializer},
        description="Annule la séance planifiée (spécialiste en charge).",
    )
    @action(detail=True, methods=["post", "delete"])
    def session(self, request, pk=None):
        obj = self.get_object()
        if request.method == "DELETE":
            obj = services.cancel_session(obj, user=request.user, http_request=request)
            return Response(self._serialize(obj))
        payload = s.SessionScheduleSerializer(data=request.data)
        payload.is_valid(raise_exception=True)
        obj = services.schedule_session(
            obj,
            user=request.user,
            scheduled_at=payload.validated_data["scheduled_at"],
            http_request=request,
        )
        return Response(self._serialize(obj))

    @extend_schema(request=None, responses={200: s.SessionJoinSerializer})
    @action(detail=True, methods=["post"], url_path="session/join")
    def session_join(self, request, pk=None):
        """Jeton d'entrée en séance : spécialiste en charge ou soignant demandeur."""
        obj = self.get_object()
        specialist = policies.is_assigned_specialist(request.user, obj)
        if not (specialist or policies.is_requester_side(request.user, obj)):
            self.permission_denied(request, "Vous ne participez pas à cette demande.")
        data = services.join_session(
            obj, user=request.user, is_specialist=specialist, http_request=request
        )
        response = Response(data)
        response["Cache-Control"] = "no-store"
        return response
