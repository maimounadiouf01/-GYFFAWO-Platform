# Frontend GYFFAWO

React 19, TypeScript, Vite et Tailwind CSS 4. Les routes et les contrats d'API suivent le backend, qui fait foi (`../docs/api/openapi.yaml`).

## 1. Prérequis

- Node.js 20 ou plus récent, et npm.
- Le backend GYFFAWO accessible sur `http://localhost:8000`, via le proxy Vite. Pour une autre adresse, définir la variable `VITE_API_URL`.

## 2. Commandes

Depuis le dossier `frontend` :

```bash
npm install
npm run dev        # http://localhost:5173
npm run typecheck  # TypeScript strict
npm test           # tests unitaires (Vitest)
npm run build      # vérification des types puis compilation vers dist/
```

> Sous Windows, lance `npm test` depuis un chemin qui commence par `C:\` en majuscule. Avec `c:\` en minuscule, Vitest charge deux copies de lui-même et les suites échouent avec « Cannot read properties of undefined (reading 'config') ».

## 3. Organisation

| Dossier | Rôle |
|---|---|
| `src/api/` | Client HTTP, types issus des serializers, catalogue des routes (`endpoints.ts`), hooks `useQuery` et `useAction` |
| `src/auth/` | Session : jeton en mémoire, renouvellement par cookie HttpOnly |
| `src/offline/` | Coffre chiffré IndexedDB et file de synchronisation (`/sync/push/`) |
| `src/components/` | Icônes et composants d'interface (boutons, formulaires, fenêtres, tableaux, notifications…) |
| `src/lib/` | Dates, libellés français, règles de rôles, identifiants UUID |
| `src/app/` | Routage protégé par rôle, coquille, navigation |
| `src/features/` | Écrans par espace : patients, care, tele, appointments, portal, admin, dashboard, notifications, profile, offline |
| `src/styles/index.css` | Thème et classes de composants |

Règles :

- Chaque appel passe par `src/api/endpoints.ts`, qui ne contient que des routes existantes du backend.
- Aucune donnée fictive : un écran sans données affiche un état vide, et une erreur de l'API s'affiche telle quelle.

## 4. Travail hors ligne (sage-femme, infirmier·ère)

- **Activation** : un code PIN de 6 à 12 chiffres crée un coffre local chiffré en AES-GCM 256 bits. La clé est dérivée du PIN par PBKDF2-SHA-256, avec 310 000 itérations, et n'est jamais enregistrée.
- **Ce qui marche hors ligne** :
  - la création de patientes et de saisies cliniques, mises en file puis envoyées au retour du réseau ;
  - la lecture des écrans déjà consultés pendant que le coffre était déverrouillé.
- **Ce qui ne marche pas hors ligne** : les modifications de fiches existantes, la validation, les documents, la téléexpertise, les rendez-vous et l'administration.
- **Protections** :
  - verrouillage automatique après 5 minutes ;
  - effacement après 5 PIN erronés ;
  - à la déconnexion, effacement si la file est vide.

Détails : `../docs/04-hors-ligne-synchronisation.md` et `../docs/06-audit-frontend.md`.

## 5. Sécurité

- Le jeton d'accès reste en mémoire ; rien n'est écrit dans localStorage ni sessionStorage.
- Aucune ressource tierce n'est chargée (polices système).
- Les contrôles de rôle de l'interface ne servent qu'au confort d'usage : le backend décide seul, et ses refus sont affichés tels quels.

## 6. Documentation

- `../docs/06-audit-frontend.md` : audit, correspondance des routes, anomalies, tests.
- `../docs/05-guide-frontend.md` : guide d'intégration.
