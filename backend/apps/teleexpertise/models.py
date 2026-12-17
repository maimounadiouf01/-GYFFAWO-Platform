"""Téléexpertise (asynchrone) et téléassistance (synchrone, vidéo à intégrer).

Parcours (cahier des charges §5.3-5.4) :
brouillon → résumé clinique généré puis RELU / VALIDÉ par la sage-femme → soumise →
acceptée par un gynécologue → (compléments demandés ↔ fournis) → avis rendu →
clôturée avec la décision finale de la sage-femme. Tout est horodaté et tracé.
"""

from django.conf import settings
from django.db import models

from apps.core.models import SyncedModel, UUIDModel


class TeleexpertiseRequest(SyncedModel):
    class Mode(models.TextChoices):
        TELEEXPERTISE = "teleexpertise", "Téléexpertise (avis différé)"
        TELEASSISTANCE = "teleassistance", "Téléassistance (temps réel)"

    class Priority(models.TextChoices):
        # Échelle provisoire, à valider avec les spécialistes (délais cibles associés).
        ROUTINE = "routine", "Normale"
        URGENT = "urgent", "Urgente"
        EMERGENCY = "emergency", "Très urgente"

    class Status(models.TextChoices):
        DRAFT = "draft", "Brouillon"
        SUBMITTED = "submitted", "Soumise"
        ACCEPTED = "accepted", "Prise en charge par un spécialiste"
        INFO_REQUESTED = "info_requested", "Compléments demandés"
        ANSWERED = "answered", "Avis rendu"
        CLOSED = "closed", "Clôturée"
        CANCELLED = "cancelled", "Annulée"

    patient = models.ForeignKey("patients.Patient", on_delete=models.PROTECT, related_name="+")
    consultation = models.ForeignKey(
        "care.Consultation", on_delete=models.PROTECT, null=True, blank=True, related_name="+"
    )
    requester = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+"
    )
    requester_structure = models.ForeignKey(
        "structures.Structure", on_delete=models.PROTECT, related_name="+"
    )
    specialist = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, null=True, blank=True, related_name="+"
    )
    mode = models.CharField(max_length=20, choices=Mode.choices, default=Mode.TELEEXPERTISE)
    priority = models.CharField(max_length=10, choices=Priority.choices, default=Priority.ROUTINE)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.DRAFT)
    reason = models.TextField("motif de la demande")
    question = models.TextField("question au spécialiste")
    clinical_summary = models.JSONField(default=dict, blank=True)
    summary_generated_at = models.DateTimeField(null=True, blank=True)
    summary_validated_at = models.DateTimeField(null=True, blank=True)
    summary_validated_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, null=True, blank=True, related_name="+"
    )
    attachments = models.ManyToManyField("documents.Document", blank=True, related_name="+")
    # Téléassistance : lien de session vidéo (à fournir par l'intégration Jitsi, phase 4).
    session_url = models.URLField(blank=True)
    session_scheduled_at = models.DateTimeField(null=True, blank=True)
    final_decision = models.TextField("décision finale de la sage-femme", blank=True)
    submitted_at = models.DateTimeField(null=True, blank=True)
    accepted_at = models.DateTimeField(null=True, blank=True)
    answered_at = models.DateTimeField(null=True, blank=True)
    closed_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [models.Index(fields=["status", "priority"])]


class TeleexpertiseMessage(UUIDModel):
    """Échange horodaté au sein d'une demande. Non modifiable."""

    class Kind(models.TextChoices):
        MESSAGE = "message", "Message"
        INFO_REQUEST = "info_request", "Demande de compléments (spécialiste)"
        INFO_RESPONSE = "info_response", "Compléments fournis (demandeur)"

    request = models.ForeignKey(
        TeleexpertiseRequest, on_delete=models.PROTECT, related_name="messages"
    )
    author = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")
    kind = models.CharField(max_length=20, choices=Kind.choices, default=Kind.MESSAGE)
    body = models.TextField(blank=True)
    document = models.ForeignKey(
        "documents.Document", on_delete=models.PROTECT, null=True, blank=True, related_name="+"
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["created_at"]


class SpecialistOpinion(UUIDModel):
    """Avis du gynécologue-obstétricien. Intégré au dossier (chronologie). Non modifiable."""

    class Recommendation(models.TextChoices):
        CONDUCT = "conduct", "Conduite à tenir proposée"
        MONITORING = "monitoring", "Surveillance particulière"
        REFERRAL = "referral", "Référence vers une structure adaptée"
        TELEASSISTANCE = "teleassistance", "Passage en téléassistance"
        OTHER = "other", "Autre"

    request = models.ForeignKey(
        TeleexpertiseRequest, on_delete=models.PROTECT, related_name="opinions"
    )
    specialist = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+"
    )
    opinion = models.TextField("avis")
    recommendation = models.CharField(max_length=20, choices=Recommendation.choices)
    recommended_structure = models.ForeignKey(
        "structures.Structure", on_delete=models.PROTECT, null=True, blank=True, related_name="+"
    )
    audio = models.ForeignKey(
        "documents.Document", on_delete=models.PROTECT, null=True, blank=True, related_name="+"
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["created_at"]
