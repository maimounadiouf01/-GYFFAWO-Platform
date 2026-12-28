"""Paramètres communs à tous les environnements.

Toute valeur sensible vient de l'environnement (jamais du code).
"""

from datetime import timedelta
from pathlib import Path

import environ

BASE_DIR = Path(__file__).resolve().parent.parent.parent  # .../backend
REPO_ROOT = BASE_DIR.parent

env = environ.Env()
# Lecture optionnelle du .env à la racine du dépôt (les variables déjà définies priment).
if (REPO_ROOT / ".env").exists():
    environ.Env.read_env(REPO_ROOT / ".env")

SECRET_KEY = env("DJANGO_SECRET_KEY")
DEBUG = env.bool("DJANGO_DEBUG", default=False)
ALLOWED_HOSTS = env.list("DJANGO_ALLOWED_HOSTS", default=[])
APP_VERSION = env("APP_VERSION", default="0.1.0")

INSTALLED_APPS = [
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    # Tiers
    "rest_framework",
    "rest_framework_simplejwt.token_blacklist",
    "drf_spectacular",
    "corsheaders",
    # Modules GYFFAWO
    "apps.core",
    "apps.accounts",
    "apps.structures",
    "apps.patients",
    "apps.care",
    "apps.alerts",
    "apps.documents",
    "apps.teleexpertise",
    "apps.appointments",
    "apps.notifications",
    "apps.messaging",
    "apps.portal",
    "apps.sync",
    "apps.dashboard",
    "apps.audit",
]

AUTH_USER_MODEL = "accounts.User"

MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "whitenoise.middleware.WhiteNoiseMiddleware",
    "corsheaders.middleware.CorsMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]

ROOT_URLCONF = "config.urls"
WSGI_APPLICATION = "config.wsgi.application"

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [],
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ],
        },
    },
]

# --- Base de données ---------------------------------------------------------
# NB : pas d'ATOMIC_REQUESTS. DRF annule la transaction quand une exception API
# est gérée (403, 400...), ce qui effacerait les entrées d'audit des accès refusés.
# Les écritures multi-tables utilisent explicitement transaction.atomic().
DATABASES = {"default": env.db_url("DATABASE_URL")}
DATABASES["default"]["CONN_MAX_AGE"] = 60
DATABASES["default"]["CONN_HEALTH_CHECKS"] = True
DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

# --- Mots de passe -----------------------------------------------------------
PASSWORD_HASHERS = [
    "django.contrib.auth.hashers.Argon2PasswordHasher",
    "django.contrib.auth.hashers.PBKDF2PasswordHasher",
]
AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator"},
    {
        "NAME": "django.contrib.auth.password_validation.MinimumLengthValidator",
        "OPTIONS": {"min_length": 10},
    },
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
    {"NAME": "django.contrib.auth.password_validation.NumericPasswordValidator"},
]

# --- Internationalisation ----------------------------------------------------
LANGUAGE_CODE = "fr-fr"
TIME_ZONE = "Africa/Dakar"
USE_I18N = True
USE_TZ = True

# --- Fichiers ----------------------------------------------------------------
STATIC_URL = "static/"
STATIC_ROOT = BASE_DIR / "staticfiles"
STORAGES = {
    "default": {"BACKEND": "django.core.files.storage.FileSystemStorage"},
    "staticfiles": {"BACKEND": "whitenoise.storage.CompressedStaticFilesStorage"},
}
# Documents médicaux : stockage PRIVÉ, jamais servi par une URL publique
# (pas de MEDIA_URL). Servis uniquement par une vue authentifiée + auditée.
PRIVATE_FILES_ROOT = Path(env("PRIVATE_FILES_ROOT", default=str(BASE_DIR / "private_files")))

# Taille maximale d'un document médical téléversé (octets).
DOCUMENT_MAX_BYTES = env.int("DOCUMENT_MAX_BYTES", default=10 * 1024 * 1024)

# --- Cache -------------------------------------------------------------------
# Cache en base PostgreSQL (table créée par la migration core.0001) : partagé
# entre les processus gunicorn, indispensable pour que la limitation de débit
# soit effective, sans ajouter Redis au MVP.
CACHES = {
    "default": {
        "BACKEND": "django.core.cache.backends.db.DatabaseCache",
        "LOCATION": "gyffawo_cache",
    }
}

# --- API ---------------------------------------------------------------------
REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": ["rest_framework_simplejwt.authentication.JWTAuthentication"],
    "DEFAULT_PERMISSION_CLASSES": ["rest_framework.permissions.IsAuthenticated"],
    "DEFAULT_RENDERER_CLASSES": ["rest_framework.renderers.JSONRenderer"],
    "DEFAULT_PARSER_CLASSES": [
        "rest_framework.parsers.JSONParser",
        "rest_framework.parsers.MultiPartParser",
        "rest_framework.parsers.FormParser",
    ],
    "DEFAULT_PAGINATION_CLASS": "apps.core.pagination.DefaultPagination",
    "PAGE_SIZE": 25,
    "DEFAULT_SCHEMA_CLASS": "drf_spectacular.openapi.AutoSchema",
    "EXCEPTION_HANDLER": "apps.core.exceptions.api_exception_handler",
    "DEFAULT_THROTTLE_CLASSES": [
        "rest_framework.throttling.AnonRateThrottle",
        "rest_framework.throttling.UserRateThrottle",
    ],
    "DEFAULT_THROTTLE_RATES": {
        "anon": "60/min",
        "user": "300/min",
        "login": "10/min",
        "register": "20/hour",
        "link_code": "10/hour",
    },
}

SIMPLE_JWT = {
    # Accès court (limite l'impact d'un vol de jeton) ; refresh plus long pour
    # tolérer les connexions intermittentes sur le terrain.
    "ACCESS_TOKEN_LIFETIME": timedelta(minutes=env.int("JWT_ACCESS_MINUTES", default=15)),
    "REFRESH_TOKEN_LIFETIME": timedelta(days=env.int("JWT_REFRESH_DAYS", default=7)),
    "ROTATE_REFRESH_TOKENS": True,
    "BLACKLIST_AFTER_ROTATION": True,
    "UPDATE_LAST_LOGIN": True,
    "AUTH_HEADER_TYPES": ("Bearer",),
    # Un changement de mot de passe invalide immédiatement les jetons d'accès émis.
    "CHECK_REVOKE_TOKEN": True,
}

# Le jeton de renouvellement (refresh) est placé dans un cookie HttpOnly : il
# n'est jamais lisible par JavaScript (protection contre le vol par XSS).
JWT_REFRESH_COOKIE_NAME = "gyffawo_refresh"
JWT_REFRESH_COOKIE_PATH = "/api/v1/auth/"
JWT_REFRESH_COOKIE_SECURE = env.bool("JWT_REFRESH_COOKIE_SECURE", default=True)
JWT_REFRESH_COOKIE_SAMESITE = env("JWT_REFRESH_COOKIE_SAMESITE", default="Lax")
# Renvoi du refresh dans le corps JSON : réservé à un futur client mobile natif.
JWT_REFRESH_IN_BODY = env.bool("JWT_REFRESH_IN_BODY", default=False)

# --- Règles de fonctionnement GYFFAWO (non cliniques, paramétrables) ---------
# Verrouillage d'un compte après N échecs de connexion consécutifs.
LOGIN_MAX_FAILURES = env.int("LOGIN_MAX_FAILURES", default=5)
LOGIN_LOCKOUT_MINUTES = env.int("LOGIN_LOCKOUT_MINUTES", default=15)
# Inscription autonome des patientes.
PATIENT_SELF_REGISTRATION = env.bool("PATIENT_SELF_REGISTRATION", default=True)
# Durée de validité du code remis à une patiente pour relier son compte à son dossier.
PATIENT_LINK_CODE_TTL_HOURS = env.int("PATIENT_LINK_CODE_TTL_HOURS", default=72)
# Accès exceptionnel (« bris de glace ») du super-administrateur : durée maximale.
EMERGENCY_ACCESS_MAX_MINUTES = env.int("EMERGENCY_ACCESS_MAX_MINUTES", default=60)
# Rôles autorisés à enregistrer une prescription.
# Décision du chef de projet (17/12/2026) : sages-femmes et infirmier·ères.
PRESCRIBER_ROLES = env.list("PRESCRIBER_ROLES", default=["sage_femme", "infirmier"])
# Durée pendant laquelle le gynécologue garde l'accès au dossier après la clôture
# d'une téléexpertise. Décision du chef de projet (17/12/2026) : 30 jours.
# Au-delà, une nouvelle demande (éventuellement adressée au même spécialiste) le rouvre.
TELEEXPERTISE_ACCESS_AFTER_CLOSE_DAYS = env.int("TELEEXPERTISE_ACCESS_AFTER_CLOSE_DAYS", default=30)
# Exiger un consentement enregistré avant toute demande de téléexpertise.
# Décision du chef de projet (17/12/2026) : non exigé (l'indication relève du soignant) ;
# à rediscuter après la présentation.
TELEEXPERTISE_REQUIRES_CONSENT = env.bool("TELEEXPERTISE_REQUIRES_CONSENT", default=False)
# Téléassistance vidéo (JaaS / 8x8). Vides : vidéo indisponible, signalée comme telle.
# JAAS_API_KEY_ID : identifiant « vpaas-magic-cookie-…/clé » de la console JaaS ;
# JAAS_PRIVATE_KEY : clé privée RSA (PEM) associée, sauts de ligne éventuellement écrits « \n ».
JAAS_APP_ID = env("JAAS_APP_ID", default="")
JAAS_API_KEY_ID = env("JAAS_API_KEY_ID", default="")
JAAS_PRIVATE_KEY = env("JAAS_PRIVATE_KEY", default="")
# Durée de validité d'un jeton d'entrée en séance (minutes).
JAAS_TOKEN_TTL_MINUTES = env.int("JAAS_TOKEN_TTL_MINUTES", default=120)
# Ouverture de la salle avant l'heure prévue (minutes).
TELEASSISTANCE_JOIN_EARLY_MINUTES = env.int("TELEASSISTANCE_JOIN_EARLY_MINUTES", default=30)
# Synchronisation : délai de stabilisation (s) avant qu'un changement soit
# servi par /sync/pull/, et volumes maximums par appel.
SYNC_SETTLE_SECONDS = env.int("SYNC_SETTLE_SECONDS", default=5)
SYNC_PULL_MAX = env.int("SYNC_PULL_MAX", default=500)
SYNC_PUSH_MAX = env.int("SYNC_PUSH_MAX", default=100)
# Nombre de reverse proxies de confiance devant l'application (X-Forwarded-For).
TRUSTED_PROXY_COUNT = env.int("TRUSTED_PROXY_COUNT", default=0)

SPECTACULAR_SETTINGS = {
    "TITLE": "GYFFAWO API",
    "DESCRIPTION": "API de la plateforme d'assistance gynécologique GYFFAWO.",
    "VERSION": APP_VERSION,
    "SERVE_INCLUDE_SCHEMA": False,
    "COMPONENT_SPLIT_REQUEST": True,
    "SCHEMA_PATH_PREFIX": r"/api/v1",
    # Noms explicites des énumérations partagées par plusieurs ressources.
    "ENUM_NAME_OVERRIDES": {
        "EntryStatusEnum": "apps.core.models.EntryStatus",
        "ConsultationStatusEnum": "apps.care.models.Consultation.Status",
        "TeleexpertiseStatusEnum": "apps.teleexpertise.models.TeleexpertiseRequest.Status",
        "AppointmentStatusEnum": "apps.appointments.models.Appointment.Status",
        "AntecedentCategoryEnum": "apps.care.models.Antecedent.Category",
        "ExamCategoryEnum": "apps.care.models.ExamResult.Category",
        "DocumentCategoryEnum": "apps.documents.models.Document.Category",
        "SelfReportCategoryEnum": "apps.care.models.PatientSelfReport.Category",
    },
}

CORS_ALLOWED_ORIGINS = env.list("CORS_ALLOWED_ORIGINS", default=[])
CORS_ALLOW_CREDENTIALS = True  # nécessaire au cookie de refresh

# URL de l'interface d'administration Django (configurable pour ne pas utiliser /admin/).
# L'admin Django n'expose JAMAIS les modèles médicaux (voir docs/02-architecture.md).
ADMIN_URL = env("DJANGO_ADMIN_URL", default="admin/")

# --- Journalisation ----------------------------------------------------------
LOGGING = {
    "version": 1,
    "disable_existing_loggers": False,
    "formatters": {"json": {"()": "apps.core.logging.JsonFormatter"}},
    "handlers": {"console": {"class": "logging.StreamHandler", "formatter": "json"}},
    "root": {"handlers": ["console"], "level": env("LOG_LEVEL", default="INFO")},
    "loggers": {"django.db.backends": {"level": "WARNING"}},
}
