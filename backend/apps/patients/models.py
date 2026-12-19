from django.conf import settings
from django.db import models
from django.utils import timezone

from apps.core.models import SyncedModel, TimestampedModel, UUIDModel


class Patient(SyncedModel):
    """Profil ADMINISTRATIF d'une patiente (identité, contact, rattachement).

    Le contenu clinique (antécédents, grossesses, consultations...) vit dans le
    module `care`, relié à cette table : profil administratif et dossier médical
    sont distincts. Le compte en ligne de la patiente (`user`) est optionnel et
    relié uniquement via un code remis par un soignant.
    """

    structure = models.ForeignKey(
        "structures.Structure", on_delete=models.PROTECT, related_name="patients"
    )
    record_number = models.CharField("n° de dossier", max_length=50)
    first_name = models.CharField("prénom", max_length=100)
    last_name = models.CharField("nom", max_length=100)
    birth_date = models.DateField("date de naissance", null=True, blank=True)
    phone = models.CharField("téléphone", max_length=30, blank=True)
    locality = models.CharField("localité / village", max_length=150, blank=True)
    emergency_contact_name = models.CharField("personne à prévenir", max_length=150, blank=True)
    emergency_contact_phone = models.CharField(
        "téléphone de la personne à prévenir", max_length=30, blank=True
    )
    user = models.OneToOneField(
        settings.AUTH_USER_MODEL,
        verbose_name="compte patiente",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="patient_record",
    )
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+"
    )

    class Meta:
        ordering = ["last_name", "first_name"]
        constraints = [
            models.UniqueConstraint(
                fields=["structure", "record_number"], name="uniq_patient_record_per_structure"
            )
        ]

    def __str__(self) -> str:
        return f"{self.record_number}"

    def save(self, *args, **kwargs):
        # N° de dossier attribué par le serveur à la création (jamais par le client), puis
        # permanent : il ne change ni à la modification, ni si la patiente est suivie
        # ailleurs (le préfixe garde la trace de la structure d'origine).
        if self._state.adding and not self.record_number and self.structure_id:
            from apps.structures.models import allocate_record_number

            self.record_number = allocate_record_number(self.structure_id)
        super().save(*args, **kwargs)


class PatientLinkCode(UUIDModel):
    """Code à usage unique remis par un soignant pour relier le compte d'une
    patiente à son dossier. Seule l'empreinte (HMAC) est stockée."""

    patient = models.ForeignKey(Patient, on_delete=models.CASCADE, related_name="link_codes")
    code_hash = models.CharField(max_length=64, unique=True)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+"
    )
    created_at = models.DateTimeField(auto_now_add=True)
    expires_at = models.DateTimeField()
    used_at = models.DateTimeField(null=True, blank=True)


class Consent(UUIDModel):
    """Consentement recueilli auprès de la patiente. Historique en ajout seul :
    le dernier enregistrement par type fait foi (un retrait = nouvel enregistrement)."""

    class Kind(models.TextChoices):
        CARE_DATA = "care_data", "Traitement des données de suivi"
        TELEEXPERTISE = "teleexpertise", "Partage avec un spécialiste (téléexpertise)"
        PATIENT_PORTAL = "patient_portal", "Accès en ligne au dossier par la patiente"

    class Method(models.TextChoices):
        ORAL = "oral", "Oral (recueilli par le soignant)"
        WRITTEN = "written", "Écrit / signé"
        ONLINE = "online", "En ligne (par la patiente)"

    patient = models.ForeignKey(Patient, on_delete=models.PROTECT, related_name="consents")
    kind = models.CharField(max_length=30, choices=Kind.choices)
    granted = models.BooleanField()
    method = models.CharField(max_length=20, choices=Method.choices)
    notes = models.CharField(max_length=500, blank=True)
    recorded_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+"
    )
    recorded_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-recorded_at"]


class EmergencyAccess(UUIDModel, TimestampedModel):
    """Accès exceptionnel (« bris de glace ») d'un super-administrateur à un dossier.

    Justifié, limité dans le temps, en LECTURE SEULE, journalisé et notifié aux
    administrateurs de la structure de la patiente.
    """

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="emergency_accesses"
    )
    patient = models.ForeignKey(Patient, on_delete=models.PROTECT, related_name="+")
    justification = models.TextField()
    expires_at = models.DateTimeField()
    revoked_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at"]

    @property
    def is_active(self) -> bool:
        return self.revoked_at is None and self.expires_at > timezone.now()
