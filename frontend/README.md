# Frontend GYFFAWO

Interface développée avec React, TypeScript, Vite et Tailwind CSS.

## 1. Prérequis

- Node.js
- npm
- Backend GYFFAWO configuré et accessible sur le port 8000.

## 2. Installation

Depuis le dossier `frontend` :

```bash
npm install
```

## 3. Lancement en développement

```bash
npm run dev
```

Interface accessible à l'adresse : http://localhost:5173

Le backend doit être démarré séparément. Le proxy API est configuré dans Vite.

## 4. Compilation

```bash
npm run build
```

Les fichiers de production sont générés dans `dist/`.

## 5. Organisation du frontend

- `src/api.ts` : client API et types.
- `src/main.tsx` : écrans et composants.
- `src/index.css` : styles et design.
- `public/` : ressources statiques.

## 6. Documentation technique

- `../docs/05-guide-frontend.md` : guide d'intégration, authentification, rôles et endpoints.
- `../docs/04-hors-ligne-synchronisation.md` : fonctionnement de la synchronisation.
- `../docs/api/openapi.yaml` : contrat API.

## 7. Sécurité

- Les jetons d'accès restent en mémoire.
- Le renouvellement de session utilise un cookie HttpOnly.
- Les requêtes d'authentification utilisent `credentials: "include"`.
- Aucune donnée médicale ne doit être exposée dans les journaux ou outils d'analyse.