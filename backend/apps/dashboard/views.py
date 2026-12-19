"""Tableau de bord (cahier des charges §4.5) : AGRÉGATS uniquement, jamais de
donnée individuelle de patiente. Périmètre : super-admin = global (ou `?structure=`),
administrateur / soignant de terrain = sa structure."""

from datetime import date, datetime, time, timedelta

from django.contrib.auth import get_user_model
from django.db.models import Avg, Count, F
from django.utils import timezone
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.permissions import HasRole
from apps.accounts.roles import FIELD_CLINICIANS, Role
from apps.alerts.models import MedicalAlert
from apps.care.models import Consultation, Referral
from apps.core.utils import is_uuid
from apps.teleexpertise.models import TeleexpertiseRequest


class CanSeeDashboard(HasRole):
    allowed_roles = FIELD_CLINICIANS | {Role.ADMIN, Role.SUPER_ADMIN}


def _parse_date(value, default: date) -> date:
    if not value:
        return default
    try:
        return date.fromisoformat(value)
    except ValueError:
        raise ValidationError({"date": ["Format attendu : AAAA-MM-JJ."]}) from None


def _counts(qs, field) -> dict:
    # Clés converties en texte : une clé UUID (ex. structure) n'est pas sérialisable en JSON.
    return {
        str(row[field]) if row[field] is not None else "": row["n"]
        for row in qs.values(field).annotate(n=Count("pk")).order_by()
    }


class StatsView(APIView):
    permission_classes = [CanSeeDashboard]

    @extend_schema(
        parameters=[
            OpenApiParameter("from", str, description="AAAA-MM-JJ (défaut : J-30)"),
            OpenApiParameter("to", str, description="AAAA-MM-JJ (défaut : aujourd'hui)"),
            OpenApiParameter("structure", str, description="Super-admin : filtrer une structure"),
        ],
        responses={200: dict},
    )
    def get(self, request):
        user = request.user
        today = timezone.localdate()
        start = _parse_date(request.query_params.get("from"), today - timedelta(days=30))
        end = _parse_date(request.query_params.get("to"), today)
        tz = timezone.get_current_timezone()
        since = datetime.combine(start, time.min, tzinfo=tz)
        until = datetime.combine(end, time.max, tzinfo=tz)

        structure_id = user.structure_id
        if user.role == Role.SUPER_ADMIN:
            structure_id = request.query_params.get("structure") or None
            if structure_id and not is_uuid(structure_id):
                raise ValidationError({"structure": ["UUID invalide."]})
        elif not structure_id:
            raise ValidationError("Compte non rattaché à une structure.")

        consultations = Consultation.objects.filter(
            status=Consultation.Status.VALIDATED, occurred_at__range=(since, until)
        )
        alerts = MedicalAlert.objects.filter(status="active", created_at__range=(since, until))
        requests = TeleexpertiseRequest.objects.filter(
            submitted_at__isnull=False, submitted_at__range=(since, until)
        )
        referrals = Referral.objects.filter(status="active", created_at__range=(since, until))
        if structure_id:
            consultations = consultations.filter(structure_id=structure_id)
            alerts = alerts.filter(patient__structure_id=structure_id)
            requests = requests.filter(requester_structure_id=structure_id)
            referrals = referrals.filter(from_structure_id=structure_id)

        answered = requests.filter(answered_at__isnull=False).annotate(
            delay=F("answered_at") - F("submitted_at")
        )
        avg_delay = answered.aggregate(avg=Avg("delay"))["avg"]
        by_author = consultations.values("recorded_by").annotate(n=Count("pk")).order_by("-n")[:20]
        users = get_user_model().objects.in_bulk([row["recorded_by"] for row in by_author])

        return Response(
            {
                "period": {"from": start, "to": end},
                "structure_id": structure_id,
                "consultations": {
                    "validated": consultations.count(),
                    "by_kind": _counts(consultations, "kind"),
                },
                "alerts": {
                    "total": alerts.count(),
                    "by_severity": _counts(alerts, "severity"),
                    "open": alerts.filter(state="open").count(),
                },
                "teleexpertise": {
                    "submitted": requests.count(),
                    "by_status": _counts(requests, "status"),
                    "by_priority": _counts(requests, "priority"),
                    "answered": answered.count(),
                    "average_response_hours": round(avg_delay.total_seconds() / 3600, 1)
                    if avg_delay
                    else None,
                },
                "referrals": {
                    "total": referrals.count(),
                    "by_decision": _counts(referrals, "decision"),
                },
                "usage": {
                    "by_structure": _counts(consultations, "structure")
                    if user.role == Role.SUPER_ADMIN
                    else None,
                    "by_user": [
                        {
                            "user_id": str(row["recorded_by"]),
                            "name": str(users[row["recorded_by"]])
                            if row["recorded_by"] in users
                            else "",
                            "consultations": row["n"],
                        }
                        for row in by_author
                    ],
                },
                # Les critères de complétude d'un dossier doivent être définis par les
                # spécialistes (champs obligatoires) avant de pouvoir être calculés.
                "record_completeness": None,
            }
        )
