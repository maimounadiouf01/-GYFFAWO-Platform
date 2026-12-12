# syntax=docker/dockerfile:1
FROM python:3.12-slim AS base

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

# Utilisateur non-root (UID 1000 : compatible avec le bind-mount en développement Linux).
RUN groupadd --system --gid 1000 app \
 && useradd --system --uid 1000 --gid app --home-dir /app --shell /usr/sbin/nologin app \
 && mkdir -p /var/lib/gyffawo/private && chown app:app /var/lib/gyffawo/private

WORKDIR /app
COPY requirements/ requirements/


# ---- Développement : outils de test + rechargement automatique ----
FROM base AS dev
RUN pip install -r requirements/dev.txt
COPY --chown=app:app . .
USER app
EXPOSE 8000
CMD ["python", "manage.py", "runserver", "0.0.0.0:8000"]


# ---- Production : image minimale, sans outils de test ----
FROM base AS prod
RUN pip install -r requirements/prod.txt
COPY --chown=app:app . .
# collectstatic ne se connecte pas à la base ; valeurs factices valables au build uniquement.
RUN DJANGO_SETTINGS_MODULE=config.settings.prod DJANGO_SECRET_KEY=build-only \
    DATABASE_URL=postgres://u:p@localhost/db DJANGO_ALLOWED_HOSTS=localhost \
    python manage.py collectstatic --noinput
USER app
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD python -c "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8000/api/v1/health/', timeout=3).status==200 else 1)"
CMD ["gunicorn", "config.wsgi:application", "--bind", "0.0.0.0:8000", "--workers", "3", "--timeout", "60", "--access-logfile", "-"]
