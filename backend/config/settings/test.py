import os

os.environ.setdefault("DJANGO_SECRET_KEY", "test-only-secret-key-not-for-real-use")
os.environ.setdefault("DATABASE_URL", "postgres://gyffawo:dev_only_password@localhost:5432/gyffawo")

from .base import *  # noqa: E402, F403

DEBUG = False
ALLOWED_HOSTS = ["testserver", "localhost"]
PASSWORD_HASHERS = ["django.contrib.auth.hashers.MD5PasswordHasher"]  # rapidité des tests
REST_FRAMEWORK = {  # noqa: F405
    **REST_FRAMEWORK,  # noqa: F405
    "DEFAULT_THROTTLE_RATES": {"anon": "10000/min", "user": "10000/min", "login": "10000/min"},
}
