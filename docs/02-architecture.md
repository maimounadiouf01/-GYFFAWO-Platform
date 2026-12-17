# Architecture technique — GYFFAWO

## 1. Vue globale : monolithe modulaire

Un seul déploiement Django, découpé en modules métier (`backend/apps/*`). Pas de microservices au MVP (ADR-0001) : l'équipe est petite, le domaine évolue, et dossier médical, historique et audit doivent s'écrire dans la même base, de façon transactionnelle. Les modules IA et visioconférence sont isolés derrière des interfaces pour pouvoir être extraits plus tard.

```mermaid
flowchart TB
  subgraph Clients
    PAT["Patiente"]; SF["Sage-femme / Infirmier·ère"]; GYN["Gynécologue"]; ADM["Admin / Super-admin"]
  end
  Clients --> PWA["PWA React + TypeScript + Tailwind<br/>IndexedDB chiffrée · file d'opérations · service worker"]
  PWA -- "HTTPS · JWT (accès en mémoire) · cookie HttpOnly (refresh)" --> NGINX["Nginx : TLS, gzip, limites<br/>(à ajouter au déploiement)"]
  NGINX --> API
  subgraph API["Backend Django — API REST /api/v1/"]
    direction TB
    V["Vues DRF : validation, permission de vue"]
    P["Politiques d'objet (patients.policies)"]
    S["Services (écritures) · sélecteurs (lectures)"]
    V --> P --> S
  end
  S --> PG[("PostgreSQL<br/>données · historique · audit · cache · séquence sync")]
  S --> FILES[("Stockage privé des fichiers<br/>volume → S3 compatible")]
  S -. "phase 3" .-> Q["Celery + Redis : SMS / WhatsApp / rappels"]
  S -. "phase 4" .-> VIDEO["Jitsi : téléassistance vidéo"]
  S -. "après validation clinique" .-> AI["Assistant IA (module → service FastAPI si besoin)"]
```

Traits pleins = implémenté ; pointillés = phases ultérieures.

## 2. Modules du backend

| Module | Responsabilité | Modèles principaux |
|---|---|---|
| `core` | Socle : UUID, versionnement, séquence de synchronisation, historique, erreurs, vues génériques | `SyncedModel`, `ClinicalEntry` (abstraits), `RecordRevision` |
| `accounts` | Comptes, rôles, authentification, inscription patiente, gestion des comptes | `User` |
| `structures` | Postes, centres de santé, hôpitaux | `Structure` |
| `patients` | **Profil administratif** de la patiente, liaison compte ↔ dossier, consentements, accès exceptionnel, **politique d'accès centrale** | `Patient`, `PatientLinkCode`, `Consent`, `EmergencyAccess` |
| `care` | **Dossier médical** et suivi prénatal, orientations et références, carnet numérique, chronologie | `MedicalProfile`, `Antecedent`, `Pregnancy`, `Consultation`, `VitalSigns`, `ExamResult`, `Prescription`, `CareInstruction`, `PatientSelfReport`, `Referral` |
| `alerts` | Alertes et signes de danger (signalés par un professionnel) | `MedicalAlert` |
| `documents` | Fichiers médicaux privés (type vérifié, empreinte, téléchargement audité) | `Document` |
| `teleexpertise` | Demandes d'avis, résumé clinique, échanges, avis du spécialiste | `TeleexpertiseRequest`, `TeleexpertiseMessage`, `SpecialistOpinion` |
| `appointments` | Rendez-vous (demande de la patiente → confirmation par la structure) | `Appointment` |
| `notifications` | Notifications in-app (sans donnée médicale) | `Notification` |
| `portal` | **Espace patiente** : vues filtrées sur ce qui lui est destiné | — (lit les autres modules) |
| `sync` | Synchronisation hors ligne : envoi d'opérations, récupération des changements | `SyncOperation` |
| `dashboard` | Indicateurs agrégés (§4.5 du cahier des charges) | — |
| `audit` | Journal immuable des accès et actions | `AuditLog` |

L'orientation et la référence (`Referral`) sont regroupées dans `care`, car une orientation est une décision du dossier. Les documents ont leur propre module, car ils sont partagés par `care`, `teleexpertise` et `portal`.

### Couches et règles de dépendance

| Couche | Fichiers | Rôle | Interdit |
|---|---|---|---|
| Présentation | `views.py`, `serializers.py`, `urls.py` | HTTP, validation des entrées, permission de vue | logique métier |
| Politique | `policies.py` | Qui accède à **quel** objet | effets de bord |
| Application | `services.py` (écritures), `selectors.py` (lectures), `core/records.py` | Cas d'usage, transactions, historique, audit, notifications | accès HTTP direct |
| Données | `models.py` | Structure et invariants (contraintes en base) | appels à d'autres modules |

`core/records.py` concentre les écritures génériques (création, mise à jour versionnée, annulation, transition d'état). REST **et** synchronisation passent par ce même chemin : mêmes contrôles, même historique, même audit.

## 3. Modèle de données

```mermaid
erDiagram
  STRUCTURE ||--o{ USER : "rattache"
  STRUCTURE ||--o{ PATIENT : "suit"
  USER |o--o| PATIENT : "compte patiente (via code)"
  PATIENT ||--o{ CONSENT : ""
  PATIENT ||--o| MEDICAL_PROFILE : ""
  PATIENT ||--o{ ANTECEDENT : ""
  PATIENT ||--o{ PREGNANCY : ""
  PATIENT ||--o{ CONSULTATION : ""
  PREGNANCY |o--o{ CONSULTATION : ""
  CONSULTATION |o--o{ VITAL_SIGNS : ""
  CONSULTATION |o--o{ EXAM_RESULT : ""
  CONSULTATION |o--o{ PRESCRIPTION : ""
  CONSULTATION |o--o{ CARE_INSTRUCTION : ""
  CONSULTATION |o--o{ MEDICAL_ALERT : ""
  PATIENT ||--o{ DOCUMENT : ""
  PATIENT ||--o{ SELF_REPORT : "déclaré par la patiente"
  PATIENT ||--o{ REFERRAL : ""
  STRUCTURE ||--o{ REFERRAL : "accueil"
  PATIENT ||--o{ TELEEXPERTISE_REQUEST : ""
  TELEEXPERTISE_REQUEST ||--o{ MESSAGE : ""
  TELEEXPERTISE_REQUEST ||--o{ OPINION : "avis du spécialiste"
  TELEEXPERTISE_REQUEST }o--o{ DOCUMENT : "pièces jointes"
  STRUCTURE ||--o{ APPOINTMENT : ""
  USER ||--o{ APPOINTMENT : "patiente"
  USER ||--o{ NOTIFICATION : ""
```

Conventions communes à toute donnée du dossier (`ClinicalEntry`) :

- `id` UUID, **générable par le terminal** (création hors ligne) ;
- `version` incrémentée à chaque écriture : une mise à jour exige la version connue du client, sinon 409 ;
- `sync_seq` : position dans le flux de changements (séquence PostgreSQL, indépendante des horloges des terminaux) ;
- `status` = `active` ou `entered_in_error` : **aucune suppression** de donnée médicale, l'annulation est motivée et tracée ;
- `recorded_by`, `created_at`, `updated_at` ;
- chaque modification archive l'état antérieur dans `RecordRevision` (consultable via `.../history/`).

Contraintes garanties par la base de données : une seule grossesse « en cours » active par patiente, un seul profil médical actif, un numéro de dossier unique par structure, un rendez-vous rattaché au moins à une patiente.

## 4. Rôles et permissions

Deux verrous successifs, refus par défaut, vérifiés côté serveur pour **chaque** opération :

1. **Permission de vue** (`accounts/permissions.py`) : ce rôle peut-il utiliser ce point d'accès ?
2. **Politique d'objet** (`patients/policies.py`, `teleexpertise/policies.py`) : peut-il accéder à cet enregistrement ?

Un objet hors périmètre renvoie **404** (on ne révèle pas son existence) ; un rôle non autorisé renvoie **403**, journalisé.

| Capacité | Patiente | Sage-femme | Infirmier·ère | Gynécologue | Admin | Super-admin |
|---|---|---|---|---|---|---|
| Son compte, son profil | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Espace patiente `/portal/` (données destinées à la patiente) | ✅ dossier relié | — | — | — | — | — |
| Demander, annuler un rendez-vous | ✅ | — | — | — | — | — |
| Gérer les rendez-vous de la structure | — | ✅ | ✅ | — | — | — |
| Lire un dossier médical | ❌ | ✅ structure + patientes référées | ✅ idem | ✅ demande **acceptée** (jusqu'à 30 j après clôture) | ❌ | 🔒 accès exceptionnel uniquement |
| Écrire dans le dossier | ❌ (auto-déclarations distinctes) | ✅ | ✅ | ❌ (avis seulement) | ❌ | ❌ |
| Prescrire | ❌ | ✅ (paramétrable) | ❌ (paramétrable) | ❌ | ❌ | ❌ |
| Créer et soumettre une demande de téléexpertise | ❌ | ✅ | ✅ | — | ❌ | ❌ |
| File d'attente des demandes (vue réduite, sans résumé) | — | — | — | ✅ | — | — |
| Accepter une demande, rendre un avis | — | — | — | ✅ | — | — |
| Gérer les comptes | — | — | — | — | ✅ sa structure (soignants, gynécologues) | ✅ tous (sauf création de super-admin) |
| Gérer les structures | — | — | — | — | lecture | ✅ |
| Journal d'audit | — | — | — | — | ✅ acteurs de sa structure | ✅ tout |
| Tableau de bord (agrégats) | — | ✅ structure | ✅ structure | — | ✅ structure | ✅ global |

**Super-administrateur et données de santé.** Le super-administrateur n'a **aucun** accès par défaut au contenu médical. Un accès exceptionnel (« bris de glace », `POST /patients/emergency-access/`) exige une justification détaillée (30 caractères minimum). Il est limité dans le temps (60 min au plus, paramétrable), en **lecture seule**, révocable, et chaque lecture est journalisée avec le fondement `emergency_access`. Les administrateurs de la structure concernée sont notifiés.

**Gynécologue.** Il voit la file d'attente des demandes soumises non assignées (priorité, mode, motif, structure), **sans** résumé clinique ni identité. L'acceptation (verrouillée : premier arrivé) ouvre la lecture du dossier de cette patiente. Après la clôture, l'accès reste ouvert **30 jours** (`TELEEXPERTISE_ACCESS_AFTER_CLOSE_DAYS`, décision du 17/12/2026), puis se ferme ; la demande et son avis restent consultables. Pour le recontacter, la sage-femme crée une nouvelle demande adressée directement à ce spécialiste (`specialist`) ; l'accès se rouvre à son acceptation.

**Rôles prescripteurs** (`PRESCRIBER_ROLES`) : sages-femmes et infirmier·ères (décision du chef de projet, 17/12/2026 ; paramétrable).

## 5. Profil patiente

```mermaid
sequenceDiagram
  participant P as Patiente
  participant API as Backend
  participant SF as Sage-femme
  P->>API: POST /auth/register/ (compte, rôle patiente, sans dossier)
  P->>API: POST /appointments/ (demande, possible sans dossier)
  SF->>API: POST /patients/{id}/link-code/ → code « ABCD-EFGH » (72 h, usage unique)
  SF-->>P: remet le code (oralement ou sur papier)
  P->>API: POST /portal/link/ {code} → compte relié au dossier
  P->>API: GET /portal/record/ · /timeline/ · /instructions/ · /prescriptions/ · /documents/
  P->>API: POST /portal/self-reports/ (symptôme, mesure, question)
  SF->>API: POST /care/self-reports/{id}/review/
```

- **Compte ≠ dossier.** Le compte (`User`, rôle `patiente`) est relié au dossier (`Patient.user`) uniquement grâce au code remis par un soignant. Une patiente ne peut donc pas revendiquer le dossier d'une autre. Seule l'empreinte HMAC du code est stockée, et la saisie est limitée à 10 tentatives par heure.
- **Ce que la patiente voit** : son identité ; ses grossesses (état, date prévue) ; les consultations **validées et partagées** (date, type, structure, **synthèse rédigée pour elle**) ; les consignes publiées ; les **prescriptions que le soignant a partagées** (`shared_with_patient`, non partagées par défaut) ; les documents partagés ou déposés par elle ; ses rendez-vous ; ses déclarations.
- **Ce qu'elle ne voit jamais** : observations cliniques, évaluations, conduites à tenir, antécédents détaillés, alertes, échanges de téléexpertise. Ni les prescriptions non partagées, ni les saisies annulées.
- **Ce qu'elle peut modifier** : ses coordonnées et la personne à prévenir (avec contrôle de version), mais pas son identité de référence ni son numéro de dossier. Ses déclarations (`PatientSelfReport`) sont **distinctes** des données cliniques et ne les modifient jamais.

## 6. Dossier médical

- **Carnet numérique** (`GET /patients/{id}/record/`) : identité, profil médical, grossesse en cours, antécédents actifs, trois dernières constantes, consultations récentes, examens, traitements actifs, alertes ouvertes, références et demandes d'avis en cours.
- **Chronologie** (`GET /patients/{id}/timeline/`) : tous les évènements du dossier, y compris ceux annulés (signalés par leur statut).
- **Consultation** : brouillon modifiable → `validate` (signée, verrouillée). Une erreur se corrige par annulation motivée et nouvelle saisie, jamais par réécriture. Après validation, seuls les champs de partage avec la patiente restent modifiables.
- **Traçabilité** : `RecordRevision` conserve l'état antérieur de chaque modification ; `AuditLog` enregistre qui a lu ou écrit quoi, sur quel fondement (`structure`, `referral`, `teleexpertise`, `emergency_access`).
- **Pas de règle clinique** : aucun seuil, aucun score, aucun calcul de terme ni de niveau de risque. Les listes de valeurs (catégories, sévérité, priorité) sont **provisoires**, et les champs `extra` accueilleront les formulaires validés.

## 7. Sécurité et confidentialité

| Sujet | Mesure en place | Reste à faire |
|---|---|---|
| Mots de passe | Argon2, validateurs (10 caractères minimum, mots de passe courants refusés) | — |
| Force brute | Limitation de débit partagée (cache PostgreSQL) + verrouillage du compte | Réglage terrain (NAT des centres) |
| Jetons | Accès 15 min, gardé **en mémoire** ; refresh en cookie HttpOnly avec rotation et liste noire ; révocation au changement de mot de passe, de rôle, de structure ou à la désactivation | MFA TOTP pour les comptes à privilèges |
| Contrôle d'accès | Refus par défaut, politiques d'objet, 404 hors périmètre | Revue de sécurité externe avant le pilote |
| Fichiers | Hors URL publique, type vérifié par signature binaire, taille limitée, SHA-256, `no-store`, téléchargement audité | Chiffrement au repos, antivirus éventuel |
| Journaux techniques | JSON, sans donnée médicale ; les erreurs 500 sont neutres | Sentry avec nettoyage des données |
| Notifications | Ni identité ni donnée médicale dans les titres et les corps | Idem pour les SMS et WhatsApp |
| Transit | Paramètres HTTPS, HSTS, cookies `Secure` en production | **Nginx + TLS** |
| Secrets | Variables d'environnement, `.env` ignoré par Git | Gestionnaire de secrets en production |
| Sauvegardes | — | **Bloquant avant le pilote** : chiffrées, hors site, restauration testée |

## 8. Intégration progressive de l'IA

L'IA est prévue dans une phase ultérieure. Lors de son intégration, les principes suivants s'appliquent :

- entrée : données de consultation structurées ;
- sortie : suggestions refusables (questions, données manquantes, signes d'alerte, orientation), chacune avec la version du modèle et du protocole ;
- décision du professionnel (acceptée ou déclinée) journalisée.

La plateforme doit continuer à fonctionner sans elle (formulaires). Un service FastAPI séparé ne se justifiera que si le modèle l'exige (dépendances lourdes, GPU). Le service IA ne contournera jamais les permissions du backend.

## 9. Arborescence

```
backend/
  config/            réglages (base, dev, test, prod), routes /api/v1/
  apps/
    core/            modèles abstraits, records.py, viewsets.py, exceptions, pagination
    accounts/        utilisateurs, rôles, authentification, gestion des comptes
    structures/      structures de santé
    patients/        profil administratif, policies.py (accès), consentements, bris de glace
    care/            dossier médical, référence, carnet, chronologie
    alerts/ documents/ teleexpertise/ appointments/ notifications/
    portal/          espace patiente
    sync/            synchronisation hors ligne
    dashboard/ audit/
  tests/             133 tests (pytest + PostgreSQL)
docs/
  00-bilan-et-suivi.md          pilotage : réalisé, restant, décisions attendues
  01-audit-et-conformite.md     audit et tableaux de conformité
  02-architecture.md            ce document
  03-deploiement.md             déploiement
  04-hors-ligne-synchronisation.md
  05-guide-frontend.md          contrat et recommandations pour le frontend
  api/openapi.yaml              contrat OpenAPI (généré, contrôlé en CI)
  adr/                          décisions d'architecture
frontend/                       à initialiser par le développeur frontend
```
