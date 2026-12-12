# Frontend (à initialiser)

Non initialisé dans ce socle (périmètre : backend, Docker, dépôt).

Cible : **React + TypeScript + Vite + Bootstrap (react-bootstrap)**, en **PWA** :
- `vite-plugin-pwa` (service worker, cache des assets) ;
- **IndexedDB** (Dexie) pour les données locales ;
- **TanStack Query** pour le cache et la file de synchronisation ;
- identifiants UUID générés côté client (le backend les accepte déjà à la création) ;
- ne jamais stocker de jeton dans `localStorage`.

Le contrat d'API est disponible en développement sur `/api/v1/schema/` (OpenAPI) et `/api/v1/docs/`.
