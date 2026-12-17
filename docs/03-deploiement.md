# Déploiement — GYFFAWO

> **État.** L'image `prod` se construit et démarre (gunicorn, `collectstatic`, utilisateur non-root). `docker-compose.prod.yml` reste une **base** : il n'a jamais été exécuté en conditions réelles. Il manque un reverse proxy TLS et des sauvegardes, qui sont **bloquants avant tout pilote**.

## 1. Environnements

| Sujet | Développement (`docker-compose.yml`) | Production (`docker-compose.prod.yml`) |
|---|---|---|
| Image | cible `dev` (outils de test, code monté) | cible `prod` (gunicorn, `collectstatic`, utilisateur `app`, système de fichiers en lecture seule) |
| Réglages Django | `config.settings.dev` | `config.settings.prod` (HTTPS, HSTS, cookies `Secure`, `DEBUG=False`) |
| Documentation API | `/api/v1/docs/`, `/api/v1/schema/` | **non servie** (contrat : `docs/api/openapi.yaml`) |
| Base de données | publiée sur `127.0.0.1:${POSTGRES_HOST_PORT:-5432}` | **non exposée** |
| Backend | `127.0.0.1:${BACKEND_HOST_PORT:-8000}` | `expose: 8000`, accessible uniquement au reverse proxy |
| Secrets | `.env` local (copie de `.env.example`) | `.env.prod` hors dépôt ; idéalement Docker secrets ou un gestionnaire de secrets |
| Fichiers médicaux | volume `private_files` | volume `private_files` (`/var/lib/gyffawo/private`), à chiffrer selon l'hébergeur |
| Cache (limitation de débit) | table `gyffawo_cache` en base (aucun service à ajouter) | idem ; partagé entre les workers gunicorn |

Si les ports 5432 ou 8000 sont déjà pris sur le poste, il suffit de définir `POSTGRES_HOST_PORT` et `BACKEND_HOST_PORT` dans `.env`.

## 2. Variables importantes

| Variable | Rôle | Valeur par défaut |
|---|---|---|
| `DJANGO_SECRET_KEY` | Signature (jetons, code de liaison HMAC) | aucune (obligatoire) |
| `DATABASE_URL` | PostgreSQL | — |
| `ALLOWED_HOSTS`, `CSRF_TRUSTED_ORIGINS`, `CORS_ALLOWED_ORIGINS` | Domaines | vides |
| `TRUSTED_PROXY_COUNT` | Nombre de proxys de confiance devant Django (IP réelle dans l'audit et la limitation de débit) | 0 (dev), 1 (prod) |
| `JWT_ACCESS_MINUTES` / `JWT_REFRESH_DAYS` | Durée des jetons | 15 min / 7 j |
| `JWT_REFRESH_COOKIE_SAMESITE` | `Lax` si le frontend et l'API partagent le même site, `None` sinon (HTTPS obligatoire) | `Lax` |
| `PATIENT_SELF_REGISTRATION` | Inscription autonome des patientes | `True` |
| `DOCUMENT_MAX_BYTES` | Taille maximale d'un document | 10 Mio |
| `PRIVATE_FILES_ROOT` | Dossier des fichiers médicaux (jamais servi directement) | `backend/private_files` |

## 3. Commandes

```bash
# Développement
cp .env.example .env              # remplacer les valeurs "change-me"
docker compose up --build
docker compose exec backend python manage.py createsuperuser   # rôle super_admin

# Production (base)
docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --build
docker compose -f docker-compose.prod.yml exec backend python manage.py check --deploy
```

Les migrations s'appliquent au démarrage du conteneur. `check --deploy` ne doit signaler que `security.W021` (préchargement HSTS, désactivé volontairement tant que le domaine n'est pas définitif).

## 4. À faire avant un pilote (bloquant)

1. **Reverse proxy TLS** (Nginx ou Caddy) : HTTPS, redirection 80→443, `X-Forwarded-For` / `X-Forwarded-Proto`, `client_max_body_size` ≥ `DOCUMENT_MAX_BYTES`, limites de débit, en-têtes de sécurité, service du frontend.
2. **Sauvegardes** : `pg_dump` quotidien chiffré, plus le volume `private_files`, copie hors site, rétention définie, **test de restauration documenté**. Définir le RPO et le RTO.
3. **Hébergement** conforme aux exigences de la CDP (Commission de protection des données personnelles, Sénégal) : localisation des données, contrat, déclaration du traitement.
4. **Supervision** : disponibilité (`/api/v1/health/ready/`), erreurs (par exemple Sentry, **sans données de requête**), espace disque, alertes sur les anomalies d'audit (bris de glace, refus répétés).
5. **MFA** pour les comptes d'administration et de super-administration (non implémenté).
6. **Chiffrement au repos** de la base et des fichiers (disque chiffré ou fonction de l'hébergeur).

## 5. Journalisation

Les journaux techniques (stdout) ne contiennent pas de données médicales : le gestionnaire d'erreurs journalise le nom de la vue, jamais le corps de la requête. La traçabilité métier est assurée par la table d'audit, en ajout seul et protégée par un trigger PostgreSQL. Ces deux sources ne doivent pas être confondues ni fusionnées dans un outil externe sans analyse préalable.
