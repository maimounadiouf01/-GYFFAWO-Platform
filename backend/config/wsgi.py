import os

from django.core.wsgi import get_wsgi_application

# Par sécurité, le défaut est la configuration de production.
os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings.prod")
application = get_wsgi_application()
