# Contribuer à GYFFAWO

## Branches
- `main` : toujours déployable, protégée (PR + CI verte + 1 relecture).
- `feature/<sujet>`, `fix/<sujet>`, `docs/<sujet>`.

## Commits
[Conventional Commits](https://www.conventionalcommits.org/) : `feat(patients): ...`, `fix(auth): ...`.

## Règles non négociables
1. **Aucun secret, aucune donnée réelle de patiente** dans le dépôt, les tests ou les logs.
2. **Aucune règle clinique** (seuil, alerte, score, protocole) sans validation écrite par des professionnels de santé compétents, référencée dans la PR.
3. Toute lecture/écriture de donnée médicale : **permission de vue + politique d'objet + audit**.
4. Toute évolution de schéma = migration commitée ; `makemigrations --check` doit passer.
5. Les rôles d'administration n'ont pas accès au contenu médical (sauf bris de glace tracé du super-administrateur).
6. Aucune suppression de donnée médicale : `PATCH` avec `version`, ou `void` avec motif. Écritures via `apps.core.records`.
7. Toute modification de l'API = `docs/api/openapi.yaml` régénéré et commité (vérifié en CI).

## En local
```bash
cd backend
pip install -r requirements/dev.txt
ruff check . && ruff format --check .
pytest
```
