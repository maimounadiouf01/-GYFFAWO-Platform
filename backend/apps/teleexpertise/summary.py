"""Génération du résumé clinique structuré (cahier des charges §5.4).

Compilation DÉTERMINISTE des données du dossier (aucune IA, aucune interprétation).
Minimisation : ni nom, ni téléphone, ni localité — le spécialiste identifie le
dossier par son numéro et accède au dossier complet après acceptation.
La sage-femme relit, complète, modifie et VALIDE ce résumé avant transmission.
"""

import json

from django.core.serializers.json import DjangoJSONEncoder
from django.utils import timezone

from apps.care.selectors import record_overview

SUMMARY_FORMAT = "gyffawo.clinical_summary.v1"


def build(patient, *, reason: str, question: str) -> dict:
    overview = record_overview(patient)
    identity = overview.pop("patient")
    summary = {
        "format": SUMMARY_FORMAT,
        "generated_at": timezone.now(),
        "patient": {
            "record_number": identity["record_number"],
            "age_years": identity["age_years"],
        },
        "reason": reason,
        "question": question,
        "medical_profile": overview["medical_profile"],
        "pregnancy": overview["ongoing_pregnancy"],
        "antecedents": overview["antecedents"],
        "vital_signs": overview["latest_vital_signs"],
        "recent_consultations": overview["recent_consultations"],
        "exams": overview["recent_exams"],
        "treatments": overview["active_prescriptions"],
        "alerts": overview["open_alerts"],
        # Réservé : informations relevées par l'assistant IA (quand il existera).
        "ai_findings": [],
        "requester_notes": "",
    }
    # Normalisation JSON (dates, décimaux) pour stockage et transmission.
    return json.loads(json.dumps(summary, cls=DjangoJSONEncoder))
