# Guide d'intégration Frontend — API GYFFAWO v1

Ce document s'adresse au développeur Frontend. Il décrit ce que le backend **fournit réellement** sur `main`. La référence exacte des champs est le contrat OpenAPI, versionné dans le dépôt : [`docs/api/openapi.yaml`](api/openapi.yaml). En développement, la documentation interactive est servie sur `http://localhost:8000/api/v1/docs/`.

> Le backend n'a pas été écrit à la place du frontend : aucune interface n'existe. Les choix techniques de la section 1 sont **recommandés** ; le développeur Frontend reste libre de les discuter avec le developpeur frontend

## Démarrage rapide (backend en local)

Prérequis : Git et Docker Desktop, lancé.

**1. Récupérer le code**

```bash
git clone https://github.com/maimounadiouf01/-GYFFAWO-Platform.git
cd -GYFFAWO-Platform
# déjà cloné : git pull origin main
```

**2. Créer le fichier `.env`**

```bash
cp .env.example .env          # Windows : copy .env.example .env
```

Dans `.env`, remplacer au minimum :
- `DJANGO_SECRET_KEY` par une longue valeur aléatoire (`python -c "import secrets; print(secrets.token_urlsafe(64))"`) ;
- `POSTGRES_PASSWORD` par un mot de passe sans caractère spécial d'URL.

Si les ports 5432 ou 8000 sont déjà utilisés sur la machine, changer `POSTGRES_HOST_PORT` ou `BACKEND_HOST_PORT`. `CORS_ALLOWED_ORIGINS` autorise déjà `http://localhost:5173`, le port par défaut de Vite.

**3. Démarrer**

```bash
docker compose up --build
```

La base de données et l'API démarrent, et les migrations s'appliquent automatiquement. Vérification : `http://localhost:8000/api/v1/health/ready/` doit répondre OK.

**4. Créer le premier compte (super-administrateur)**, dans un second terminal :

```bash
docker compose exec backend python manage.py createsuperuser
# e-mail, prénom, nom, mot de passe
```

**5. Créer des données de test** depuis la documentation interactive `http://localhost:8000/api/v1/docs/` :
1. `POST /auth/login/` avec le super-administrateur, puis bouton **Authorize** avec le jeton `access` reçu ;
2. `POST /structures/` pour créer une structure de santé ;
3. `POST /users/` pour créer les comptes de test (`email`, `first_name`, `last_name`, `role`, `password`) : `sage_femme`, `infirmier` et `admin` avec `structure_id`, et `gynecologue` ;
4. connecté en sage-femme : `POST /patients/` crée une patiente, puis `POST /patients/{id}/link-code/` génère son code ;
5. `POST /auth/register/` crée un compte patiente, puis `POST /portal/link/` le relie à son dossier avec le code.

**6. Brancher le projet Vite**, dans `vite.config.ts` :

```ts
export default defineConfig({
  server: { proxy: { "/api": "http://localhost:8000" } },
});
```

Le code appelle alors `/api/v1/...` ; le cookie de session fonctionne sans autre réglage.

**7. Générer les types TypeScript de l'API**

```bash
npx openapi-typescript ../docs/api/openapi.yaml -o src/api/schema.d.ts
```

**À chaque mise à jour du backend** : `git pull`, puis `docker compose up --build`, puis régénérer les types. Commandes utiles : `docker compose logs -f backend` (journaux), `docker compose down` (arrêt ; les données sont conservées).

## Ce qui est prêt côté backend

| Fonctionnalité | État | Routes principales |
|---|---|---|
| Connexion des 6 profils (une seule route pour tous), session, déconnexion, changement de mot de passe | ✅ Prêt | `auth/*` |
| Inscription d'une patiente et liaison à son dossier par code | ✅ Prêt | `auth/register/`, `patients/{id}/link-code/`, `portal/link/` |
| Espace patiente : fiche, carnet, historique, consignes, prescriptions partagées, documents, déclarations | ✅ Prêt | `portal/*` |
| Gestion des patientes : création, recherche, fiche, consentements | ✅ Prêt | `patients/*` |
| Dossier médical complet, avec historique et annulation sans suppression | ✅ Prêt | `care/*`, `alerts/`, `documents/` |
| Carnet de synthèse et chronologie d'une patiente | ✅ Prêt | `patients/{id}/record/`, `patients/{id}/timeline/` |
| Références vers une autre structure | ✅ Prêt | `care/referrals/` |
| Téléexpertise : demande, envoi, prise en charge, messages, avis, clôture | ✅ Prêt | `teleexpertise/requests/*` |
| Rendez-vous | ✅ Prêt | `appointments/*` |
| Notifications dans l'application | ✅ Prêt | `notifications/*` |
| Administration : comptes, structures, journal d'audit, bris de glace | ✅ Prêt | `users/*`, `structures/*`, `audit/logs/`, `patients/emergency-access/*` |
| Statistiques (soignant, admin, super-admin) | ✅ Prêt | `dashboard/stats/` |
| Synchronisation hors ligne (côté serveur) | ✅ Prêt | `sync/*` ; le stockage local reste à faire côté frontend |
| Vidéo (téléassistance en direct) | ❌ Pas encore | — |
| SMS / WhatsApp | ❌ Pas encore | Notifications internes uniquement |
| IA | ❌ Phase ultérieure | — |
| Double authentification | ❌ Pas encore | — |

### Page d'accueil de chaque profil

Le champ `role` renvoyé par `auth/login/` et `auth/me/` indique l'espace à ouvrir.

| Profil (`role`) | Contenu conseillé de l'accueil | Routes |
|---|---|---|
| `patiente` | Si `patient_id` est `null` : écran « entrer mon code ». Sinon : grossesse en cours, dernières consultations et prescriptions partagées, consignes, prochains rendez-vous, notifications | `portal/record/`, `appointments/?upcoming=true`, `notifications/unread-count/` |
| `sage_femme`, `infirmier` | Statistiques de la structure, alertes ouvertes, déclarations de patientes à traiter, rendez-vous à venir, téléexpertises en cours | `dashboard/stats/`, `alerts/?state=open`, `care/self-reports/?reviewed=false`, `appointments/?upcoming=true`, `teleexpertise/requests/` |
| `gynecologue` | Demandes en attente, demandes en cours, notifications (pas de statistiques) | `teleexpertise/requests/?scope=pool`, `?scope=mine` |
| `admin` | Statistiques de la structure, comptes de la structure, journal d'audit (aucune donnée médicale) | `dashboard/stats/`, `users/`, `audit/logs/` |
| `super_admin` | Statistiques globales ou par structure, structures, comptes, journal, accès d'urgence | `dashboard/stats/?structure=`, `structures/`, `users/`, `audit/logs/`, `patients/emergency-access/` |

`dashboard/stats/` (période `?from=&to=`, 30 jours par défaut) renvoie uniquement des chiffres : consultations validées par type, alertes par gravité et ouvertes, téléexpertises par statut et urgence avec délai moyen de réponse, références, activité par soignant (et par structure pour le super-administrateur). `record_completeness` vaut `null` tant que les critères ne sont pas définis.

## 1. Stack recommandée

| Besoin | Choix recommandé | Raison |
|---|---|---|
| Langage / outillage | TypeScript, Vite | Typage du contrat d'API, build rapide |
| Interface | React 18+, React Router | Écosystème, PWA |
| CSS | **Tailwind CSS** (décision du chef de projet) | Un seul framework CSS ; soigner le contraste et le focus clavier, Tailwind ne fournissant pas de composants accessibles tout faits |
| Données serveur | TanStack Query | Cache, réessais, invalidation |
| Données locales | Dexie (IndexedDB) | Hors ligne (voir [04](04-hors-ligne-synchronisation.md)) |
| PWA | vite-plugin-pwa (Workbox) | Service worker, installation |
| Formulaires | React Hook Form + Zod | Validation côté client (le serveur revalide toujours) |
| Types d'API | `openapi-typescript` sur `docs/api/openapi.yaml` | Types générés et non recopiés à la main |
| i18n | react-i18next | Français d'abord ; langues locales plus tard |
| Tests | Vitest, Testing Library, Playwright (dont tests hors ligne) | |
| Qualité | ESLint, Prettier | |

Génération des types : `npx openapi-typescript ../docs/api/openapi.yaml -o src/api/schema.d.ts`. Le fichier OpenAPI est régénéré par le backend et vérifié en CI.

### Organisation proposée

```
frontend/src/
  api/            client HTTP (fetch + refresh), schema.d.ts généré, hooks TanStack par module
  auth/           contexte de session (jeton en mémoire), garde de routes par rôle
  offline/        db Dexie, outbox, moteur push/pull, chiffrement local
  spaces/
    patient/      espace patiente (/portal/*)
    clinician/    sage-femme / infirmier·ère
    specialist/   gynécologue
    admin/        administrateur de structure
    superadmin/   super-administrateur
  components/     composants partagés (tableaux, formulaires, bandeau hors ligne, conflit)
  i18n/
```

## 2. Conventions générales

- **Base** : `/api/v1/`. Tous les chemins ci-dessous sont relatifs à cette base.
- **JSON** partout, sauf le téléversement de documents (`multipart/form-data`, champ `file`).
- **Authentification** : `Authorization: Bearer <access>`.
- **Identifiants** : UUID. À la création d'un élément du dossier, le client **peut et devrait** fournir son propre `id` (UUID v4).
- **Pagination** des listes : `?page=&page_size=` (25 par défaut, 100 au maximum). Réponse : `{count, next, previous, results}`.
- **Dates** : ISO 8601 ; horodatages en UTC (`...Z`).
- **Modification** : `PATCH` uniquement, avec le champ **`version`** (dernière version connue). Il n'y a ni `PUT` ni `DELETE` sur les données médicales : on **annule** avec `POST .../void/` et un `{"reason": "..."}` (5 caractères au minimum).
- **Historique** : `GET .../history/` renvoie les états successifs d'un élément.
- Les champs `version`, `sync_seq`, `created_at`, `updated_at`, `recorded_by`, `status` et `void_reason` sont en lecture seule (sauf `version`, à renvoyer).

## 3. Authentification et session

| Méthode | Route | Corps | Réponse |
|---|---|---|---|
| POST | `auth/login/` | `{email, password}` | 200 `{access, access_expires_at, user}` + cookie `gyffawo_refresh` |
| POST | `auth/refresh/` | aucun (cookie) | 200 `{access, access_expires_at}` + nouveau cookie (rotation) |
| POST | `auth/logout/` | aucun | 204, cookie effacé, refresh révoqué |
| GET / PATCH | `auth/me/` | PATCH : `first_name`, `last_name`, `phone` | profil `user` (ci-dessous) |
| POST | `auth/register/` | `{email, password, first_name, last_name, phone?}` | 201 `user` — **patiente uniquement** (désactivable) |
| POST | `auth/password/change/` | `{current_password, new_password}` | 204 ; toutes les sessions sont révoquées : se reconnecter |

Objet `user` : `{id, email, first_name, last_name, phone, role, structure_id, structure_name, patient_id}`.

- `role` ∈ `patiente`, `sage_femme`, `infirmier`, `gynecologue`, `admin`, `super_admin`. Il sert à **choisir l'espace** affiché, jamais à autoriser : le serveur revérifie tout.
- `patient_id` : dossier relié (patiente), sinon `null`. Une patiente sans dossier relié voit l'écran « saisir mon code de liaison ».

Règles pour le client :
1. Garder le jeton **d'accès en mémoire uniquement** : jamais `localStorage`, `sessionStorage` ni IndexedDB.
2. Envoyer les requêtes vers `auth/*` avec `credentials: "include"` (le cookie est limité au chemin `/api/v1/auth/`).
3. Au démarrage de l'application et sur un 401 `token_not_valid`, appeler `auth/refresh/` **une seule fois** (mutualiser les appels concurrents), puis rejouer la requête. Si le refresh échoue, renvoyer vers la connexion.
4. En développement, servir le frontend via le proxy Vite (`/api` → `http://localhost:8000`) pour rester sur la même origine. Si les origines diffèrent, l'origine du frontend doit être déclarée dans `CORS_ALLOWED_ORIGINS`.
5. Après 5 échecs de connexion, le compte est verrouillé 15 minutes. Le message reste volontairement générique.

## 4. Codes d'erreur

Format unique : `{"code": "...", "detail": "...", "errors"?: {champ: [messages]}, "current"?: {...}, "retry_after"?: secondes}`.

| HTTP | `code` | Signification / conduite à tenir |
|---|---|---|
| 400 | `validation_error` | `errors` champ par champ (`non_field_errors` pour le global) : afficher sous les champs |
| 401 | `not_authenticated`, `authentication_failed`, `token_not_valid` | Rafraîchir le jeton, sinon reconnexion |
| 403 | `permission_denied` | Action interdite pour ce rôle ou ce dossier : ne pas réessayer |
| 404 | `not_found` | Inexistant **ou hors périmètre** (le serveur ne distingue pas volontairement) |
| 409 | `conflict` | Version obsolète : `current` contient l'état serveur → écran de résolution |
| 409 | `id_conflict` | UUID déjà utilisé par un autre : générer un nouvel `id` |
| 409 | `invalid_state` | Transition impossible (ex. valider une consultation déjà validée) |
| 409 | `record_not_linked` | Patiente sans dossier relié |
| 423 | `locked` | Élément verrouillé (consultation validée, saisie annulée, alerte résolue) |
| 429 | `throttled` | Trop de tentatives : attendre `retry_after` secondes |
| 503 | `service_unavailable` | Fonction indisponible : masquer ou désactiver |
| 500 | `server_error` | Message neutre ; réessayer plus tard |

Rejeu d'une création (même `id`, même auteur) : **200** au lieu de 201, avec l'en-tête `X-Idempotent-Replay: true`. Le client doit traiter ce cas comme un succès.

## 5. Les cinq espaces et leurs endpoints

Légende des rôles : **P** patiente · **SF/I** sage-femme ou infirmier·ère · **G** gynécologue · **A** administrateur de structure · **SA** super-administrateur.

Le **périmètre** d'un soignant de terrain couvre les patientes de sa structure et celles qui y sont référées. Celui d'un gynécologue couvre uniquement les patientes de ses demandes de téléexpertise acceptées, jusqu'à 30 jours après leur clôture. Les rôles A et SA **n'ont aucun accès** au contenu médical ; SA ne peut y accéder que par un bris de glace justifié et limité dans le temps.

### 5.1 Espace patiente (P) — `portal/`

| Méthode | Route | Usage |
|---|---|---|
| POST | `portal/link/` | `{code}` : relie le compte au dossier (code remis par la sage-femme, format `ABCD-EFGH`, 72 h) |
| GET / PATCH | `portal/profile/` | Ma fiche ; PATCH des coordonnées avec `version` |
| GET | `portal/record/` | Mon carnet : informations médicales **partagées avec moi** |
| GET | `portal/timeline/` | Mon historique de suivi autorisé |
| GET | `portal/instructions/` | Mes consignes |
| GET | `portal/prescriptions/` | Mes prescriptions **partagées** par le soignant (aussi dans `record/` et `timeline/`) |
| GET / POST | `portal/documents/` | Mes documents ; dépôt multipart (`file`, `title`, `category`, `id` facultatif) |
| GET | `portal/documents/{document_id}/download/` | Téléchargement |
| GET / POST | `portal/self-reports/` | Mes déclarations (symptômes, mesures, questions) |
| GET / POST | `appointments/` | Mes rendez-vous ; demande (`structure`, `requested_start`, `reason`). Filtres `?status=`, `?upcoming=true` |
| POST | `appointments/{id}/cancel/` | Annuler mon rendez-vous |
| GET | `notifications/` … | Voir 5.6 |

Tous les endpoints `portal/*` sauf `link/` renvoient 409 `record_not_linked` tant que le compte n'est pas relié.

**Affichage** : une déclaration de la patiente n'est **pas** un diagnostic. L'interface doit le dire et indiquer qu'en cas d'urgence il faut se rendre dans une structure de santé. Le contenu de ce message est à valider par l'équipe médicale.

### 5.2 Espace soignant de terrain (SF/I)

**Patientes et dossier**

| Méthode | Route | Rôles | Usage |
|---|---|---|---|
| GET / POST | `patients/` | lecture : SF/I, G (périmètre) ; création : SF/I | `?search=` (nom, prénom, n° de dossier, téléphone) |
| GET / PATCH | `patients/{id}/` | idem ; PATCH : SF/I | Profil administratif |
| GET | `patients/{id}/history/` | SF/I, G | Révisions |
| POST | `patients/{id}/void/` | SF/I | Dossier créé par erreur |
| POST | `patients/{id}/link-code/` | SF/I | Génère le code de liaison à remettre à la patiente |
| GET / POST | `patients/{id}/consents/` | SF/I (POST) | Consentements (le plus récent par type fait foi) |
| GET | `patients/{patient_id}/record/` | SF/I, G | **Carnet** : synthèse complète du dossier |
| GET | `patients/{patient_id}/timeline/` | SF/I, G | Historique chronologique (`?limit=`, 1000 au maximum) |

**Éléments du dossier.** Chaque ressource ci-dessous expose `GET` (liste et détail), `POST` (création), `PATCH {id}` (avec `version`), `GET {id}/history/` et `POST {id}/void/`. Les filtres communs sont `?patient=<uuid>`, `?consultation=<uuid>` et `?status=` (`active` / `entered_in_error` ; pour les consultations : `draft` / `validated` / `entered_in_error`). La lecture est ouverte à SF/I et G dans leur périmètre ; l'écriture est réservée à SF/I.

| Ressource | Particularités |
|---|---|
| `care/medical-profiles/` | Un seul actif par patiente |
| `care/antecedents/` | Catégorie (`AntecedentCategoryEnum`) |
| `care/pregnancies/` | Une seule grossesse « en cours » active par patiente |
| `care/consultations/` | `status` : `draft` → `POST {id}/validate/ {version}` → `validated` (423 ensuite, sauf champs de partage `shared_with_patient`, `patient_summary`) ; `kind` ∈ `prenatal`, `gynecological`, `postnatal`, `other` |
| `care/vital-signs/` | Rattachables à une consultation |
| `care/exam-results/` | |
| `care/prescriptions/` | Écriture : sages-femmes et infirmier·ères (`PRESCRIBER_ROLES`) ; `shared_with_patient` (faux par défaut) la rend visible dans l'espace patiente |
| `care/instructions/` | Consignes destinées à la patiente |
| `care/referrals/` | Actions `send`, `receive` (structure d'accueil), `complete`, `cancel` |
| `alerts/` | Filtres `?state=open\|acknowledged\|resolved`, `?severity=` ; actions `acknowledge` et `resolve` |
| `documents/` | Création en multipart (`file`, `patient`, `title`, `category`, `consultation?`, `shared_with_patient`) ; `GET {id}/download/` ; G peut joindre un document à un dossier qu'il suit |

**Autres**

| Méthode | Route | Rôles | Usage |
|---|---|---|---|
| GET | `care/self-reports/` | SF/I | Déclarations des patientes (`?patient=`, `?reviewed=false`) |
| POST | `care/self-reports/{id}/review/` | SF/I | Acquitter une déclaration |
| GET / POST | `appointments/` | SF/I | Rendez-vous de la structure ; création directe |
| POST | `appointments/{id}/confirm\|decline\|cancel\|complete\|no-show/` | SF/I | Cycle de vie (`confirm` accepte un `scheduled_start`) |

### 5.3 Téléexpertise (SF/I demandeur ↔ G)

| Méthode | Route | Rôles | Usage |
|---|---|---|---|
| GET / POST | `teleexpertise/requests/` | SF/I (création), G (demandes reçues) | Création en brouillon avec un résumé automatique minimisé (sans nom) ; `specialist` facultatif pour adresser la demande à un gynécologue précis (ex. le recontacter) |
| GET / PATCH | `teleexpertise/requests/{id}/` | PATCH : SF/I, brouillon uniquement, avec `version` | |
| POST | `…/{id}/regenerate-summary/` | SF/I | Écrase les modifications manuelles du résumé |
| POST | `…/{id}/attachments/` | SF/I | Joindre un document du dossier |
| POST | `…/{id}/submit/` | SF/I | Envoi aux spécialistes |
| POST | `…/{id}/accept/` | G | Prise en charge : **ouvre l'accès au dossier**, qui se ferme 30 jours après la clôture |
| GET / POST | `…/{id}/messages/` | participants | Échanges |
| GET / POST | `…/{id}/opinions/` | POST : G assigné | Avis du spécialiste |
| POST | `…/{id}/close/` | SF/I | Décision finale (intégrée au dossier) |
| POST | `…/{id}/cancel/` | SF/I | |

### 5.4 Administrateur (A) et super-administrateur (SA)

| Méthode | Route | Rôles | Usage |
|---|---|---|---|
| GET / POST | `users/` | A (sa structure : SF, I, G), SA | Comptes ; `?search=`, filtres |
| GET / PATCH | `users/{id}/` | A, SA | |
| POST | `users/{id}/activate/`, `users/{id}/deactivate/` | A, SA | `activate` lève aussi un verrouillage |
| GET | `structures/`, `structures/{id}/` | tous | |
| POST / PATCH | `structures/`, `structures/{id}/` | SA | |
| GET | `dashboard/stats/` | SF/I, A (sa structure), SA (`?structure=`) | Agrégats uniquement, `?from=&to=` (AAAA-MM-JJ) |
| GET | `audit/logs/` | A (acteurs de sa structure), SA | Journal ; la consultation est elle-même tracée |
| GET / POST | `patients/emergency-access/` | SA | **Bris de glace** : `{patient_id, justification, duration_minutes}` (60 min au maximum), motif obligatoire, tracé |
| POST | `patients/emergency-access/{id}/revoke/` | SA | Clôture anticipée |

L'interface d'administration ne doit **jamais** afficher de données médicales. Le bris de glace doit exiger une confirmation explicite et rappeler qu'il est tracé.

### 5.5 Synchronisation (SF/I, G)

| Méthode | Route | Usage |
|---|---|---|
| GET | `sync/manifest/` | Entités, limites, fenêtre de stabilisation |
| POST | `sync/push/` | File d'opérations (100 au maximum) |
| GET | `sync/pull/?since=&limit=&patient=` | Changements visibles depuis le curseur |

Détails et formats : [04-hors-ligne-synchronisation.md](04-hors-ligne-synchronisation.md).

### 5.6 Commun à tous les profils

| Méthode | Route | Usage |
|---|---|---|
| GET | `notifications/` (`?unread=true`) | Notifications du compte |
| GET | `notifications/unread-count/` | Badge |
| POST | `notifications/{id}/read/`, `notifications/read-all/` | |
| GET | `health/`, `health/ready/` | Supervision (sans authentification) |

## 6. Exemples

**Créer une consultation (UUID client)**

```http
POST /api/v1/care/consultations/
Authorization: Bearer eyJ…
{"id": "77c2…", "patient": "0d9e…", "kind": "prenatal", "occurred_at": "2026-12-14T09:15:00Z", "reason": "…"}
→ 201 {"id": "77c2…", "version": 1, "status": "draft", …}
```

**Modifier avec la version**

```http
PATCH /api/v1/care/consultations/77c2…/
{"version": 1, "assessment": "…"}
→ 200 {…, "version": 2}
→ 409 {"code": "conflict", "detail": "…", "current": {…, "version": 3}}
```

**Annuler une saisie erronée**

```http
POST /api/v1/care/vital-signs/{id}/void/
{"reason": "Saisie sur la mauvaise patiente"}
→ 200 {…, "status": "entered_in_error"}
```

Les noms exacts des champs (dont les valeurs possibles de `kind`) sont ceux du contrat OpenAPI. Les listes de valeurs cliniques (catégories, sévérités) sont **provisoires** et doivent être validées par l'équipe médicale.

## 7. Points d'attention

- L'interface affiche ou masque selon le rôle, mais **la sécurité est côté serveur** : un 403 ou un 404 reste possible et doit être géré.
- Ne jamais écrire de donnée médicale dans la console, dans des outils d'analyse ou dans des URL (les paramètres d'URL contiennent des UUID, pas de noms).
- Les saisies annulées (`entered_in_error`) restent visibles dans l'historique, barrées, avec leur motif.
- Hors ligne, désactiver la téléexpertise, la validation de consultation et l'envoi d'une référence, en expliquant pourquoi.
