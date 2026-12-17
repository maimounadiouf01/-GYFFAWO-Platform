"""Alertes et signes de danger.

Au MVP, une alerte est SIGNALÉE par un professionnel (source « manual »). Les
sources « protocol » (règles) et « ai_suggestion » sont réservées : elles ne seront
activées qu'avec des protocoles cliniques validés, versionnés (`protocol_version`)
et signés par des professionnels de santé. L'équipe technique n'invente aucun seuil.

L'échelle de sévérité ci-dessous est NEUTRE et provisoire : l'échelle définitive
des niveaux de risque doit être fixée par les spécialistes.
"""

from django.conf import settings
from django.db import models

from apps.core.models import ClinicalEntry


class MedicalAlert(ClinicalEntry):
    class Source(models.TextChoices):
        MANUAL = "manual", "Signalée par un professionnel"
        PROTOCOL = "protocol", "Règle d'un protocole validé (réservé)"
        AI_SUGGESTION = "ai_suggestion", "Suggestion de l'assistant IA (réservé)"

    class Severity(models.TextChoices):
        INFO = "info", "Information"
        WARNING = "warning", "Attention"
        CRITICAL = "critical", "Critique"

    class State(models.TextChoices):
        OPEN = "open", "Ouverte"
        ACKNOWLEDGED = "acknowledged", "Prise en compte"
        RESOLVED = "resolved", "Résolue"

    consultation = models.ForeignKey(
        "care.Consultation", on_delete=models.PROTECT, null=True, blank=True, related_name="alerts"
    )
    source = models.CharField(max_length=20, choices=Source.choices, default=Source.MANUAL)
    protocol_version = models.CharField(max_length=50, blank=True)
    severity = models.CharField(max_length=10, choices=Severity.choices)
    title = models.CharField(max_length=200)
    description = models.TextField(blank=True)
    state = models.CharField(max_length=15, choices=State.choices, default=State.OPEN)
    acknowledged_at = models.DateTimeField(null=True, blank=True)
    acknowledged_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, null=True, blank=True, related_name="+"
    )
    resolved_at = models.DateTimeField(null=True, blank=True)
    resolved_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, null=True, blank=True, related_name="+"
    )
    resolution_note = models.TextField(blank=True)

    class Meta:
        ordering = ["-created_at"]
