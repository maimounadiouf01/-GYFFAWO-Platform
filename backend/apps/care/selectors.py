"""Lectures composées du dossier médical (aucun effet de bord, aucune règle clinique).

`record_overview` alimente le carnet numérique ET le résumé clinique de téléexpertise.
"""

from datetime import date

from django.apps import apps
from django.forms.models import model_to_dict

from . import models as m

ACTIVE = "active"


def _age(birth_date: date | None) -> int | None:
    """Âge en années révolues (arithmétique calendaire, pas une règle clinique)."""
    if not birth_date:
        return None
    today = date.today()
    return (
        today.year
        - birth_date.year
        - ((today.month, today.day) < (birth_date.month, birth_date.day))
    )


def _dump(instance, fields) -> dict:
    data = model_to_dict(instance, fields=fields)
    data["id"] = str(instance.pk)
    return data


def record_overview(patient) -> dict:
    profile = m.MedicalProfile.objects.filter(patient=patient, status=ACTIVE).first()
    pregnancy = m.Pregnancy.objects.filter(patient=patient, status=ACTIVE, state="ongoing").first()
    Alert = apps.get_model("alerts", "MedicalAlert")
    Request = apps.get_model("teleexpertise", "TeleexpertiseRequest")
    return {
        "patient": {
            "id": str(patient.pk),
            "record_number": patient.record_number,
            "first_name": patient.first_name,
            "last_name": patient.last_name,
            "birth_date": patient.birth_date,
            "age_years": _age(patient.birth_date),
            "locality": patient.locality,
            "structure_id": str(patient.structure_id),
        },
        "medical_profile": _dump(
            profile, ["blood_group", "rhesus", "allergies", "chronic_conditions", "notes"]
        )
        if profile
        else None,
        "ongoing_pregnancy": _dump(
            pregnancy,
            ["last_menstrual_period", "estimated_due_date", "gravidity", "parity", "notes"],
        )
        if pregnancy
        else None,
        "antecedents": [
            _dump(a, ["category", "label", "details", "onset_date"])
            for a in m.Antecedent.objects.filter(patient=patient, status=ACTIVE)
        ],
        "latest_vital_signs": [
            _dump(
                v,
                [
                    "measured_at",
                    "systolic_bp",
                    "diastolic_bp",
                    "pulse",
                    "temperature_c",
                    "weight_kg",
                    "fundal_height_cm",
                    "fetal_heart_rate",
                ],
            )
            for v in m.VitalSigns.objects.filter(patient=patient, status=ACTIVE)[:3]
        ],
        "recent_consultations": [
            _dump(c, ["kind", "occurred_at", "reason", "assessment", "plan", "status"])
            for c in m.Consultation.objects.filter(patient=patient)
            .exclude(status="entered_in_error")
            .order_by("-occurred_at")[:5]
        ],
        "recent_exams": [
            _dump(e, ["category", "name", "performed_on", "result"])
            for e in m.ExamResult.objects.filter(patient=patient, status=ACTIVE)[:10]
        ],
        "active_prescriptions": [
            _dump(p, ["medication", "dosage", "frequency", "duration"])
            for p in m.Prescription.objects.filter(
                patient=patient, status=ACTIVE, stopped_at__isnull=True
            )
        ],
        "open_alerts": [
            _dump(a, ["severity", "title", "state", "created_at"])
            for a in Alert.objects.filter(
                patient=patient, status=ACTIVE, state__in=["open", "acknowledged"]
            )
        ],
        "open_referrals": [
            _dump(r, ["decision", "state", "reason"])
            for r in m.Referral.objects.filter(
                patient=patient, status=ACTIVE, state__in=["decided", "sent", "received"]
            )
        ],
        "open_teleexpertise_requests": [
            _dump(r, ["mode", "priority", "status", "submitted_at"])
            for r in Request.objects.filter(patient=patient).exclude(
                status__in=["closed", "cancelled"]
            )
        ],
    }


def _event(kind, obj, occurred_at, title, **extra) -> dict:
    return {
        "type": kind,
        "id": str(obj.pk),
        "occurred_at": occurred_at,
        "title": title,
        "status": getattr(obj, "status", None),
        **extra,
    }


def timeline(patient, *, limit: int = 200) -> list[dict]:
    """Évènements du dossier, du plus récent au plus ancien (y compris annulés,
    signalés par `status`, pour la traçabilité)."""
    Alert = apps.get_model("alerts", "MedicalAlert")
    Request = apps.get_model("teleexpertise", "TeleexpertiseRequest")
    Opinion = apps.get_model("teleexpertise", "SpecialistOpinion")
    Document = apps.get_model("documents", "Document")
    events = []
    for c in m.Consultation.objects.filter(patient=patient)[:limit]:
        events.append(_event("consultation", c, c.occurred_at, c.get_kind_display()))
    for v in m.VitalSigns.objects.filter(patient=patient)[:limit]:
        events.append(_event("vital_signs", v, v.measured_at, "Constantes"))
    for e in m.ExamResult.objects.filter(patient=patient)[:limit]:
        events.append(_event("exam_result", e, e.created_at, e.name))
    for p in m.Prescription.objects.filter(patient=patient)[:limit]:
        events.append(_event("prescription", p, p.created_at, p.medication))
    for i in m.CareInstruction.objects.filter(patient=patient)[:limit]:
        events.append(_event("care_instruction", i, i.created_at, i.title))
    for p in m.Pregnancy.objects.filter(patient=patient)[:limit]:
        events.append(_event("pregnancy", p, p.created_at, "Grossesse", state=p.state))
    for r in m.Referral.objects.filter(patient=patient)[:limit]:
        events.append(_event("referral", r, r.created_at, r.get_decision_display(), state=r.state))
    for a in Alert.objects.filter(patient=patient)[:limit]:
        events.append(_event("alert", a, a.created_at, a.title, severity=a.severity, state=a.state))
    for r in Request.objects.filter(patient=patient).exclude(status="draft")[:limit]:
        events.append(
            _event("teleexpertise_request", r, r.submitted_at or r.created_at, r.get_mode_display())
        )
    for o in Opinion.objects.filter(request__patient=patient)[:limit]:
        events.append(
            _event(
                "specialist_opinion",
                o,
                o.created_at,
                o.get_recommendation_display(),
                request_id=str(o.request_id),
            )
        )
    for d in Document.objects.filter(patient=patient)[:limit]:
        events.append(_event("document", d, d.created_at, d.title))
    for s in m.PatientSelfReport.objects.filter(patient=patient)[:limit]:
        events.append(_event("self_report", s, s.created_at, s.get_category_display()))
    events.sort(key=lambda e: e["occurred_at"], reverse=True)
    return events[:limit]
