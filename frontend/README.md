# Frontend (à initialiser)

Aucune interface n'est encore développée ; ce dossier est réservé au développeur Frontend.

- Guide d'intégration (stack recommandée, organisation, espaces, endpoints, authentification, erreurs) : [`../docs/05-guide-frontend.md`](../docs/05-guide-frontend.md)
- Hors ligne et synchronisation : [`../docs/04-hors-ligne-synchronisation.md`](../docs/04-hors-ligne-synchronisation.md)
- Contrat d'API : [`../docs/api/openapi.yaml`](../docs/api/openapi.yaml) (types : `npx openapi-typescript ../docs/api/openapi.yaml -o src/api/schema.d.ts`)

Rappels : le jeton d'accès reste **en mémoire** (jamais dans `localStorage`) ; le refresh est géré par cookie HttpOnly (`credentials: "include"` sur `/api/v1/auth/*`) ; aucune donnée médicale dans la console ou dans des outils d'analyse.
