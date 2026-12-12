# Déploiement — notes de préparation

`docker-compose.prod.yml` est une **base** (non testée en conditions réelles).

| Sujet | Développement | Production |
|---|---|---|
| Image | cible `dev` (outils de test, code monté) | cible `prod` (gunicorn, `collectstatic`, utilisateur non-root) |
| Réglages Django | `config.settings.dev` | `config.settings.prod` (HTTPS, HSTS, cookies sécurisés, `DEBUG=False`) |
| Base de données | port publié sur `127.0.0.1` | **non exposée** |
| Secrets | `.env` local | `.env.prod` hors dépôt, idéalement Docker secrets / gestionnaire |
| TLS / reverse proxy | aucun | **Nginx à ajouter** (TLS, `X-Forwarded-For`, limites de taille/débit) |
| Sauvegardes | aucune | **à ajouter avant pilote** : `pg_dump` chiffré, copie hors site, **test de restauration** |
| Fichiers médicaux | volume `private_files` | volume chiffré ou S3 privé selon l'hébergeur |

Avant la production : choisir l'hébergeur (Q3), valider la conformité CDP, définir RPO/RTO, activer MFA et la supervision du journal d'audit.
