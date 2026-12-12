# GYFFAWO Platform

Plateforme d'assistance gynécologique combinant **intelligence artificielle** et **télémédecine**, destinée aux sages-femmes et infirmiers des postes et centres de santé (zones à accès limité aux spécialistes, Sénégal), avec téléexpertise et téléassistance par des gynécologues-obstétriciens.

> ⚠️ **Avertissement clinique** : GYFFAWO est une aide à la décision. Elle ne pose aucun diagnostic autonome et ne remplace pas le jugement du professionnel de santé. Aucune règle clinique n'est implémentée tant qu'elle n'a pas été validée par des professionnels de santé compétents.

## État du projet

Socle technique (phase 1). Disponible : authentification JWT, rôles et permissions, structures de santé, identité des patientes (socle), **journal d'audit immuable**, health checks, tests, Docker.
À venir : voir [`docs/01-audit-stack.md`](docs/01-audit-stack.md) (plan par phases) et [`docs/02-architecture.md`](docs/02-architecture.md).

## Stack

Django 5.2 LTS · Django REST Framework · SimpleJWT · PostgreSQL 16 · Docker Compose · pytest · ruff · GitHub Actions. Frontend cible : React + TypeScript + Bootstrap en PWA (non initialisé).

## Démarrage rapide (Docker)

```bash
cp .env.example .env            # puis remplacer les valeurs "change-me"
docker compose up --build
curl http://localhost:8000/api/v1/health/ready/
```

Créer un super-administrateur :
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
```

## Points d'accès (v1)

| Méthode | Route | Accès |
|---|---|---|
| GET | `/api/v1/health/` · `/api/v1/health/ready/` | public |
| POST | `/api/v1/auth/login/` · `refresh/` · `logout/` | public / authentifié |
| GET | `/api/v1/auth/me/` | authentifié |
| GET/POST | `/api/v1/patients/` · GET `/api/v1/patients/{id}/` | sage-femme, infirmier (leur structure) |

## Structure

```
backend/   API Django (monolithe modulaire)  → apps/ : core, accounts, structures, patients, audit, care, alerts, teleexpertise, ai_assistance, notifications
frontend/  React + TypeScript (à initialiser)
docs/      audit de la stack, architecture, déploiement, décisions (ADR)
```

## Sécurité

Ne jamais committer de secret ni de donnée réelle de patiente. Voir [`CONTRIBUTING.md`](CONTRIBUTING.md). Signaler une vulnérabilité en privé aux mainteneurs (pas d'issue publique).
