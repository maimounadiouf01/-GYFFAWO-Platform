# Fonctionnement hors ligne et synchronisation — GYFFAWO

> **État réel.** La partie **backend** est implémentée et testée (tests automatisés et test de bout en bout dans Docker). La partie **frontend** (stockage local, file d'opérations, service worker) **n'existe pas encore** : tant qu'elle n'est pas développée **et testée sur le terrain**, GYFFAWO ne fonctionne **pas** hors ligne.

## 1. Principes

1. **Le serveur reste la source de vérité.** Le terminal conserve une copie partielle (son périmètre) et une file d'opérations à envoyer.
2. **Identifiants générés par le terminal** (UUID v4) : un objet créé hors ligne garde son identifiant ; il n'y a ni renumérotation ni doublon.
3. **Chaque opération a son propre `op_id`** : son rejeu est sans effet (idempotence).
4. **Contrôle de version optimiste** : toute modification transporte la `version` sur laquelle elle a été faite. Si le serveur a changé entre-temps, c'est un **conflit**, jamais un écrasement silencieux.
5. **Rien n'est supprimé** : une annulation est une modification (`status = entered_in_error`) qui se propage comme les autres.
6. **Même chemin que l'API REST** : la synchronisation réutilise les vues REST (permissions, validations, historique, audit). Aucune règle n'est contournable hors ligne.

## 2. Répartition des responsabilités

| Responsabilité | Backend (fait) | Frontend (à faire) |
|---|---|---|
| Identifiants | Accepte l'`id` client ; 409 `id_conflict` s'il est déjà pris par un autre | Génère un UUID v4 (`crypto.randomUUID()`) pour chaque objet et chaque opération |
| Création idempotente | Même `id` et même auteur → 200 + `X-Idempotent-Replay` (REST) / `duplicate` (sync) | Rejoue sans crainte après une coupure |
| File d'opérations | `POST /sync/push/` : jusqu'à 100 opérations, traitées **dans l'ordre** et indépendamment ; journal `SyncOperation` | Stocke chaque saisie (IndexedDB) dans l'ordre ; l'envoie au retour du réseau ; retire les opérations `applied` ou `duplicate` |
| Conflits | `conflict` + `current` (état serveur complet) | Présente le conflit à l'utilisateur (garder la version serveur, ou réappliquer sa saisie sur `current.version`) ; **jamais** d'écrasement automatique d'une donnée clinique |
| Rejets | `rejected` (`errors`, `code`), `forbidden`, `not_found` | Affiche l'erreur et conserve la saisie pour correction |
| Erreur serveur | `error` (non enregistrée : à rejouer plus tard) | Réessaie avec un délai croissant |
| Récupération | `GET /sync/pull/?since=<curseur>` : changements visibles, ordonnés, paginés (`has_more`, `next_cursor`) | Mémorise le curseur et applique les changements par `id` (upsert) |
| Fenêtre de stabilisation | Les changements des `settle_seconds` dernières secondes (5 s) ne sont pas encore servis, pour qu'une transaction plus lente ne soit jamais sautée | Rien à faire : un appel ultérieur les rapportera |
| Nouveau dossier visible (ex. patiente référée) | `GET /sync/pull/?since=0&patient=<uuid>` | Charge complètement un dossier quand il apparaît |
| Périmètre | Pull limité à ce que l'utilisateur a le droit de lire | **Efface les données locales** à la déconnexion, au changement d'utilisateur ou de structure (`/auth/me`) |
| Paramètres | `GET /sync/manifest/` (entités, limites, fenêtre) | Se configure à partir du manifeste |
| Sécurité locale | — | Chiffrement IndexedDB, verrouillage par code, effacement (§5) |
| Traçabilité | Audit de chaque envoi et récupération ; historique des révisions | Journal local des opérations (sans donnée sensible dans la console) |

## 3. Entités synchronisables

| Entité (`entity`) | Envoi hors ligne | Remarque |
|---|---|---|
| `patient`, `medical_profile`, `antecedent`, `pregnancy`, `consultation`, `vital_signs`, `exam_result`, `prescription`, `care_instruction`, `alert`, `referral` | ✅ create / update | Mêmes champs que l'API REST |
| `document` | ❌ métadonnées en lecture | Fichier téléversé en ligne (taille, intégrité) ; l'IHM peut le garder en file locale et l'envoyer au retour du réseau par `POST /documents/` |
| `appointment` | ❌ lecture | Actions en ligne |
| Téléexpertise, validation d'une consultation, envoi d'une référence | ❌ | **Actions en ligne** : elles impliquent un tiers ou une signature. Hors ligne, l'IHM les désactive et l'explique |

## 4. Formats

### Envoi

```http
POST /api/v1/sync/push/
{
  "device_id": "tablette-poste-A-01",
  "operations": [
    {"op_id": "6f1c…", "entity": "patient", "action": "create", "id": "0d9e…",
     "data": {"record_number": "A-102", "first_name": "…", "last_name": "…"},
     "client_timestamp": "2026-12-14T09:12:00Z"},
    {"op_id": "a41b…", "entity": "consultation", "action": "create", "id": "77c2…",
     "data": {"patient": "0d9e…", "kind": "prenatal", "occurred_at": "2026-12-14T09:15:00Z"}},
    {"op_id": "c3d4…", "entity": "patient", "action": "update", "id": "5e6f…",
     "base_version": 3, "data": {"phone": "77 000 00 00"}}
  ]
}
```

```json
{"results": [
  {"op_id": "6f1c…", "entity": "patient", "id": "0d9e…", "result": "applied", "data": {"…": "…", "version": 1}},
  {"op_id": "a41b…", "entity": "consultation", "id": "77c2…", "result": "applied", "data": {"…": "…"}},
  {"op_id": "c3d4…", "entity": "patient", "id": "5e6f…", "result": "conflict",
   "current": {"…": "…", "version": 4}, "detail": "La ressource a été modifiée entre-temps."}
]}
```

`result` ∈ `applied` · `duplicate` · `conflict` · `rejected` · `forbidden` · `not_found` · `error`. Une opération déjà reçue (même `op_id`) renvoie le résultat enregistré avec `"replayed": true`.

### Récupération

```http
GET /api/v1/sync/pull/?since=0&limit=500
```

```json
{"changes": [{"entity": "patient", "id": "0d9e…", "seq": 1042, "data": {"…": "…"}}],
 "next_cursor": 1042, "has_more": false, "server_time": "2026-12-14T09:20:00Z"}
```

Répéter avec `since=next_cursor` tant que `has_more` est vrai.

## 5. Recommandations pour le frontend (à étudier et tester)

- **Stockage** : IndexedDB via Dexie. Tables par entité + `outbox` (opérations) + `meta` (curseur, utilisateur, structure).
- **Chiffrement local** : chiffrer les données médicales en AES-GCM (WebCrypto). La clé est **dérivée d'un code local** choisi à la connexion (PBKDF2, au moins 310 000 itérations) et n'est **jamais** stockée : elle vit en mémoire et disparaît au verrouillage. Limite honnête : ceci protège contre le vol ou la perte d'un terminal verrouillé, pas contre un terminal compromis pendant son utilisation.
- **Verrouillage** : après inactivité (par exemple 5 min) ; au-delà de N jours sans connexion au serveur, exiger une reconnexion et, après X échecs du code local, effacer les données.
- **Jetons** : l'accès (15 min) reste en mémoire et le refresh dans le cookie HttpOnly (7 jours). Hors ligne, la consultation et la saisie passent par le déverrouillage local. Au retour du réseau : `POST /auth/refresh/`, puis `push`, puis `pull`. Si le refresh a expiré, nouvelle connexion, et la file **est conservée**.
- **Ordre de synchronisation** : `push` avant `pull`. Envoyer les créations avant les modifications qui en dépendent (l'ordre de la file suffit).
- **Service worker** (Workbox via `vite-plugin-pwa`) : mise en cache de l'application ; **pas** de mise en cache HTTP des réponses médicales (elles vont dans l'IndexedDB chiffrée).
- **Indicateurs** : bandeau « hors ligne », nombre d'opérations en attente, date de dernière synchronisation, liste des conflits à résoudre.
- **Tests obligatoires** : Playwright avec réseau coupé (`context.setOffline(true)`), coupure en plein envoi (rejeu), conflit simultané entre deux terminaux, puis essais sur le terrain avec le réseau réel.

## 6. Limites connues

- Une transaction qui dure plus de `SYNC_SETTLE_SECONDS` (5 s) pourrait être sautée par le curseur. C'est très improbable avec des transactions courtes ; le paramètre est ajustable, et une resynchronisation complète (`since=0`) reste possible.
- Le retrait d'un droit (changement de structure) n'efface pas automatiquement les données déjà présentes sur un terminal : le frontend doit le faire, et le backend révoque les sessions lors de ces changements.
- Il n'existe pas de fusion automatique champ par champ ; la résolution est humaine, ce qui est voulu pour des données cliniques.
