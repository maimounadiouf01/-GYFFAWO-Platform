# Architecture technique — GYFFAWO

## 1. Choix : monolithe modulaire

Un seul déploiement Django, découpé en modules métier indépendants (`backend/apps/*`). Les microservices sont écartés au MVP (ADR-0001) : l'équipe est petite, le domaine évolue, et dossier + audit doivent être écrits dans la même base de façon cohérente. Les modules sont conçus pour qu'IA ou visio puissent être extraites plus tard.

```mermaid
flowchart TB
  U["Sage-femme / Infirmier · Gynécologue · Admin"] --> PWA["PWA React + TypeScript + Bootstrap<br/>IndexedDB · file de synchronisation"]
  PWA -- "HTTPS + JWT" --> NGINX["Nginx (TLS) — à l'étape déploiement"]
  NGINX --> API
  subgraph API["Backend Django (monolithe modulaire)"]
    direction TB
    V["Vues DRF (fines) : validation, permission de vue"]
    S["Services (écritures) / Sélecteurs (lectures) + politiques d'accès"]
    M["Modèles / ORM"]
    V --> S --> M
  end
  M --> PG[("PostgreSQL")]
  S --> AUD["audit (ajout seul + trigger)"] --> PG
  S -. "phase 3" .-> Q["Tâches async / Notifications"]
  S -. "phase 3-4" .-> FILES[("Stockage privé de fichiers")]
  S -. "phase 4" .-> VIDEO["Visioconférence"]
  S -. "phase 4" .-> AI["Assistance IA (module → service si besoin)"]
```

Traits pleins = présent dans le socle ; pointillés = phases ultérieures.

## 2. Couches et règles de dépendance

| Couche | Fichier | Responsabilité | Interdit |
|---|---|---|---|
| Présentation | `views.py`, `serializers.py`, `urls.py` | HTTP, validation d'entrée, permission de **vue** | logique métier, requêtes complexes |
| Application | `services.py` (écritures), `selectors.py` (lectures) | cas d'usage, transactions, audit | accès HTTP |
| Politique | `policies.py` | qui peut accéder à **quel objet** | effets de bord |
| Domaine / données | `models.py` | structure et invariants | appels à d'autres modules |

Règles inter-modules : un module n'importe pas les **modèles** d'un autre (clé étrangère par chaîne `"app.Model"`) ; il appelle ses **services**. `core` ne dépend de rien ; `audit` ne dépend que de `accounts`.

## 3. Utilisateurs, rôles, permissions

Deux verrous successifs (refus par défaut) :
1. **Permission de vue** (`accounts/permissions.py`) : le rôle peut-il utiliser ce point d'accès ?
2. **Politique d'objet** (`<module>/policies.py`) : peut-il accéder à cet enregistrement ?

| Rôle | Dossiers patientes | Remarque |
|---|---|---|
| sage-femme, infirmier | ceux de **leur structure** | implémenté |
| gynécologue | **aucun** pour l'instant | accès ouvert en phase 3 par une demande de téléexpertise reçue |
| admin, super-admin | **aucun contenu médical** | gèrent comptes/structures ; accès exceptionnel = décision Q2 |

## 4. Audit

`audit.services.record(...)` est l'unique point d'écriture. Journalisé : connexions (réussies/échouées), création/lecture/liste de dossiers, **refus d'accès**. Aucune donnée médicale dans le journal. Immuable : couche applicative + trigger PostgreSQL.

## 5. Hors ligne (principes à respecter par le frontend)
UUID générés côté client ; création idempotente ; file de requêtes rejouées au retour du réseau ; l'IA est optionnelle (mode dégradé = formulaire structuré).

## 6. Intégration progressive de l'IA
Module `ai_assistance` : une **interface** unique (entrée : données de consultation structurées ; sortie : suggestions *refusables*, avec version de protocole/modèle). Tant qu'il n'y a pas de protocole validé, aucune implémentation décisionnelle. Extraction en service séparé possible sans changer l'appelant.

## 7. Arborescence
```
.env.example
.github/pull_request_template.md
.github/workflows/ci.yml
.gitignore
CONTRIBUTING.md
README.md
backend/.dockerignore
backend/Dockerfile
backend/apps/__init__.py
backend/apps/accounts/__init__.py
backend/apps/accounts/admin.py
backend/apps/accounts/apps.py
backend/apps/accounts/migrations/0001_initial.py
backend/apps/accounts/migrations/__init__.py
backend/apps/accounts/models.py
backend/apps/accounts/permissions.py
backend/apps/accounts/roles.py
backend/apps/accounts/serializers.py
backend/apps/accounts/urls.py
backend/apps/accounts/views.py
backend/apps/ai_assistance/__init__.py
backend/apps/ai_assistance/apps.py
backend/apps/ai_assistance/models.py
backend/apps/alerts/__init__.py
backend/apps/alerts/apps.py
backend/apps/alerts/models.py
backend/apps/audit/__init__.py
backend/apps/audit/admin.py
backend/apps/audit/apps.py
backend/apps/audit/migrations/0001_initial.py
backend/apps/audit/migrations/0002_append_only_trigger.py
backend/apps/audit/migrations/__init__.py
backend/apps/audit/mixins.py
backend/apps/audit/models.py
backend/apps/audit/services.py
backend/apps/care/__init__.py
backend/apps/care/apps.py
backend/apps/care/models.py
backend/apps/core/__init__.py
backend/apps/core/apps.py
backend/apps/core/logging.py
backend/apps/core/models.py
backend/apps/core/urls.py
backend/apps/core/views.py
backend/apps/notifications/__init__.py
backend/apps/notifications/apps.py
backend/apps/notifications/models.py
backend/apps/patients/__init__.py
backend/apps/patients/apps.py
backend/apps/patients/migrations/0001_initial.py
backend/apps/patients/migrations/__init__.py
backend/apps/patients/models.py
backend/apps/patients/policies.py
backend/apps/patients/serializers.py
backend/apps/patients/urls.py
backend/apps/patients/views.py
backend/apps/structures/__init__.py
backend/apps/structures/admin.py
backend/apps/structures/apps.py
backend/apps/structures/migrations/0001_initial.py
backend/apps/structures/migrations/__init__.py
backend/apps/structures/models.py
backend/apps/teleexpertise/__init__.py
backend/apps/teleexpertise/apps.py
backend/apps/teleexpertise/models.py
backend/config/__init__.py
backend/config/asgi.py
backend/config/settings/__init__.py
backend/config/settings/base.py
backend/config/settings/dev.py
backend/config/settings/prod.py
backend/config/settings/test.py
backend/config/urls.py
backend/config/wsgi.py
backend/manage.py
backend/pyproject.toml
backend/requirements/base.txt
backend/requirements/dev.txt
backend/requirements/prod.txt
backend/tests/__init__.py
backend/tests/conftest.py
backend/tests/test_audit_immutability.py
backend/tests/test_auth.py
backend/tests/test_health.py
backend/tests/test_models.py
backend/tests/test_patients_permissions.py
docker-compose.prod.yml
docker-compose.yml
docs/01-audit-stack.md
docs/03-deploiement.md
docs/adr/0001-decisions-initiales.md
frontend/README.md
```
