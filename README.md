# GYFFAWO Platform

Plateforme d'assistance gynécologique combinant **intelligence artificielle** et **télémédecine**, destinée aux sages-femmes et infirmiers des postes et centres de santé (zones à accès limité aux spécialistes, Sénégal), avec téléexpertise et téléassistance par des gynécologues-obstétriciens.

> ⚠️ **Avertissement clinique** : GYFFAWO est une aide à la décision. Elle ne pose aucun diagnostic autonome et ne remplace pas le jugement du professionnel de santé. Aucune règle clinique n'est implémentée tant qu'elle n'a pas été validée par des professionnels de santé compétents.

## État du projet

**Backend : fonctionnel et testé (135 tests).** Il couvre l'authentification (refresh en cookie HttpOnly), 6 rôles avec des politiques d'accès par dossier, l'espace patiente, le dossier médical complet (versionné, sans suppression, historisé), la téléexpertise, les rendez-vous, les documents, les alertes, les notifications, le journal d'audit immuable, le bris de glace, les statistiques agrégées et la synchronisation hors ligne côté serveur.
**Frontend : développé par l'équipe Frontend.** **Pas prêt pour un pilote** : voir [`docs/00-bilan-et-suivi.md`](docs/00-bilan-et-suivi.md).

| Document | |
|---|---|
| [Bilan et suivi](docs/00-bilan-et-suivi.md) | Réalisé, restant, décisions attendues |
| [Audit et conformité](docs/01-audit-et-conformite.md) | État des lieux, conformité au cahier des charges |
| [Architecture](docs/02-architecture.md) | Modules, rôles, profil patiente, dossier médical |
| [Déploiement](docs/03-deploiement.md) | Environnements et prérequis |
| [Hors ligne](docs/04-hors-ligne-synchronisation.md) | Synchronisation |
| [Guide Frontend](docs/05-guide-frontend.md) | Endpoints, authentification, erreurs |
| [Contrat OpenAPI](docs/api/openapi.yaml) | Référence de l'API |

## Stack

Django 5.2 LTS · Django REST Framework · SimpleJWT · drf-spectacular (OpenAPI) · PostgreSQL 16 · Docker Compose · pytest · ruff · GitHub Actions. Frontend cible : React + TypeScript + Tailwind CSS en PWA (développé par l'équipe Frontend).

## Démarrage rapide (Docker)

```bash
cp .env.example .env            # puis remplacer les valeurs "change-me"
                                # ports occupés ? définir POSTGRES_HOST_PORT / BACKEND_HOST_PORT
docker compose up --build
curl http://localhost:8000/api/v1/health/ready/
```

Créer un super-administrateur (ensuite : structures et comptes via l'API) :
```bash
docker compose exec backend python manage.py createsuperuser
```
Documentation interactive de l'API (développement) : http://localhost:8000/api/v1/docs/

## Démarrage sans Docker

```bash
cd backend
python -m venv .venv && source .venv/bin/activate
pip install -r requirements/dev.txt
export DJANGO_SECRET_KEY=... DATABASE_URL=postgres://user:pass@localhost:5432/gyffawo
python manage.py migrate
python manage.py runserver
```

## Tests et qualité

```bash
cd backend
pytest              # nécessite PostgreSQL (DATABASE_URL), le trigger d'audit est testé
ruff check . && ruff format --check .
python manage.py makemigrations --check --dry-run
python manage.py spectacular --validate --fail-on-warn --file ../docs/api/openapi.yaml   # à commiter si modifié
```

## Points d'accès (v1)

Base `/api/v1/` : `auth/`, `users/`, `structures/`, `patients/` (dont `{id}/record/` et `{id}/timeline/`), `care/*`, `alerts/`, `documents/`, `teleexpertise/requests/`, `appointments/`, `notifications/`, `portal/` (patiente), `sync/`, `ai/`, `dashboard/`, `audit/logs/`, `health/`.
Liste détaillée avec les rôles : [`docs/05-guide-frontend.md`](docs/05-guide-frontend.md).

## Structure

```
backend/   API Django (monolithe modulaire)  → apps/ : core, accounts, structures, patients, care, alerts, documents, teleexpertise, appointments, notifications, portal, sync, dashboard, audit
frontend/  React + TypeScript (à initialiser)
docs/      bilan, audit, architecture, déploiement, hors ligne, guide frontend, OpenAPI, ADR
```

## Sécurité

Ne jamais committer de secret ni de donnée réelle de patiente. Voir [`CONTRIBUTING.md`](CONTRIBUTING.md). Signaler une vulnérabilité en privé aux mainteneurs (pas d'issue publique).
