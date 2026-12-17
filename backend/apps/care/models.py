"""Dossier médical et suivi prénatal (carnet numérique).

IMPORTANT — Aucune règle clinique n'est codée ici : pas de seuil, pas de score,
pas de calcul de terme ni de niveau de risque. Ces modèles STRUCTURENT la saisie
du professionnel. Les formulaires cliniques définitifs, les listes de valeurs et
les seuils d'alerte doivent être validés par les spécialistes compétents ; les
champs libres et `extra` permettent d'intégrer ces décisions sans casser l'API.
"""

from django.conf import settings
from django.core.validators import MinValueValidator
from django.db import models
from django.db.models import Q

from apps.core.models import ClinicalEntry, EntryStatus, SyncedModel

POSITIVE = [MinValueValidator(0)]


class MedicalProfile(ClinicalEntry):
    """Informations médicales de base (une par patiente)."""

    class BloodGroup(models.TextChoices):
        A = "A", "A"
        B = "B", "B"
        AB = "AB", "AB"
        O = "O", "O"  # noqa: E741
        UNKNOWN = "unknown", "Inconnu"

    class Rhesus(models.TextChoices):
        POSITIVE = "positive", "Positif"
        NEGATIVE = "negative", "Négatif"
        UNKNOWN = "unknown", "Inconnu"

    blood_group = models.CharField(max_length=10, choices=BloodGroup.choices, default="unknown")
    rhesus = models.CharField(max_length=10, choices=Rhesus.choices, default="unknown")
    allergies = models.TextField(blank=True)
    chronic_conditions = models.TextField("pathologies chroniques", blank=True)
    notes = models.TextField(blank=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["patient"],
                condition=Q(status=EntryStatus.ACTIVE),
                name="uniq_active_medical_profile",
            )
        ]


class Antecedent(ClinicalEntry):
    """Antécédent médical, chirurgical, gynécologique, obstétrical, familial ou allergie."""

    class Category(models.TextChoices):
        MEDICAL = "medical", "Médical"
        SURGICAL = "surgical", "Chirurgical"
        GYNECOLOGICAL = "gynecological", "Gynécologique"
        OBSTETRICAL = "obstetrical", "Obstétrical"
        FAMILY = "family", "Familial"
        ALLERGY = "allergy", "Allergie"
        OTHER = "other", "Autre"

    category = models.CharField(max_length=20, choices=Category.choices)
    label = models.CharField("intitulé", max_length=200)
    details = models.TextField(blank=True)
    onset_date = models.DateField("date (approx.)", null=True, blank=True)
    extra = models.JSONField(default=dict, blank=True)

    class Meta:
        ordering = ["category", "-onset_date"]


class Pregnancy(ClinicalEntry):
    """Grossesse. Les dates sont SAISIES par le professionnel (aucun calcul automatique)."""

    class State(models.TextChoices):
        ONGOING = "ongoing", "En cours"
        ENDED = "ended", "Terminée"

    state = models.CharField(max_length=10, choices=State.choices, default=State.ONGOING)
    last_menstrual_period = models.DateField("date des dernières règles", null=True, blank=True)
    estimated_due_date = models.DateField("date prévue d'accouchement", null=True, blank=True)
    gravidity = models.PositiveSmallIntegerField("gestité", null=True, blank=True)
    parity = models.PositiveSmallIntegerField("parité", null=True, blank=True)
    end_date = models.DateField(null=True, blank=True)
    outcome = models.TextField("issue", blank=True)
    notes = models.TextField(blank=True)
    extra = models.JSONField(default=dict, blank=True)

    class Meta:
        ordering = ["-created_at"]
        constraints = [
            models.UniqueConstraint(
                fields=["patient"],
                condition=Q(state="ongoing", status=EntryStatus.ACTIVE),
                name="uniq_ongoing_pregnancy",
            )
        ]


class Consultation(ClinicalEntry):
    """Consultation. Brouillon modifiable → validée (verrouillée). Une erreur se
    corrige par annulation tracée et nouvelle consultation, jamais par réécriture."""

    class Status(models.TextChoices):
        DRAFT = "draft", "Brouillon"
        VALIDATED = "validated", "Validée"
        ENTERED_IN_ERROR = "entered_in_error", "Saisie erronée (annulée)"

    class Kind(models.TextChoices):
        PRENATAL = "prenatal", "Consultation prénatale"
        GYNECOLOGICAL = "gynecological", "Consultation gynécologique"
        POSTNATAL = "postnatal", "Consultation postnatale"
        OTHER = "other", "Autre"

    status = models.CharField(max_length=20, choices=Status.choices, default=Status.DRAFT)
    kind = models.CharField(max_length=20, choices=Kind.choices, default=Kind.PRENATAL)
    pregnancy = models.ForeignKey(
        Pregnancy, on_delete=models.PROTECT, null=True, blank=True, related_name="consultations"
    )
    structure = models.ForeignKey(
        "structures.Structure", on_delete=models.PROTECT, related_name="+"
    )
    occurred_at = models.DateTimeField("date de la consultation")
    reason = models.TextField("motif", blank=True)
    history = models.TextField("anamnèse / interrogatoire", blank=True)
    symptoms = models.TextField("symptômes rapportés", blank=True)
    examination = models.TextField("examen clinique / observations", blank=True)
    assessment = models.TextField("évaluation du professionnel", blank=True)
    plan = models.TextField("conduite à tenir", blank=True)
    extra = models.JSONField(
        default=dict, blank=True, help_text="Champs du formulaire validé par les spécialistes."
    )
    # Partage avec la patiente : seule cette synthèse lui est montrée (jamais les observations).
    shared_with_patient = models.BooleanField(default=False)
    patient_summary = models.TextField("synthèse destinée à la patiente", blank=True)
    validated_at = models.DateTimeField(null=True, blank=True)
    validated_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, null=True, blank=True, related_name="+"
    )

    class Meta:
        ordering = ["-occurred_at"]


class VitalSigns(ClinicalEntry):
    """Constantes et paramètres mesurés. Aucune interprétation automatique."""

    consultation = models.ForeignKey(
        Consultation, on_delete=models.PROTECT, null=True, blank=True, related_name="vital_signs"
    )
    measured_at = models.DateTimeField()
    systolic_bp = models.PositiveSmallIntegerField("PA systolique (mmHg)", null=True, blank=True)
    diastolic_bp = models.PositiveSmallIntegerField("PA diastolique (mmHg)", null=True, blank=True)
    pulse = models.PositiveSmallIntegerField("pouls (bpm)", null=True, blank=True)
    temperature_c = models.DecimalField(
        "température (°C)", max_digits=4, decimal_places=1, null=True, blank=True,
        validators=POSITIVE,
    )  # fmt: skip
    weight_kg = models.DecimalField(
        "poids (kg)", max_digits=5, decimal_places=1, null=True, blank=True, validators=POSITIVE
    )
    height_cm = models.DecimalField(
        "taille (cm)", max_digits=4, decimal_places=1, null=True, blank=True, validators=POSITIVE
    )
    fundal_height_cm = models.DecimalField(
        "hauteur utérine (cm)", max_digits=4, decimal_places=1, null=True, blank=True,
        validators=POSITIVE,
    )  # fmt: skip
    fetal_heart_rate = models.PositiveSmallIntegerField("BCF (bpm)", null=True, blank=True)
    notes = models.TextField(blank=True)
    extra = models.JSONField(default=dict, blank=True)

    class Meta:
        ordering = ["-measured_at"]
        verbose_name_plural = "vital signs"


class ExamResult(ClinicalEntry):
    """Examen (biologie, imagerie...) et son résultat tel que rapporté."""

    class Category(models.TextChoices):
        BIOLOGY = "biology", "Biologie"
        IMAGING = "imaging", "Imagerie / échographie"
        RAPID_TEST = "rapid_test", "Test rapide"
        OTHER = "other", "Autre"

    consultation = models.ForeignKey(
        Consultation, on_delete=models.PROTECT, null=True, blank=True, related_name="exams"
    )
    category = models.CharField(max_length=20, choices=Category.choices)
    name = models.CharField("examen", max_length=200)
    performed_on = models.DateField(null=True, blank=True)
    result = models.TextField(blank=True)
    document = models.ForeignKey(
        "documents.Document", on_delete=models.PROTECT, null=True, blank=True, related_name="+"
    )

    class Meta:
        ordering = ["-performed_on", "-created_at"]


class Prescription(ClinicalEntry):
    """Traitement / prescription saisi par un professionnel habilité (PRESCRIBER_ROLES)."""

    consultation = models.ForeignKey(
        Consultation, on_delete=models.PROTECT, null=True, blank=True, related_name="prescriptions"
    )
    medication = models.CharField("produit", max_length=200)
    dosage = models.CharField("posologie", max_length=200, blank=True)
    frequency = models.CharField(max_length=100, blank=True)
    duration = models.CharField("durée", max_length=100, blank=True)
    instructions = models.TextField(blank=True)
    stopped_at = models.DateField(null=True, blank=True)
    # Visible dans l'espace patiente uniquement si le soignant la partage explicitement.
    shared_with_patient = models.BooleanField("partagée avec la patiente", default=False)

    class Meta:
        ordering = ["-created_at"]


class CareInstruction(ClinicalEntry):
    """Consigne / recommandation VALIDÉE par le professionnel et destinée à la patiente."""

    consultation = models.ForeignKey(
        Consultation, on_delete=models.PROTECT, null=True, blank=True, related_name="instructions"
    )
    title = models.CharField(max_length=200)
    content = models.TextField()
    visible_to_patient = models.BooleanField(default=True)

    class Meta:
        ordering = ["-created_at"]


class PatientSelfReport(SyncedModel):
    """Information déclarée PAR LA PATIENTE depuis son espace. Toujours distinguée
    des données cliniques ; un professionnel la consulte et l'acquitte."""

    class Category(models.TextChoices):
        SYMPTOM = "symptom", "Symptôme / gêne"
        MEASUREMENT = "measurement", "Mesure (poids...)"
        QUESTION = "question", "Question"
        INFORMATION = "information", "Information personnelle"

    patient = models.ForeignKey("patients.Patient", on_delete=models.PROTECT, related_name="+")
    submitted_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+"
    )
    category = models.CharField(max_length=20, choices=Category.choices)
    content = models.TextField(max_length=2000)
    reviewed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, null=True, blank=True, related_name="+"
    )
    reviewed_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at"]


class Referral(ClinicalEntry):
    """Décision d'orientation (cahier des charges §5.5) et, le cas échéant, référence
    vers une autre structure. La référence ENVOYÉE ouvre l'accès au dossier à la
    structure d'accueil (continuité des soins)."""

    class Decision(models.TextChoices):
        LOCAL_CARE = "local_care", "Prise en charge locale"
        ENHANCED_MONITORING = "enhanced_monitoring", "Surveillance renforcée"
        SCHEDULED_REVIEW = "scheduled_review", "Nouvel avis spécialisé programmé"
        REFERRAL = "referral", "Orientation vers une structure de niveau supérieur"
        EMERGENCY_REFERRAL = "emergency_referral", "Référence en urgence"

    class State(models.TextChoices):
        DECIDED = "decided", "Décidée"
        SENT = "sent", "Envoyée"
        RECEIVED = "received", "Reçue par la structure d'accueil"
        COMPLETED = "completed", "Terminée"
        CANCELLED = "cancelled", "Annulée"

    consultation = models.ForeignKey(
        Consultation, on_delete=models.PROTECT, null=True, blank=True, related_name="referrals"
    )
    teleexpertise_request = models.ForeignKey(
        "teleexpertise.TeleexpertiseRequest",
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="referrals",
    )
    decision = models.CharField(max_length=30, choices=Decision.choices)
    state = models.CharField(max_length=20, choices=State.choices, default=State.DECIDED)
    from_structure = models.ForeignKey(
        "structures.Structure", on_delete=models.PROTECT, related_name="referrals_out"
    )
    to_structure = models.ForeignKey(
        "structures.Structure",
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="referrals_in",
    )
    destination_label = models.CharField("destination hors plateforme", max_length=200, blank=True)
    reason = models.TextField("motif")
    notes = models.TextField(blank=True)
    sent_at = models.DateTimeField(null=True, blank=True)
    received_at = models.DateTimeField(null=True, blank=True)
    received_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, null=True, blank=True, related_name="+"
    )
    completed_at = models.DateTimeField(null=True, blank=True)

    TRANSFER_DECISIONS = ("referral", "emergency_referral")

    class Meta:
        ordering = ["-created_at"]
