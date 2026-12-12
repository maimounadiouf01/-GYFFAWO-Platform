# Audit critique de la stack technique — GYFFAWO

Sources : *Cahier des charges GYFFAWO* et *Proposition de stack technique* (version du 10/12/2026).

## 1. Constat principal

La stack proposée est **globalement saine** (Django/PostgreSQL/React est un choix mature, maintenable et adapté à une petite équipe). Mais elle est **dimensionnée pour le produit final, pas pour le MVP**, et elle **passe à côté de l'exigence technique la plus structurante du cahier des charges** : le fonctionnement en zones à connexion instable.

### 1.1 Trois écarts à connaître

| # | Écart | Conséquence | Traitement retenu |
|---|-------|-------------|-------------------|
| 1 | **Mode hors ligne / synchronisation différée** exigés (cahier §5, « Technique ») mais seulement évoqués (« PWA ») dans la stack | Sans conception dès le départ, c'est la partie la plus coûteuse à rattraper | Ajout d'une couche PWA + IndexedDB + file de synchronisation ; identifiants UUID générés côté client (déjà implémenté) |
| 2 | **Espace patiente et rendez-vous** présents dans la stack et la mission, **absents du cahier des charges** (utilisateurs = sages-femmes, infirmiers, gynécologues) | Risque de construire un périmètre non demandé (comptes patientes = autre niveau de risque, consentement, authentification grand public) | Aucun module créé. Voir question ouverte Q1 |
| 3 | **Accès du super-administrateur aux dossiers** : la mission parle de « gestion globale des patients », la stack dit « strictement limité et tracé » | Décision de conformité, pas technique | Par défaut : **aucun accès au contenu médical** pour les rôles d'administration. Voir Q2 |

## 2. Analyse technologie par technologie

| Technologie | Rôle | Besoin réel ? | Complexité | Verdict |
|---|---|---|---|---|
| **Django + DRF** | Règles métier, API, auth, ORM, admin | Oui — permissions, ORM, migrations, sécurité « incluses » | Faible/moyenne | **Conserver** (Django 5.2 **LTS**, pas la dernière version : support jusqu'en 04/2028) |
| **PostgreSQL** | Base relationnelle unique | Oui — intégrité des dossiers, transactions, JSONB, triggers (utilisé pour l'audit) | Faible | **Conserver** — seule base de données du projet |
| **React + TypeScript** | Interface web | Oui — interfaces riches, offline | Moyenne | **Conserver** + Vite |
| **Bootstrap** | Style | Oui, léger et sobre | Faible | **Conserver** (react-bootstrap). Pas besoin d'un 2ᵉ framework CSS |
| **SimpleJWT** | Jetons d'accès | Acceptable — mais critique ci-dessous | Faible | **Conserver, durci** (accès 15 min, rotation + liste noire du refresh) |
| **MFA** | Comptes sensibles | Oui pour spécialistes/admins ; **TOTP** plutôt que SMS (coût/fiabilité) | Moyenne | **Reporter** (phase 5), à faire avant le pilote |
| **Celery + Redis** | Tâches asynchrones | **Pas au MVP** : les usages cités (notifications, rappels de RDV) arrivent en phase 3 ; le RDV n'est pas au cahier | Élevée (2 services en plus) | **Reporter**. Réévaluer alors une file adossée à PostgreSQL pour éviter Redis |
| **MinIO / S3** | Fichiers médicaux | Besoin réel (documents, images, audio) mais **le choix dépend de l'hébergeur**. MinIO = service de plus à exploiter/sécuriser ; vérifier son état de maintenance et sa licence (AGPL) avant adoption | Moyenne | **Remplacer au MVP** par une abstraction de stockage Django + **volume privé** ; basculer vers un S3 compatible selon l'hébergeur |
| **Jitsi / LiveKit** | Téléassistance vidéo | Oui mais **« selon les capacités techniques »** (cahier §4.3) : la téléexpertise asynchrone couvre l'essentiel | Élevée | **Reporter** (phase 4) après prototype sur réseau réel |
| **FastAPI (service IA)** | Isoler l'IA | Prématuré : les protocoles cliniques validés n'existent pas encore ; un service séparé = 2ᵉ déploiement, 2ᵉ authentification | Élevée | **Reporter**. Module `ai_assistance` **dans** Django derrière une interface ; extraction en service si le modèle l'exige (dépendances lourdes, GPU) |
| **SMS / e-mail** | Notifications | Oui (alerte de disponibilité d'un avis, cahier §4.3) — phase 3 | Moyenne | **Reporter** (phase 3). Notification in-app + e-mail d'abord |
| **Docker + Nginx + Linux** | Déploiement | Oui | Faible | **Conserver**. Nginx arrive avec le déploiement (TLS), pas en dev |
| **GitHub Actions** | CI | Oui | Faible | **Conserver** (fourni : lint + migrations + tests + build Docker) |
| **Sentry** | Erreurs | Utile, **mais** peut exfiltrer des données de santé dans les traces | Faible | **Conserver sous conditions** : `send_default_pii=False`, nettoyage des données, hébergement à valider |
| **Prometheus / Grafana** | Métriques | Pas au MVP | Moyenne | **Supprimer du MVP** |
| **FHIR** | Interopérabilité | Aucun échange externe au cahier | — | **Ne pas implémenter** ; garder des noms de champs compatibles |

### Critique de l'authentification JWT

Pour une SPA servie depuis le **même domaine** que l'API, une session Django (cookie HttpOnly + CSRF) est plus simple et plus sûre qu'un JWT stocké côté navigateur (vulnérable au vol par XSS). Le JWT garde un intérêt si une application mobile native/tierce consomme l'API. **Décision :** conserver SimpleJWT (votre choix, et cohérent avec un futur mobile) mais **placer le refresh token dans un cookie HttpOnly avant le pilote** (phase 5) et ne jamais stocker de jeton dans `localStorage`. À re-trancher si le mobile natif est écarté (ADR-0003).

## 3. Technologies à ajouter (chacune justifiée par le cahier)

| Ajout | Besoin du cahier | Phase |
|---|---|---|
| **PWA** (`vite-plugin-pwa`/Workbox) + **IndexedDB** (Dexie) + **TanStack Query** | Mode dégradé, synchronisation différée, faible consommation de données | MVP |
| **UUID générés côté client + création idempotente** | Synchronisation sans doublon | MVP (fait) |
| **Journal d'audit en ajout seul** (table + trigger PostgreSQL) | Traçabilité, journalisation | MVP (fait) |
| **Argon2** (hash des mots de passe) | Sécurité | MVP (fait) |
| **drf-spectacular** (OpenAPI) | Contrat frontend/backend, travail collaboratif | MVP (fait) |
| **pytest + ruff** | Qualité, CI | MVP (fait) |
| **WhiteNoise** | Statiques de l'admin sans service supplémentaire | MVP (fait) |
| **Limitation des tentatives** (`django-axes`) | Sécurité | Phase 2 |
| **Sauvegardes chiffrées + test de restauration** (`pg_dump`/pgBackRest + `age`/GPG) | Sauvegarde, restauration | Avant pilote |
| **TOTP** | Authentification renforcée | Phase 5 |
| **Moteur de règles cliniques versionné** (tables ou fichiers de protocoles signés) | Protocoles validés, versioning, seuils d'escalade | Phase 3-4, **après** validation clinique |

## 4. Couverture fonctionnelle

| Fonctionnalité | Couverte ? | Remarque |
|---|---|---|
| Authentification, rôles, permissions | ✅ socle fait | permission de vue + politique d'objet |
| Comptes professionnels / spécialistes / super-admin | ✅ socle fait | |
| Comptes patientes | ⚠️ non demandé au cahier | Q1 |
| Dossiers, suivi prénatal | ✅ stack OK | module `care` (phase 2-3) ; `patients` = identité seulement |
| Rendez-vous | ⚠️ non demandé au cahier | module non créé |
| Téléexpertise asynchrone (texte, audio, pièces) | ✅ | stockage privé + `teleexpertise` |
| Téléassistance temps réel | ✅ phase 4 | Jitsi/LiveKit |
| IA d'assistance, alertes, niveaux de risque | ⚠️ **bloqué par le clinique** | ne pas coder de règle avant validation médicale |
| Documents médicaux | ✅ | volume privé → S3 |
| Notifications | ✅ phase 3 | |
| Tableau de bord (cahier §4.5) | ✅ | requêtes SQL agrégées, pas d'outil BI |
| Hors ligne | ⚠️ **non couvert initialement** | ajouté (§3) |
| Commande vocale (cahier §5.2) | ⚠️ | dépend du navigateur/réseau ; hors MVP |

## 5. Exigences non fonctionnelles

- **Accès** : refus par défaut ; rôle + structure ; spécialiste via relation de prise en charge (phase 3).
- **Confidentialité** : aucune donnée de santé dans logs, URL, SMS, e-mails, Sentry ; admin Django **sans** modèles médicaux.
- **Traçabilité** : lectures, créations, refus d'accès, connexions (réussies/échouées) ; journal immuable (trigger).
- **Disponibilité** : un seul serveur au départ (risque assumé, cf. §7) ; `health/` et `health/ready/`.
- **Performance** : pagination systématique ; connexions DB persistantes ; charge attendue faible (dizaines à centaines d'utilisateurs).
- **Sauvegarde** : non implémentée au socle — **bloquant avant tout pilote**.
- **Connectivité** : PWA, cache, file d'envoi, files légères ; audio compressé (Opus) ; IA = service **non indispensable** (mode dégradé = formulaire structuré).

## 6. Stack finale recommandée

**MVP (Phases 1-3)** : React + TypeScript + Vite + Bootstrap + PWA/IndexedDB/TanStack Query · Django 5.2 LTS + DRF + SimpleJWT · PostgreSQL 16 · Docker Compose · Nginx (au déploiement) · GitHub Actions · logs JSON · Sentry (si hébergement validé).

**Après MVP** : Celery/Redis ou équivalent (notifications) · stockage S3 compatible · Jitsi/LiveKit · service IA FastAPI (si nécessaire) · SMS local · MFA TOTP · Prometheus/Grafana (si exploitation le justifie).

## 7. Risques techniques principaux

1. **Synchronisation hors ligne** : conflits d'édition, jetons expirés hors ligne, perte de données locale → conception explicite avant la phase 2.
2. **Règles cliniques** : l'équipe technique ne doit pas les inventer ; le moteur d'alerte dépend de protocoles **signés** par des professionnels.
3. **IA et données de santé** : envoyer des données patientes à une API tierce = transfert à valider (CDP). Privilégier un modèle hébergé sous contrôle.
4. **Hébergement et conformité (CDP, Sénégal)** : non tranché ; conditionne stockage, Sentry, sauvegardes.
5. **Serveur unique** : point de défaillance ; plan de reprise à définir.
6. **Journal d'audit non surveillé** : une panne d'écriture d'audit est loggée mais ne bloque pas la requête — à superviser.
7. **Vol de jeton** (JWT) : cf. §2.
8. **Qualité du réseau pour la vidéo** : à mesurer sur le terrain avant de s'engager.

## 8. Questions ouvertes (décisions attendues)

- **Q1** — Une **patiente** doit-elle avoir son propre compte au MVP ? (le cahier dit non)
- **Q2** — Le **super-administrateur** peut-il lire des dossiers ? Si oui : accès « bris de glace » justifié et tracé ?
- **Q3** — **Hébergement** : local (Sénégal), cloud, régional ?
- **Q4** — **Application mobile native** envisagée ? (conditionne JWT vs sessions)
