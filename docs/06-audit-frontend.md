# 06 — Audit, refonte et intégration du frontend GYFFAWO

Branche : `frontend-audit-redesign`, à partir de `34a9c18`, « feat(frontend): integrate GYFFAWO UI UX V5.1 ».
Le backend est la source de vérité. **Aucune route ni aucun comportement du backend n'a été modifié.**

## 1. Synthèse

| Avant (V5.1) | Après |
|---|---|
| 1 fichier `main.tsx` de 3 128 lignes minifiées, plus 5 modules monolithiques | Architecture par couches : `api/`, `auth/`, `offline/`, `components/`, `lib/`, `app/`, `features/<espace>/` |
| Routes de l'interface non protégées par rôle | Garde `RequireRole` sur chaque route ; page « Accès non autorisé ». Le backend reste seul juge. |
| « Coffre » hors ligne réduit à une saisie de PIN, sans stockage | Coffre IndexedDB chiffré AES-GCM (clé PBKDF2), file de synchronisation `/sync/push/`, lecture de secours chiffrée |
| Recherches et filtres côté client sur la première page | Recherche serveur (`?search=`), filtres serveur, pagination partout |
| Écritures manquantes : profil médical, antécédents, consignes, PATCH patiente, partage patiente, consentements, annulation, historique | Toutes branchées sur les routes réelles |
| Google Fonts (fuite d'IP, échec hors ligne) | Polices système, aucune ressource externe |
| Aucun test frontend | 2 suites Vitest (chiffrement, file de synchronisation, dates, erreurs API, matrice des rôles) et un parcours d'intégration API rôle par rôle |

Pile inchangée : React 19, react-router-dom 7 (HashRouter), Vite 8, Tailwind 4, TypeScript 7.
Ajout unique : `vitest`, en dépendance de développement. Aucune nouvelle dépendance d'exécution.

## 2. Problèmes relevés dans le frontend V5.1 (avec gravité)

### Critique
| # | Problème | Correction |
|---|---|---|
| C1 | **Accès d'urgence impossible.** La page Urgence cherchait la patiente dans `GET /patients/`. Pour un super-admin, cette liste ne contient que les dossiers déjà ouverts : aucun premier accès n'était possible. | Ouverture par l'identifiant (UUID) du dossier, validé côté client. La justification d'au moins 30 caractères et la durée de 60 min au maximum sont contrôlées avant envoi, avec une confirmation explicite que l'accès est tracé. |
| C2 | Aucun écran ne permettait au super-admin de **lire le dossier** pendant un accès accordé. | Lien « Consulter le dossier » depuis l'accès actif. Le dossier s'ouvre en lecture seule, avec un bandeau rappelant la traçabilité. |
| C3 | Le « mode hors ligne » était annoncé alors qu'il n'enregistrait rien. | Implémentation réelle et chiffrée (§6), testée unitairement ; le protocole `/sync/push/` est vérifié contre le backend. |

### Élevée
| # | Problème | Correction |
|---|---|---|
| E1 | Clôture de téléexpertise proposée en `accepted` / `info_requested`, alors que le backend ne l'autorise qu'en `answered`. | Bouton affiché seulement en `answered`. |
| E2 | Régénération du résumé proposée en `info_requested`, alors que le backend ne l'autorise qu'en brouillon (et renvoie une 500 sinon, voir §7). | Bouton limité au brouillon. |
| E3 | Avis du spécialiste limité à l'état `accepted`. | Ouvert en `accepted`, `info_requested` et `answered`, comme dans le backend. |
| E4 | `question` facultative dans le formulaire alors qu'elle est obligatoire côté backend. | Champ obligatoire. |
| E5 | Notes saisies à la création écrasées en silence par la génération du résumé. | Notes éditées sur le brouillon via `PATCH` (`clinical_summary.requester_notes`). |
| E6 | « Envoyer » proposé pour toutes les orientations, alors que seules `referral` et `emergency_referral` peuvent être envoyées. | Actions calculées selon la décision, l'état et la structure (origine ou accueil). |
| E7 | `to_structure` jamais renseigné : l'accusé de réception par la structure d'accueil était impossible. | Choix de la structure d'accueil ; bouton « Accuser réception » côté accueil. |
| E8 | Recherche de patientes faite sur la page courante uniquement. | `?search=` côté serveur, avec délai de saisie. |
| E9 | Listes de sélection de patientes limitées aux 25 premières (rendez-vous, téléexpertise). | `PatientPicker` à recherche serveur. |
| E10 | Fonctions du dossier absentes : profil médical, antécédents, consignes, modification de l'identité, partage avec la patiente (la patiente ne voyait **aucune** consultation), acquittement des déclarations, consentements, annulation tracée, historique des versions, chronologie professionnelle, dépôt de documents par la patiente. | Toutes intégrées (§3). |
| E11 | Le gynécologue n'avait aucun accès au dossier, malgré le droit de lecture que lui donne le backend après une prise en charge. | Menu « Dossiers partagés », en lecture seule. |
| E12 | Routes de l'interface accessibles à tous les rôles (structures, utilisateurs, urgence, audit). | Gardes de rôle. |

### Moyenne
| # | Problème | Correction |
|---|---|---|
| M1 | Champs `datetime-local` alimentés par `toISOString()` : affichage en UTC, donc décalé. | `toDateTimeLocal` / `fromDateTimeLocal` en heure locale (testé). |
| M2 | Compteur de notifications calculé sur la première page. | `GET /notifications/unread-count/`, rafraîchi toutes les 60 s quand l'onglet est visible. |
| M3 | Calendrier : clé de jour sans zéros (date invalide) ; jusqu'à 20 pages chargées en séquence. | Agenda paginé et groupé par jour. Le calendrier mensuel est retiré : il ne pouvait afficher qu'une vue partielle et coûteuse. |
| M4 | Accueil admin : statistiques chargées mais non affichées. | Panneau de statistiques complet, avec filtres de période (et de structure pour le super-admin). |
| M5 | Recherche d'utilisateurs par `JSON.stringify` côté client. | `?search=`, `role`, `structure` et `is_active` côté serveur. |
| M6 | Portail : « Grossesse en cours » affiché pour toute grossesse, même terminée. | Filtre `state === "ongoing"`. |
| M7 | Identifiant UUID du spécialiste affiché brut. | Libellés par rôle ; aucun UUID affiché, sauf dans l'audit et l'urgence, où il est utile. |
| M8 | La version n'était pas toujours renvoyée sur les `PATCH`, d'où des conflits. | Toutes les modifications envoient la `version` lue ; un 409 affiche un message dédié. |

### Faible
| # | Problème | Correction |
|---|---|---|
| F1 | Google Fonts : fuite de l'adresse IP vers un tiers et échec hors ligne. | Retiré ; `meta referrer=no-referrer`. |
| F2 | Composants morts (`Structures` / `Users` dans `modules.tsx`). | Ancien code supprimé (conservé dans l'historique git). |
| F3 | Formulaire admin proposant n'importe quel rôle. | Rôles limités à ceux que le backend autorise (`assignableRoles`). |
| F4 | Code minifié et monolithique, impossible à relire. | Code lisible, typé, documenté. |

## 3. Correspondance frontend ↔ backend (toutes les routes de `/api/v1/`)

Légende : **Oui** = utilisée par un écran ; **Non** = non exploitée (justifiée).

| Route backend | Méthodes | Utilisée | Écran / usage |
|---|---|---|---|
| `health/` | GET | Oui | Sonde de retour du réseau (hors ligne) |
| `health/ready/` | GET | Non | Supervision technique, sans usage dans l'interface |
| `auth/login/` | POST | Oui | Connexion |
| `auth/refresh/` | POST | Oui | Restauration de session (cookie HttpOnly), rejeu après un 401 |
| `auth/logout/` | POST | Oui | Menu utilisateur |
| `auth/me/` | GET, PATCH | Oui | Session ; « Mon compte » |
| `auth/register/` | POST | Oui | Inscription patiente |
| `auth/password/change/` | POST | Oui | « Mon compte », puis déconnexion |
| `users/` | GET, POST | Oui | Comptes (recherche et filtres serveur, création) |
| `users/{id}/` | GET, PATCH | PATCH | Modification d'un compte |
| `users/{id}/activate/`, `deactivate/` | POST | Oui | Comptes |
| `structures/` | GET, POST | Oui | Structures ; listes de choix (rendez-vous, référence, avis) |
| `structures/{id}/` | GET, PATCH | PATCH | Modification (super-admin) |
| `patients/` | GET, POST | Oui | Liste (`?search=`) ; création (hors ligne possible) |
| `patients/{id}/` | GET, PATCH | Oui | En-tête du dossier ; modification de l'identité avec version |
| `patients/{id}/history/` | GET | Oui | Historique de la fiche d'identité |
| `patients/{id}/void/` | POST | Non | Annulation d'une fiche patiente : action lourde, non demandée dans les parcours (voir §5) |
| `patients/{id}/record/` | GET | Oui | Synthèse du dossier |
| `patients/{id}/timeline/` | GET | Oui | Onglet Chronologie |
| `patients/{id}/link-code/` | POST | Oui | Onglet Accès : code masqué, copiable, effacé après 2 min |
| `patients/{id}/consents/` | GET, POST | Oui | Onglet Accès & consentements |
| `patients/emergency-access/` | GET, POST | Oui | Accès d'urgence (UUID) |
| `patients/emergency-access/{id}/revoke/` | POST | Oui | Accès d'urgence |
| `care/medical-profiles/` (+ `{id}`, `history`, `void`) | GET, POST, PATCH | Oui | Onglet Profil & antécédents |
| `care/antecedents/` (idem) | GET, POST, PATCH | Oui | Onglet Profil & antécédents |
| `care/pregnancies/` (idem) | GET, POST, PATCH | Oui | Onglet Grossesse |
| `care/consultations/` (idem) | GET, POST, PATCH | Oui | Onglet Consultations ; brouillon modifiable, partage après validation |
| `care/consultations/{id}/validate/` | POST | Oui | Validation avec version |
| `care/vital-signs/` (idem) | GET, POST, PATCH | Oui | Onglet Constantes |
| `care/exam-results/` (idem) | GET, POST, PATCH | Oui | Onglet Examens |
| `care/prescriptions/` (idem) | GET, POST, PATCH | Oui | Onglet Prescriptions (partage, arrêt) |
| `care/instructions/` (idem) | GET, POST, PATCH | Oui | Onglet Consignes (`visible_to_patient`) |
| `care/referrals/` (idem) | GET, POST, PATCH | Oui | Onglet Orientations |
| `care/referrals/{id}/send|receive|complete|cancel/` | POST | Oui | Actions selon la décision, l'état et la structure |
| `care/self-reports/` | GET | Oui | Boîte « Déclarations » (`?reviewed=false`) |
| `care/self-reports/{id}/review/` | POST | Oui | Marquer comme lue |
| `alerts/` (+ `{id}`, `history`, `void`) | GET, POST, PATCH | Oui | Onglet Alertes ; boîte « Alertes » (`?state=`) |
| `alerts/{id}/acknowledge/`, `resolve/` | POST | Oui | Boîte et onglet Alertes |
| `documents/` | GET, POST (multipart) | Oui | Onglet Documents |
| `documents/{id}/` | PATCH | Oui | Partager / retirer le partage |
| `documents/{id}/history/`, `void/` | GET, POST | Oui | Onglet Documents |
| `documents/{id}/download/` | GET | Oui | Téléchargement (tracé) |
| `teleexpertise/requests/` | GET, POST | Oui | Liste (file commune / mes demandes / statut) ; création |
| `teleexpertise/requests/{id}/` | GET, PATCH | Oui | Détail ; modification du brouillon |
| `…/regenerate-summary/`, `attachments/`, `submit/`, `accept/`, `close/`, `cancel/` | POST | Oui | Détail, selon l'état et le rôle |
| `…/messages/`, `…/opinions/` | GET, POST | Oui | Échanges, compléments, avis |
| `appointments/` | GET, POST | Oui | Agenda ; demande (patiente) ; rendez-vous fixé (soignant) |
| `appointments/{id}/confirm|decline|cancel|complete|no-show/` | POST | Oui | Agenda (créneau modifiable et note) |
| `notifications/` | GET | Oui | Page et menu Notifications |
| `notifications/unread-count/` | GET | Oui | Badge |
| `notifications/{id}/read/`, `read-all/` | POST | Oui | Notifications |
| `portal/link/` | POST | Oui | Accueil patiente non reliée |
| `portal/profile/` | GET, PATCH | PATCH | Mes coordonnées (avec version) |
| `portal/record/` | GET | Oui | Accueil et « Mon dossier » |
| `portal/timeline/` | GET | Oui | Mon dossier, Historique |
| `portal/instructions/`, `portal/prescriptions/` | GET | Non | Données déjà fournies par `portal/record/` |
| `portal/documents/` | GET, POST | Oui | Mes documents ; dépôt par la patiente |
| `portal/documents/{id}/download/` | GET | Oui | Mes documents |
| `portal/self-reports/` | GET, POST | Oui | Mes messages |
| `sync/manifest/` | GET | Non | Liste d'entités fixée côté client (identique au manifeste) ; candidat à un contrôle de version futur |
| `sync/push/` | POST | Oui | File hors ligne |
| `sync/pull/` | GET | Non | La lecture hors ligne repose sur le cache chiffré des écrans consultés ; une synchronisation descendante complète du périmètre augmenterait l'exposition des données sur l'appareil (décision à prendre avec l'équipe) |
| `dashboard/stats/` | GET | Oui | Accueils soignant, admin et super-admin (filtres de période et de structure) |
| `audit/logs/` | GET | Oui | Journal d'audit (action, ressource, résultat, période) |

## 4. Appels incorrects corrigés

1. La clôture, la régénération et l'avis étaient appelés dans des états interdits (E1 à E3).
2. Création de téléexpertise sans `question`, d'où un 400 (E4).
3. `clinical_summary.notes` envoyé à la création : ignoré par le backend (E5).
4. `send` appelé sur une orientation sans transfert, d'où un 423 (E6).
5. Les `PATCH` ne renvoyaient pas toujours la `version`, d'où des 409 (M8).
6. Créneaux de rendez-vous envoyés avec un décalage horaire (M1).
7. Recherche d'utilisateurs et de patientes faite côté client (E8, M5).

## 5. Fonctionnalités manquantes ou partielles (non inventées)

| Fonctionnalité du cahier des charges | État backend | Frontend |
|---|---|---|
| Vidéo / téléassistance en direct | `session_url` et `session_scheduled_at` existent mais ne sont jamais renseignés par l'API | Affiché comme « non disponible » |
| Analyse par IA (`ai_findings`) | Toujours vide | Non présentée |
| SMS, double authentification | Absents | Absents |
| Choix nominatif du spécialiste | Route `GET /teleexpertise/requests/specialists/` ajoutée (2ᵉ intervention, §10) | Sélecteur « Spécialiste sollicité » : choix nominatif ou file commune |
| Annulation d'une fiche patiente (`patients/{id}/void/`) | Existe | Non exposée : action irréversible sur l'identité, à valider avec l'équipe médicale |
| Complétude des dossiers | `record_completeness: null` | Non affichée (critères à définir par l'équipe médicale) |
| Synchronisation descendante (`sync/pull`) | Existe | Non utilisée (voir §3) |
| Alertes automatiques (protocoles) | Aucun moteur | Alertes saisies manuellement, comme indiqué dans l'interface |

## 6. Sécurité

| Gravité | Constat | Statut |
|---|---|---|
| Critique | Hors ligne fictif (C3) | Corrigé : AES-GCM 256, clé dérivée du PIN (PBKDF2-SHA-256, 310 000 itérations), jamais stockée. IV aléatoire par écriture. Coffre lié au compte et à la structure (« autre compte » détecté). |
| Élevée | Routes non protégées par rôle | Corrigé (gardes). Le contrôle réel reste celui du backend : un 403/404 est affiché, jamais contourné. |
| Moyenne | Jeton d'accès | En mémoire uniquement. Renouvellement par cookie HttpOnly (`/api/v1/auth/`) ; rien dans localStorage ni sessionStorage. |
| Moyenne | Données médicales sur l'appareil | Chiffrées uniquement (IndexedDB). Verrouillage après 5 min d'inactivité. Effacement après 5 PIN erronés. À la déconnexion : effacement si la file est vide, sinon verrouillage. |
| Moyenne | Code de liaison | Masqué par défaut, copie explicite, retiré de l'écran après 2 min. |
| Faible | Ressource tierce (Google Fonts) | Supprimée. |
| Faible | Téléversements | Types et taille (10 Mo) vérifiés côté client par confort ; le backend vérifie la signature réelle du fichier. |

Limite assumée et documentée : le chiffrement protège un appareil perdu ou volé **verrouillé**, pas un appareil compromis pendant son utilisation.

## 7. Anomalies backend constatées

> **Mise à jour (2ᵉ intervention)** : les trois anomalies ci-dessous ont été **corrigées dans le backend** avec l'accord du porteur du projet, avec tests de non-régression (voir §10.1). Le tableau est conservé pour la traçabilité.

| Gravité | Anomalie | Reproduction | Correctif suggéré (backend) | Mesure côté frontend |
|---|---|---|---|---|
| **Critique** | Une demande de téléexpertise avec pièce jointe ne peut plus changer d'état : soumission, régénération, annulation, clôture… tout renvoie une **500**. | `POST …/attachments/ {document}`, puis `POST …/cancel/` ou `…/submit/`. Trace : `TypeError: Object of type Document is not JSON serializable`, dans `core/records.py:163` (`transition` → `RecordRevision.objects.create`). L'instantané inclut la relation `attachments` sous forme d'objets. | Dans le calcul de l'instantané (`core/records.py`), sérialiser les relations plusieurs-à-plusieurs en liste d'identifiants (`str(pk)`) ou les exclure. | Bouton « Joindre un document » **désactivé**, avec une explication (constante `ATTACHMENTS_ENABLED` dans `TeleDetailPage.tsx`) : il bloquerait la demande définitivement. À réactiver après correction. |
| Élevée | `GET /dashboard/stats/` renvoie une **500** pour le super-admin. | `TypeError: keys must be str, int, float, bool or None, not UUID`. `usage.by_structure` est construit par `_counts(consultations, "structure")`, avec des clés UUID (`dashboard/views.py:116`). | Convertir les clés en `str` dans `_counts`, ou pour `by_structure`. | L'accueil super-admin affiche l'erreur réelle (« Statistiques indisponibles », avec un bouton Réessayer) ; aucune donnée inventée. |
| Moyenne | Aucune route ne permet aux soignants de lister les gynécologues. | — | `GET /users/specialists/` (nom et identifiant) pour les soignants de terrain, si le choix nominatif est confirmé. | Envoi dans la file commune (comportement prévu par le backend). |

L'ancienne 500 de `regenerate-summary` hors brouillon (V5.1) vient de la même cause quand un document est joint. Sans pièce jointe, le backend renvoie correctement un **409**, vérifié ci-dessous.

## 8. Résultats des tests (exécutés le 19/12/2026)

### 8.1 Contrôles statiques et compilation
- `npm run typecheck` (TypeScript strict) : **0 erreur**.
- `npm run build` : **réussi**. JS 474,8 kB (138,7 kB gzip) ; CSS 61,5 kB (9,8 kB gzip). La V5.1 faisait 420 kB de JS et 109 kB de CSS.
- `npm install` : **0 vulnérabilité**.

### 8.2 Tests unitaires (Vitest), `npm test` : **24 réussis sur 24**
- `src/offline/offline.test.ts`, 9 tests :
  - validité du PIN ;
  - chiffrement et déchiffrement, sans texte clair stocké ;
  - IV unique ;
  - refus d'un mauvais PIN ;
  - construction des opérations ;
  - file de synchronisation (applied ou duplicate retirés, conflict ou rejected conservés, error réessayée, coupure réseau sans perte, lots ordonnés).
- `src/lib/lib.test.ts`, 15 tests :
  - `datetime-local` en heure locale, clés de jour, âge gestationnel, âge, saisie décimale ;
  - UUID ;
  - construction des paramètres de requête ;
  - analyse des erreurs API (400 par champ, 409, 423, 429, réponse non JSON) ;
  - matrice des rôles alignée sur le backend.

### 8.3 Intégration contre le backend réel (Docker, base PostgreSQL de test isolée, comptes fictifs)
Script de parcours : exactement les appels du nouveau frontend, pour les 7 profils (deux sages-femmes de structures différentes, infirmier·ère, gynécologue, admin, super-admin, patiente).

- **Premier passage : 75 réussites sur 87.** Les 12 échecs viennent des deux anomalies du §7 (pièce jointe, statistiques) et d'une attente erronée du script sur le rejeu de synchronisation : le backend renvoie `applied` avec `replayed: true`, comme documenté. La file du frontend traite bien ce cas.
- **Second passage, flux de téléexpertise sans pièce jointe : 84 réussites sur 88.**
  - 3 échecs du portail sont dus au rejeu : le compte patiente de test était déjà relié à la patiente du premier passage, où ces 3 contrôles avaient réussi.
  - 1 échec réel : les statistiques du super-admin (§7).
  - L'anomalie des pièces jointes a été reproduite volontairement : annulation après une pièce jointe, **500**.

Parcours validés, entre autres :

- **Patiente et dossier** :
  - création idempotente (id client) ;
  - recherche serveur ;
  - PATCH avec version, et conflit 409 sur une version obsolète ;
  - historique ;
  - les 9 ressources cliniques ;
  - verrouillage d'une consultation validée et partage avec la patiente ;
  - cycle complet des alertes (alerte résolue figée).
- **Orientations** : envoi refusé hors transfert ; référence vers une autre structure, puis lecture et accusé de réception par la structure d'accueil.
- **Documents** : téléversement multipart, téléchargement, historique.
- **Accès et consentements** : chronologie ; consentements ; code de liaison, puis liaison par la patiente.
- **Portail patiente** : seuls les éléments partagés sont visibles ; déclarations ; demande de rendez-vous ; coordonnées avec version.
- **Suivi soignant** : déclarations acquittées ; rendez-vous confirmé sur un autre créneau ; rendez-vous fixé par un soignant.
- **Téléexpertise** : flux complet, avec file commune anonymisée, droit de lecture du gynécologue ouvert par la prise en charge et refus de toute écriture.
- **Synchronisation** : `applied`, rejeu, `duplicate`, `rejected` pour un numéro de dossier en double.
- **Administration** : périmètre de l'admin (aucun dossier, création limitée aux rôles autorisés) ; audit filtré.
- **Urgence** : justification trop courte refusée ; ouverture par UUID, lecture, révocation, puis refus.
- **Notifications** : compteur et marquage global.

### 8.4 Non testé (à faire en recette)
- **Rendu dans un navigateur** : aucun test de bout en bout automatisé. Les écrans ont été vérifiés par la compilation et le typage, mais pas manipulés à la souris.
- **Coffre IndexedDB** : non testé dans un navigateur réel. Le chiffrement et la file sont testés unitairement ; le stockage IndexedDB lui-même ne l'est pas.
- **Accessibilité et affichage mobile** : à vérifier sur appareil.

## 9. Journal des modifications

- **Supprimés** : `src/api.ts`, `clinical.tsx`, `modules.tsx`, `modules2.tsx`, `modules3.tsx`, `more.tsx`, `offline.ts` et l'ancien `index.css`, tous remplacés.
- **Créés** :
  - `src/api/` (client, types, catalogue des routes, hooks) ;
  - `src/auth/AuthContext.tsx` ;
  - `src/offline/` (crypto, vault, outbox, OfflineContext) ;
  - `src/components/` (Icon, ui) ;
  - `src/lib/` (format, labels, roles, id) ;
  - `src/app/` (App, AppShell, navigation, OfflineControl) ;
  - `src/features/` : auth, dashboard, patients, care, appointments, tele, portal, admin, notifications, profile, offline, shared ;
  - `src/styles/index.css`.
- **Modifiés** :
  - `src/main.tsx` (amorçage) ;
  - `index.html` (sans Google Fonts) ;
  - `package.json` (scripts `typecheck` et `test`, `vitest`) ;
  - `vite.config.ts` (configuration des tests).
- **Backend (1ʳᵉ intervention)** : aucune modification. Voir §10.1 pour les corrections de la 2ᵉ intervention.


## 10. Deuxième intervention : finalisation des espaces (19/12/2026)

Décisions du porteur du projet avant les travaux :
- **Temps réel** (WebSocket, SSE ou interrogation périodique) : **reporté**. Le backend déployé sur Render reste inchangé sur ce point. Une solution en frontend seul (interrogation périodique légère, sans modification du backend) est possible et sera décidée ultérieurement.
- **Messagerie patiente ↔ professionnel** : **non développée**. Le backend ne la propose pas ; le manque est documenté (§10.4).
- **Anomalies backend du §7** : **corrigées**.

### 10.1 Corrections backend (ciblées, routes existantes inchangées)

| Anomalie | Correctif | Fichier | Test de non-régression |
|---|---|---|---|
| 500 après une pièce jointe de téléexpertise | L'instantané d'historique convertit les relations plusieurs-à-plusieurs en liste d'identifiants | `apps/core/records.py` (`snapshot`) | `test_attachment_then_transition` |
| 500 sur `/dashboard/stats/` (super-admin) | Clés des répartitions converties en texte (UUID de structure) | `apps/dashboard/views.py` (`_counts`) | `test_super_admin_stats_by_structure` |
| Aucune route pour lister les spécialistes | **Nouvelle route en lecture** `GET /api/v1/teleexpertise/requests/specialists/` : réservée aux sages-femmes et infirmier·ères ; renvoie seulement `id`, `first_name`, `last_name` (ni e-mail ni téléphone) ; 403 pour les autres rôles | `apps/teleexpertise/views.py`, `serializers.py` | `test_specialists_directory` |

Le schéma `docs/api/openapi.yaml` a été régénéré (`spectacular --validate --fail-on-warn`) : seule la nouvelle route et son schéma `Specialist` ont été ajoutés.

**Déploiement** : aucune migration et aucune nouvelle dépendance. Un simple redéploiement du service Render suffit.

### 10.2 Frontend : ce qui a changé

- **Sage-femme et infirmier·ère** : nouvel accueil avec 6 indicateurs : patientes suivies, consultations du jour (et brouillons à valider), rendez-vous du jour, demandes de rendez-vous, alertes (dont critiques), téléexpertises (avis reçus, compléments demandés). Il présente aussi :
  - les dossiers nécessitant une attention (patientes en alerte, la plus grave en premier) ;
  - l'agenda chronologique ;
  - les consultations récentes ;
  - les demandes de rendez-vous des patientes ;
  - les échanges avec les spécialistes (dernière activité en premier) ;
  - les déclarations des patientes.
- **Spécialiste** : demandes adressées nommément ajoutées à la file commune, triées par urgence puis par ancienneté. Indicateurs : à prendre en charge, urgentes, avis à rédiger, compléments attendus, traitées. Listes dédiées pour chaque état.
- **Téléexpertise** :
  - pièces jointes réactivées ;
  - nouvelle carte « Pièces jointes » (téléchargement audité) ;
  - choix nominatif du spécialiste à la création ;
  - nom du spécialiste désigné affiché dans le suivi.
- **Patiente** :
  - accueil : prochain rendez-vous et demandes en attente, âge gestationnel (en SA, calculé depuis le terme saisi par l'équipe), traitements en cours, notifications non lues, dernières consultations partagées, recommandations, état de lecture de ses messages ;
  - dossier en sections : identité, coordonnées, grossesse, consultations, traitements et consignes, historique.
- **Administrateur de structure** : comptes actifs par rôle, comptes désactivés, activité récente (journal d'audit avec libellés lisibles), statistiques de la structure.
- **Super-administrateur** :
  - indicateurs : comptes patientes, professionnels actifs, sages-femmes, infirmier·ères, spécialistes, établissements ;
  - évolution sur 6 mois (consultations validées, téléexpertises, alertes) ;
  - répartition des comptes ;
  - activité récente ;
  - statistiques filtrables par structure, désormais fonctionnelles.
- **Journal d'audit** : libellé lisible de chaque action (code technique conservé en dessous) et rôle en clair.
- **Graphiques** : composants légers sans dépendance (`components/charts.tsx`), alimentés uniquement par l'API, avec la valeur exacte affichée.
- **Onglets** : passage à la ligne au lieu d'un défilement masqué. Le 13ᵉ onglet du dossier (« Accès & consentements », code de liaison) était invisible.
- **Contenus** : la recherche de mentions « démo », « maquette », « IA générée », « bientôt disponible » et d'autres textes de développement visibles n'a rien trouvé. La note interne sur la complétude des dossiers a été retirée de l'interface.

### 10.3 Tests exécutés (19/12/2026)

| Contrôle | Résultat |
|---|---|
| `pytest` backend (`--ds=config.settings.test`), avec les 3 nouveaux tests | **Tous réussis, aucun échec** (138 tests) ; `ruff` : aucun avertissement |
| `tsc --noEmit` | 0 erreur |
| `npm run build` | Réussi (JS 498 kB, 145 kB gzip) |
| Vitest | **26/26** (2 nouveaux tests : âge gestationnel depuis le terme, libellés d'audit) |
| Parcours d'intégration API, sur une pile Docker locale isolée avec des comptes `@test.local` | **116/116** |

Le parcours couvre, entre autres :
- la pièce jointe suivie d'une soumission et d'une annulation (500 avant correctif) ;
- l'annuaire des spécialistes (sans coordonnées, refusé au spécialiste et à la patiente) ;
- la demande nominative, visible par le spécialiste désigné ;
- les statistiques globales du super-admin (500 avant correctif) ;
- chaque appel des nouveaux tableaux de bord ;
- l'isolation entre structures et le refus de l'API soignant à une patiente.

Aucune donnée n'a été créée en production.

Remarque : lancés dans le conteneur de développement sans `--ds=config.settings.test`, 3 tests de `test_sync.py` échouent. Le délai de synchronisation y vaut 5 s, au lieu de 0 dans les réglages de test. Ce n'est pas un défaut du code.

### 10.4 Limites et fonctionnalités restant à développer (backend)

| Besoin de la mission | État | Ce qu'il faudrait |
|---|---|---|
| Messagerie patiente ↔ professionnel | **Absente du backend.** La patiente peut seulement transmettre des déclarations (symptômes, mesures, questions), que l'équipe marque comme lues, sans réponse écrite. | Module de conversations : modèle, permissions alignées sur le dossier, audit, routes |
| Temps réel (messages, notifications, listes) | **Non implémenté** (décision reportée). Les données se rafraîchissent après chaque action et à chaque ouverture de page. | Au choix : interrogation périodique côté frontend (sans toucher au backend), SSE ou WebSocket (Django Channels, passage en ASGI, Redis) |
| Antécédents et profil médical visibles par la patiente | `/portal/record/` ne les expose pas | Décision médicale, puis extension du sérialiseur du portail |
| Filtres et tri serveur des listes Patientes et Comptes | Recherche et pagination seulement (`search`, `page`). Comptes : filtres rôle, structure, statut. | Paramètres `ordering` et filtres côté backend. Aucun tri local présenté comme global. |
| Nombre total de dossiers patientes (super-admin) | Le super-admin n'a pas accès aux dossiers | Agrégat dédié dans `/dashboard/stats/`. L'accueil affiche les comptes patientes actifs, libellé explicite. |
| Consultations du jour | Pas de filtre par date côté API | Calculées sur les 50 consultations les plus récentes. Filtre `occurred_at` à ajouter pour un compte exact au-delà. |
| Vidéo (téléassistance) | `session_url` jamais renseigné | Intégration de visioconférence |

## 11. Polissage UI/UX et responsive (décembre 2026)

Intervention frontend uniquement : aucune route, aucun contrat d'API et aucune logique métier modifiés.

- **Système de design** (`src/styles/index.css`, source unique) : police Inter variable auto-hébergée (`@fontsource-variable/inter`, servie avec le build, repli système) ; échelle typographique centralisée `text-2xs` → `text-3xl` (19 tailles arbitraires supprimées des composants) ; champs à 16 px sur mobile (pas de zoom iOS) ; rayons, ombres et tons harmonisés.
- **Tableaux** : composant unique `DataTable` (`components/ui.tsx`) avec container queries. Sous 560 px de largeur disponible, chaque ligne devient une carte ; les colonnes secondaires se masquent selon la place réelle (pas la fenêtre). Lignes cliquables accessibles au clavier, tri côté client réservé aux listes chargées en entier (l'API ne trie pas). Utilisé pour comptes, structures, journal d'audit, patientes, téléexpertise, statistiques par professionnel, constantes et prescriptions. Filtres repliables sur mobile (`FilterBar`).
- **Sidebar** : barre de défilement masquée (défilement conservé, fondu en haut/bas), tiroir mobile avec bouton de fermeture, Échap et page figée.
- **Tableaux de bord** : 4 indicateurs au plus par profil, panneau « À traiter » (soignant), indicateurs de fonctionnement (super-admin : disponibilité API/base, accès refusés 7 j, délai moyen d'avis, alertes ouvertes). Les statistiques détaillées sont déplacées vers la nouvelle page `/statistiques` (soignants de terrain et administrateurs, mêmes droits que `/dashboard/stats/`). L'activité récente écarte les lectures du journal d'audit (elles restent dans le journal complet).
- **Dossier patiente** : navigation par sections groupées (latérale dès 1280 px, liste native groupée en dessous), nouvelle section « Informations personnelles », bandeau d'informations clés (âge, grossesse, groupe sanguin, alertes).
- **Contrôle** : audit automatisé (Chrome piloté) de chaque page de chaque profil à 1440, 1280, 1024, 768, 390 et 360 px : aucun débordement horizontal, aucun tableau qui défile, sidebar sans barre visible et menu entièrement accessible. `tsc` 0 erreur, Vitest 26/26, build OK.

## 12. Finalisation : identité visuelle, dossiers, rendez-vous, déclarations, messagerie, multi-structures (décembre 2026)

### 12.1 Décisions validées

| Sujet | Décision |
|---|---|
| N° de dossier existants | **Conservés tels quels.** Seuls les nouveaux dossiers reçoivent un numéro `CODE-PAT-000001`. |
| Code de structure | Proposé automatiquement à partir du nom (ex. « CS Test Alpha » → `CTA001`), modifiable par le super-administrateur **jusqu'au premier dossier numéroté**, puis figé. |
| Messagerie : qui écrit à qui | Personnel d'une même structure (sage-femme, infirmier·ère, administrateur) ; soignants de terrain ↔ gynécologues ; gynécologues entre eux ; patiente reliée ↔ sages-femmes et infirmier·ères de la structure de son dossier ; super-administrateur ↔ administrateurs. Toute autre paire est refusée par le serveur. |
| Temps réel | **Actualisation automatique** côté frontend (conversation ouverte : 10 s ; liste, compteurs et notifications : 30 s ; listes métier : 60 s), uniquement onglet visible. Aucun WebSocket, aucune modification d'infrastructure. |

### 12.2 Backend — modifications (toutes couvertes par des tests)

**Numérotation des dossiers (`structures`, `patients`)**
- `Structure.code` (unique, 3 à 10 caractères `A-Z0-9`) et `Structure.patient_sequence` (compteur, non éditable). Champ `code_locked` exposé en lecture.
- `allocate_record_number()` : verrou `SELECT … FOR UPDATE` sur la structure, incrément, saut des numéros déjà pris par un ancien dossier, dans une transaction. Appelé par `Patient.save()` à la création (API en ligne **et** synchronisation hors ligne).
- `record_number` devient **lecture seule** dans l'API : un numéro envoyé par le client est ignoré. Contrainte d'unicité `(structure, record_number)` conservée.
- Transfert : le numéro est permanent ; son préfixe garde la trace de la structure d'origine.
- Migration `structures/0002_structure_code` : ajoute les champs, attribue un code à chaque structure existante, puis rend `code` unique. Aucun dossier existant n'est modifié.

**Journal d'audit (`audit`)**
- Nouveau champ `AuditLog.structure` : structure du dossier concerné (via `patient_id` ou la ressource `patient`), sinon structure de l'acteur. Résolu à l'écriture dans `audit.services.record`.
- Migration `audit/0003_auditlog_structure` : ajoute la colonne puis la renseigne pour l'historique. Le trigger d'ajout seul est désactivé **uniquement le temps de remplir cette colonne nouvelle et vide**, puis réactivé dans la même transaction. Aucune autre colonne n'est touchée et aucune ligne n'est supprimée. Le trigger a été vérifié actif après migration.
- Cloisonnement côté serveur : un administrateur voit les évènements rattachés à sa structure (y compris les accès externes à ses dossiers, ex. téléexpertise) et les actions de ses comptes, jamais ceux d'une autre structure. Le filtre `structure` est ignoré pour lui. Le super-administrateur voit tout et peut filtrer par structure.
- Nouveaux filtres : `structure`, `actor_role`, `search`. Nouveau détail `GET /audit/logs/{id}/`, lui-même journalisé (`audit.read`).
- Les transitions d'état (`records.transition`) consignent désormais `from` / `to` (valeurs codées, sans contenu médical).

**Notifications (`notifications`)**
- Contexte figé à la création : `actor`, `actor_role`, `structure`, `record_number` (identifiant pseudonyme, jamais le nom), `status`. Nouveaux types `message` et `declaration`.
- `notify()` accepte `actor`, `patient`, `structure_id`, `status` et exclut automatiquement l'auteur. Tous les appels existants ont été complétés : alertes, rendez-vous, références, accès d'urgence, déclarations, téléexpertise.
- Filtres : `kind` (liste), `read`, `unread`, `from`, `to`. Migration `notifications/0002_notification_context`.
- La déclaration d'une patiente produit une notification de type `declaration` (auparavant `record`). Le test correspondant a été mis à jour.

**Messagerie (nouvelle application `messaging`)**
- Modèles `Conversation` (une seule par paire, clé déterministe), `Participant` (`last_read_at`), `Message` (non modifiable et non supprimable par l'API).
- Routes sous `/api/v1/messaging/conversations/` : liste (avec recherche), ouverture ou reprise d'une conversation (`POST {user}`), détail, `messages/` (GET avec `after` / `before`, POST pour envoyer), `read/`, `contacts/`, `unread-count/`.
- Règle de relation vérifiée à l'ouverture **et** à chaque envoi. Un non-participant reçoit une 404.
- Le contenu n'est jamais recopié dans la notification ni dans l'audit (`message.send` ne trace que les identifiants).
- Lire une conversation marque lues ses notifications « nouveau message ».
- Pièces jointes : **non prises en charge** dans cette version ; aucun bouton n'est affiché.

**Rendez-vous (`appointments`)**
- Champs ajoutés : `reference` (`RDV-` + 8 caractères dérivés de l'identifiant, sans stockage), `patient_record_number`, `patient_name`, `handled_by` / `handled_by_name`, `requested_by_name` / `requested_by_role`.
- Filtres : `status` (liste), `from` / `to` (créneau retenu, sinon souhaité), `structure`, `handled_by`, `patient`, `search` (n° de dossier, nom, motif, référence). Tri `ordering` côté serveur.
- `GET /appointments/stats/` : aujourd'hui, en attente, confirmés à venir, annulés, dans le périmètre du compte.
- `GET /appointments/{id}/history/` : historique des statuts reconstitué depuis le journal d'audit (ajout seul).
- Annulation : `reason` **obligatoire pour la structure**, facultatif pour la patiente, conservé dans `response_note`.

**Déclarations (`care/self-reports`)**
- Catégories inchangées (symptôme, mesure, question, information) : aucune nouvelle catégorie métier.
- Vue soignant enrichie : référence `DEC-…`, statut lisible (`pending` / `reviewed`), n° de dossier, patiente, structure d'origine, auteur, personne ayant pris en compte.
- Filtres `reviewed`, `category`, `from` / `to`, `search`. La liste et le détail sont désormais journalisés. La prise en compte est journalisée (`from` / `to`) et notifie la patiente.

**Dossier patiente** : `structure_name`, `structure_code`, `created_by_name`, `created_by_role` exposés en lecture.

**OpenAPI** : `docs/api/openapi.yaml` régénéré ; `spectacular --validate --fail-on-warn` se termine avec le code 0, sans avertissement.

### 12.3 Frontend — modifications

- **Identité visuelle** : jetons du thème remplacés dans `src/styles/index.css`. Prune / aubergine pour `brand`, vieux rose très clair pour `accent`, nouveau vert sauge `sage` (ton `sage` ajouté aux badges, indicateurs et graphiques), fonds blanc cassé, texte anthracite. Les couleurs d'état restent distinctes. Tous les composants héritent des jetons, il n'existe aucune couleur codée en dur hors du thème. `theme-color` mis à jour.
- **Icônes** : le jeu SVG maison est conservé (trait homogène, sans dépendance) et complété (`messages`, `droplet`, `medical`, `hospital`, `calendarCheck`, `fileText`, `checkCheck`). Aucun emoji.
- **Messagerie** (`/messagerie`, `/messagerie/:id`, entrée de menu pour tous les profils, compteur de non-lus) :
  - liste des conversations (recherche, interlocuteur, rôle, structure, dernier message, date, non-lus) ;
  - fil de discussion (regroupement par jour, envoyé / lu, messages précédents) ;
  - zone de saisie (Entrée pour envoyer) ;
  - fenêtre « Nouvelle conversation » limitée aux contacts autorisés par le serveur ;
  - en mobile, la liste ou le fil s'affiche en plein écran.
- **Rendez-vous** :
  - indicateurs (aujourd'hui, en attente, confirmés à venir, annulés) ;
  - tableau (date et heure, référence, n° de dossier, patiente, structure, professionnel, motif, statut) ;
  - recherche, filtres (statut, période, « mes rendez-vous », structure pour la patiente) et tri serveur ;
  - fiche détaillée avec historique des statuts et actions selon le rôle ; annulation avec motif ;
  - vue **calendrier jour / semaine / mois**.
- **Déclarations** : tableau filtrable (référence, n° de dossier, type, structure d'origine, auteur, date, statut), fiche détaillée avec historique de traitement, prise en compte. Côté patiente, la page est renommée « Mes déclarations » et la messagerie est accessible depuis l'accueil.
- **Notifications** :
  - auteur, rôle, structure, n° de dossier, type et statut affichés ;
  - filtres par type et période, onglets « Non lues », « Lues », « Historique complet » ;
  - ouverture directe de l'élément concerné (`src/lib/notifications.ts`), y compris depuis le menu de la barre supérieure.
- **Journal d'audit** :
  - recherche, catégories d'action (préfixes réellement écrits par le backend), rôle et période ;
  - filtre établissement pour le super-administrateur ;
  - colonne établissement ;
  - fiche détaillée avec raccourci « Actions de cet utilisateur ».
- **Dossier patiente** : en-tête avec n° de dossier et structure de suivi ; identité avec structure (code), auteur et date de création, dernière modification.
- **Formulaire patiente** : la saisie du n° de dossier est supprimée (numéro attribué par le serveur). Hors ligne, le numéro est attribué à la synchronisation.
- **Structures** : colonne et champ « Code », verrouillés une fois des dossiers numérotés.
- Hook `usePolling` : actualisation périodique suspendue quand l'onglet est masqué.

### 12.4 Ce qui n'existe pas (non simulé)

- Pas de temps réel serveur (WebSocket / SSE) : actualisation périodique documentée ci-dessus.
- Pas de pièces jointes dans la messagerie.
- Pas de photo de patiente ni de « professionnel référent » dans le modèle : l'en-tête affiche l'auteur du dossier, sans inventer de champ.
- Pas de statut de dossier au-delà de ceux du modèle.

### 12.5 Mise en production (à faire par l'équipe, rien n'a été exécuté en production)

1. Sauvegarder la base Neon (branche ou instantané) **avant** toute migration.
2. Déployer le backend, puis exécuter `python manage.py migrate`. Migrations concernées : `structures.0002`, `audit.0003`, `notifications.0002`, `messaging.0001`.
3. Vérifier les codes attribués aux structures (page Structures, super-administrateur) et les corriger si besoin **avant** de créer le premier nouveau dossier.
4. Déployer le frontend.
5. Le rôle de base de données utilisé pour la migration doit pouvoir exécuter `ALTER TABLE … DISABLE/ENABLE TRIGGER` sur `audit_auditlog` (propriétaire de la table).

### 12.6 Résultats des tests (exécutés localement le 19/12/2026, environnement Docker de test)

- Backend : `pytest` → **180 réussis, 0 échec**. Nouveaux fichiers de test :
  - `test_record_numbers.py` : numérotation dans deux structures, concurrence sur 8 fils sans doublon, anciens numéros conservés, verrouillage du code ;
  - `test_audit_isolation.py` : isolation entre les structures A et B, vue globale du super-administrateur, détail, recherche ;
  - `test_messaging.py` : règles de relation, non-participants, non-lus, notification sans contenu ;
  - `test_appointments_list.py` ;
  - `test_declarations.py`.
- `ruff check` / `ruff format` : OK. `makemigrations --check` : aucune migration manquante. OpenAPI validé sans avertissement.
- Frontend : `tsc --noEmit` 0 erreur, Vitest 26/26, `vite build` OK (avertissement préexistant sur la taille du bundle).
- Audit visuel automatisé (1440, 1280, 1024, 768, 390 et 360 px, 5 profils, pages messagerie comprises) : aucun débordement horizontal.

## 13. Refonte UI/UX avancée — étapes 1 à 3 (décembre 2026)

### 13.1 Constats de l'analyse
- Le dépôt distant ne contenait aucune modification frontend concurrente : aucun conflit avec l'autre développeur.
- Le design system est déjà centralisé (`src/styles/index.css`, `ui.tsx`). Une seule version de chaque composant.
- Barre de défilement de la sidebar : déjà masquée, défilement conservé à la souris, au clavier et au toucher.
- Points à améliorer :
  - liste des patientes sans tri ni filtres et sans colonne structure ;
  - liste de téléexpertise sans filtre d'urgence ni tri par urgence ;
  - messagerie sans état « en cours d'envoi » ni « non envoyé », et sans gestion de la coupure ;
  - changements de statut définitifs (honoré, absence) sans confirmation ;
  - bundle JavaScript unique de 514 kB.

### 13.2 Modifications
- **Palette** : alignée sur la direction artistique demandée, en remplacement de la palette prune de la §12 :
  - violet profond `#49305F` (actions principales, `brand-600`) ;
  - mauve `#8063A0` (interactions, focus, `brand-500`) ;
  - lavande `#E9DFF1` (`brand-100`) ;
  - fond blanc lavande `#F8F5FA` ;
  - vert sauge `#A7B9A5` (`sage-500`) ;
  - texte anthracite `#34303A`.
- **Backend `GET /patients/`** : tri `ordering` (`last_name`, `record_number`, `created_at`, `updated_at`) et filtres `account=true|false`, `origin=own|shared`. Test ajouté : accès par identifiant au dossier d'une autre structure refusé (lecture, synthèse, modification).
- **Backend `GET /teleexpertise/requests/`** :
  - filtres `status` et `priority` à valeurs multiples ;
  - tri `ordering=urgency` ;
  - champs `patient_record_number`, `requester_name`, `requester_structure_name`, `specialist_name` sur la vue complète.
  - La vue réduite de la file commune est inchangée : ni identité ni résumé avant prise en charge.
- **Patientes** : tri, filtres rattachement et espace patiente, colonnes structure et mise à jour, état vide avec action.
- **Téléexpertise** : filtres urgence et statut, tri « urgentes d'abord » (par défaut pour le spécialiste), n° de dossier, structure et spécialiste ou demandeur, actualisation automatique.
- **Messagerie** :
  - le message s'affiche « Envoi en cours… » jusqu'à la confirmation du serveur ;
  - en cas d'échec, « Non envoyé » avec « Réessayer » et « Abandonner » ;
  - quand le résultat est incertain, la conversation est relue avant un nouvel essai, pour éviter les doublons ;
  - hors connexion, l'envoi est désactivé avec un message explicite. Rien n'est conservé sur l'appareil.
- **Rendez-vous** : confirmation obligatoire avant « Honoré » et « Absence ».
- **Performance** : pages chargées à la demande (`React.lazy`). Le bundle principal passe de 514 kB à 371 kB.

### 13.3 Non disponible dans le backend (non simulé)
- Statut de dossier patient, photo, professionnel référent.
- Pièces jointes dans la messagerie.
- Temps réel serveur.

### 13.4 Vérifications
- Backend 183 tests réussis. OpenAPI validé sans avertissement.
- Frontend : `tsc` 0 erreur, Vitest 26/26, build OK.
- Audit visuel : 260 contrôles sur 6 largeurs et 5 profils, sans débordement.

## 14. Étape 4 — dossier patiente et tableau de bord sage-femme

**Constats**
- La synthèse du dossier n'affichait pas les examens récents, pourtant renvoyés par `/patients/{id}/record/` (`recent_exams`).
- « Terme prévu » restait vide lorsque seule la DDR était saisie.
- Aucun accès aux rendez-vous depuis le dossier.
- `/appointments/` trie par défaut du plus lointain au plus proche (`-slot`) : avec une pagination, les listes « à venir » (tableau de bord, espace patiente) pouvaient omettre les rendez-vous les plus proches.
- Tableau de bord : le compteur « Demandes en attente » ne comptait pas les demandes d'avis en attente d'un spécialiste, ce qui prêtait à confusion.

**Modifications (frontend uniquement, aucun contrat API modifié)**
- Synthèse du dossier :
  - cartes « Derniers examens » et « Prochains rendez-vous » ;
  - action « Fixer » qui réutilise la fenêtre existante, patiente présélectionnée ;
  - motif des orientations, avec un lien vers la section.
- Terme estimé (DDR + 280 j, règle de Naegele), affiché et libellé comme tel uniquement si aucun terme n'a été saisi.
- Rendez-vous à venir demandés avec `ordering=date` (dossier, tableau de bord soignant, espace patiente).
- Tableau de bord soignant :
  - compteur renommé « Actions en attente » (rendez-vous, déclarations, retours d'avis) ;
  - nombre de demandes actives et de demandes chez un spécialiste ;
  - nom de la patiente sur chaque demande d'avis.

**Vérifications** : `tsc` sans erreur, Vitest 26/26, build OK. Audit visuel sage-femme 110/110 et patiente 48/48, sans débordement. Captures du dossier à 1440 et 390 px et de la fenêtre de rendez-vous relues.

## 15. Étape 5 — détail d'une demande de téléexpertise

**Constats**
- L'en-tête ne permettait pas d'identifier la patiente ni le demandeur.
- L'icône « étincelle » de la carte « Avis du spécialiste » évoquait une génération automatique, ce que la charte exclut.
- Le suivi était une simple liste de dates.
- Les échanges ne se rafraîchissaient pas.
- Une erreur réseau ponctuelle remplaçait toute la page par un écran d'erreur.
- Le spécialiste voyait un bouton « Dossier de … » avant la prise en charge, alors que le backend refuse cet accès tant que la demande n'est pas acceptée.
- Sur mobile, les actions du demandeur n'apparaissaient qu'après tout le résumé clinique.

**Modifications (frontend uniquement, champs déjà exposés par l'API)**
- En-tête : patiente, n° de dossier (`patient_record_number`), structure et demandeur (`requester_name`).
- Nom du spécialiste lu depuis `specialist_name`.
- Carte « Suivi » : demandeur, spécialiste et frise des étapes datées par le serveur (créée, soumise, prise en charge, avis rendu, clôturée ou annulée), avec l'étape en attente signalée, y compris aux lecteurs d'écran.
- Échanges actualisés toutes les 15 s tant qu'ils sont ouverts, et la demande toutes les 30 s tant qu'elle est active (onglet visible uniquement).
- Envoi désactivé hors connexion, le texte saisi étant conservé.
- En cas d'échec d'actualisation, les dernières données restent affichées avec un avertissement et « Réessayer ».
- Lien vers le dossier masqué pour le spécialiste tant que la demande n'est pas prise en charge.
- Mobile et tablette : la carte « Actions » (ou « Votre avis ») passe avant le détail.
- Icône de l'avis remplacée par une icône médicale.

**Non vérifié dans cette étape** : le circuit complet (prise en charge → échanges → avis → clôture) sera rejoué dans l'étape des parcours de bout en bout, pour ne pas modifier les données de test avant celle-ci.

**Vérifications** : `tsc` sans erreur, Vitest 26/26, build OK. Captures relues : demandeur à 1440 et 390 px, gynécologue désigné à 1440 px.

## 16. Étape 6 — espaces gynécologue, administration et super-administration

**Constats**
- Graphique « Évolution de l'activité » : depuis la nouvelle palette, les séries « Consultations validées » et « Téléexpertises soumises » avaient la même couleur.
- « Activité récente » (admin, super-admin) était saturée d'affichages de listes, malgré son sous-titre.
- Plusieurs codes d'action du journal s'affichaient sans traduction (`record`, `timeline`, `confirm`, `send`, `message`…).
- Tableau de bord gynécologue : les demandes nominatives affichaient « Téléexpertise » au lieu de la structure demandeuse.
- Espace patiente : l'état « compte non relié » est clair. L'espace relié sera vérifié lors des parcours de bout en bout.

**Modifications (frontend uniquement)**
- Couleurs des graphiques :
  - séries en violet profond, sauge et ambre ;
  - barres « sage-femme » en violet profond et « infirmier·ère » en sauge.
- « Activité récente » :
  - lit les 100 dernières entrées (`page_size`, déjà accepté par l'API, plafonné à 100) ;
  - écarte les affichages de listes et les lectures du journal (le journal complet les conserve) ;
  - sous-titre corrigé.
- Libellés français ajoutés pour toutes les actions effectivement journalisées par le backend (relevé sur la base locale et dans le code) : synthèse, chronologie et profil consultés, confirmation, refus, rendez-vous honoré, absence, conversation ouverte, envoi, réception, message, et l'entité « Messagerie ».
- Lignes de téléexpertise : nom de la patiente côté soignant, structure demandeuse côté spécialiste.

**Vérifications** : `tsc` sans erreur, Vitest 26/26, build OK. Audit visuel gynécologue, admin et super-admin : 104 vérifications sans débordement. Seul échec, déjà connu : « gyn @tele : introuvable », le gynécologue de test n'ayant aucune demande à ouvrir depuis la liste par défaut.

## 17. Étape 7 — parcours de bout en bout et rapport final de la refonte

### 17.1 Parcours rejoués (environnement local uniquement)
Script HTTP passant par le proxy Vite, comme le frontend, avec les comptes de test locaux. **39 vérifications sur 39 réussies** :
- **Dossier**
  - création par la sage-femme ;
  - numéro généré par le serveur (`CTA001-PAT-000001`, puis `…000002`, sans doublon) ;
  - numéro imposé par le client ignoré ;
  - recherche par numéro.
- **Consultation** : saisie, validation, visible dans la synthèse.
- **Rendez-vous** : fixé depuis le dossier, listé par date croissante.
- **Téléexpertise**
  - création nominative et soumission après relecture ;
  - dossier inaccessible au spécialiste avant prise en charge (404), puis lisible ;
  - aucune écriture du spécialiste (403) ;
  - demande et apport de compléments, avis, clôture avec décision finale, historique conservé.
- **Notifications** : spécialiste et demandeur notifiés. Aucun texte médical (question, constantes, avis) ni nom de patiente dans les titres et corps.
- **Cloisonnement**
  - une autre structure reçoit 404 sur le dossier, la synthèse, la demande d'avis et la consultation, et le dossier est absent de ses recherches ;
  - l'admin de structure n'a pas accès au contenu médical (403), mais voit la création du dossier dans son journal.
- **Espace patiente**
  - code de liaison à usage unique (réutilisation refusée, 409) ;
  - dossier lisible et rendez-vous visibles ;
  - aucun accès aux autres dossiers ni au journal (403).

Captures relues après le parcours :
- demande clôturée, frise complète ;
- notifications de la sage-femme ;
- espace patiente relié (1440 et 390 px) ;
- liste des rendez-vous de la patiente.

### 17.2 Anomalie trouvée et corrigée (backend)
- **Symptôme** : une patiente ne voyait pas un rendez-vous fixé par sa structure **avant** la liaison de son compte. `patient_account` est figé à la création et restait vide.
- **Correction** (`apps/appointments/views.py`) :
  - la patiente voit les rendez-vous qu'elle a demandés et ceux de son propre dossier (`Q(patient_account=user) | Q(patient__user=user)`) ;
  - la notification d'un rendez-vous fixé vise le compte relié au dossier.
- **Portée** : la route et le format de réponse sont inchangés, aucune migration. Le périmètre reste strictement le dossier de la patiente.
- **Test de non-régression** : `test_patient_sees_appointment_fixed_before_account_link`.

### 17.3 Correction d'interface
Le pied de la carte « Échanges » d'une demande close indique désormais que l'échange est conservé en lecture seule.

### 17.4 Fonctionnalités non disponibles (non simulées)
- Vidéo / téléassistance en direct : champs de session jamais renseignés par l'API.
- SMS, double authentification.
- Temps réel serveur : actualisation périodique uniquement, onglet visible.
- Pièces jointes dans la messagerie directe.
- Statut de dossier, photo, professionnel référent.
- Complétude des dossiers : critères à définir.
- Alertes automatiques par protocole.
- Synchronisation descendante hors ligne : la consultation hors ligne se limite aux copies chiffrées déjà ouvertes, et la saisie hors ligne passe par la file `sync/push`.
- Analyse automatisée (`ai_findings`) : non présentée.

### 17.5 Vérifications finales
- Backend : 184 tests réussis. Formatage `ruff` repris pour la ligne ajoutée.
- Frontend : `tsc` 0 erreur, Vitest 26/26, build OK (bundle principal 372 kB, contre 514 kB avant la refonte).

### 17.6 Mise en production (à réaliser par l'équipe, aucune action effectuée par l'assistant)
1. Sauvegarde Neon.
2. `python manage.py migrate` : migrations de la mission 4 (`structures.0002`, `audit.0003`, `notifications.0002`, `messaging.0001`) ; cette refonte n'en ajoute aucune.
3. Contrôle des codes de structure (super-admin).
4. Déploiement du backend, puis du frontend.
5. Contrôle rapide des parcours ci-dessus avec de vrais comptes, sans donnée fictive.

## 18. Téléassistance vidéo (JaaS / 8x8)

Décision du chef de projet (28/12/2026) : JaaS, de préférence à un Jitsi auto-hébergé (serveur à maintenir, incompatible avec Render) ou à un lien externe saisi à la main (aucun contrôle sur qui reçoit le lien). L'intégration de meet.jit.si dans une page n'est plus prise en charge par Jitsi. **Impact** : la vidéo transite par l'infrastructure de 8x8 et devient payante au-delà de l'offre gratuite (25 utilisateurs actifs par mois, conditions à vérifier avant le pilote).

### 18.0 Activer la vidéo en production
1. Créer un compte sur la console JaaS (https://jaas.8x8.vc), puis générer une clé API dans **API Keys** et télécharger la clé privée (PEM).
2. Dans Render (service backend), renseigner :
   - `JAAS_APP_ID` : l'AppID (`vpaas-magic-cookie-…`) ;
   - `JAAS_API_KEY_ID` : l'identifiant complet de la clé (`vpaas-magic-cookie-…/xxxxxx`) ;
   - `JAAS_PRIVATE_KEY` : le contenu du PEM, sur plusieurs lignes ou avec des `\n`.
3. Redéployer le backend. Le nouveau paquet `cryptography` est installé par `requirements/base.txt`. Vérifier ensuite que `GET /api/v1/teleexpertise/requests/video-status/` renvoie `"enabled": true`.
4. Dans la console JaaS, désactiver aussi l'enregistrement et la diffusion au niveau du compte, et vérifier que l'entrée dans les salles exige un jeton.
5. Faire un essai réel entre un compte sage-femme et un compte gynécologue.

Ne jamais versionner la clé privée. En cas de fuite, la révoquer dans la console JaaS. Variables facultatives : `JAAS_TOKEN_TTL_MINUTES` (120), `TELEASSISTANCE_JOIN_EARLY_MINUTES` (30).

### 18.1 Backend
- `apps/teleexpertise/video.py` :
  - salle privée au nom aléatoire ;
  - jeton RS256 limité à la salle, de courte durée (120 min par défaut) ;
  - enregistrement, diffusion, transcription, appels et envoi de fichiers désactivés ;
  - spécialiste modérateur ; ni e-mail ni photo dans le jeton.
- Routes (contrat OpenAPI régénéré, aucune migration) :
  - `GET /teleexpertise/requests/video-status/` : disponibilité, sans secret ;
  - `POST` et `DELETE /teleexpertise/requests/{id}/session/` : planifier, replanifier ou annuler (spécialiste en charge) ;
  - `POST /teleexpertise/requests/{id}/session/join/` : jeton d'entrée (soignant demandeur ou spécialiste en charge), réponse `Cache-Control: no-store`.
- Règles :
  - séance possible uniquement pendant la prise en charge ;
  - planification entre maintenant et 30 jours ;
  - salle ouverte 30 min avant l'heure ;
  - une annulation rend l'ancienne salle inutilisable ;
  - sans configuration, réponse 503 `video_not_configured`.
- Traçabilité et notifications : `session_schedule`, `session_cancel` et `session_join` sont journalisés. Le demandeur est notifié sans contenu médical.
- Dépendance ajoutée : `cryptography==51.0.1`, nécessaire à la signature RS256.

### 18.2 Frontend
- Carte « Téléassistance » en tête du détail d'une demande :
  - date de la séance et état de la salle ;
  - « Rejoindre la séance » ;
  - planifier, replanifier ou annuler (spécialiste en charge) ;
  - avertissement explicite si la vidéo n'est pas configurée ;
  - blocage hors connexion.
- Salle plein écran :
  - API JaaS chargée uniquement depuis `https://8x8.vc/` ;
  - page de vérification du micro et de la caméra, nom professionnel pré-rempli ;
  - message de connexion, écran d'erreur avec « Réessayer », bouton « Quitter la séance » ;
  - jeton gardé en mémoire uniquement.
- Tableaux de bord sage-femme et gynécologue : bloc « Séances de téléassistance », affiché seulement s'il existe une séance planifiée.

### 18.3 Vérifications
- Backend : 191 tests réussis, dont 7 nouveaux (`tests/test_teleassistance.py`) :
  - format et signature du jeton vérifiés avec la clé publique ;
  - restrictions par rôle et par structure ;
  - fenêtre d'ouverture ;
  - annulation et nouvelle salle ;
  - refus hors prise en charge ;
  - audit et notification.
- `ruff` OK, OpenAPI validé.
- Frontend : `tsc` 0 erreur, Vitest 26/26, build OK.
- Essai réel dans Chrome avec une clé locale jetable et un AppID fictif :
  - planification et jeton : OK ;
  - le script 8x8 se charge ;
  - le cadre reçoit les autorisations caméra et micro ;
  - la page de vérification s'affiche en français avec le nom pré-rempli.
- **Non vérifié** : l'entrée effective dans une salle, qui exige un vrai compte JaaS (AppID et clé). Ce test reste à faire une fois les variables renseignées sur Render.

La ligne « Vidéo / téléassistance en direct » de la liste des fonctionnalités non disponibles (§5, §17.4) est donc remplacée par : **disponible dès que JaaS est configuré**.
