# Audit du dépôt et conformité au cahier des charges — GYFFAWO

Sources analysées intégralement : *Cahier des charges GYFFAWO* (CDC), *Proposition de stack technique GYFFAWO* (STACK), mission de reprise du chef de projet (MISSION), et le dépôt `main` au commit `d3395aa`.

Légende : ✅ pris en charge · 🟡 partiel · ❌ non pris en charge · ⛔ bloqué par une décision ou une validation externe.

---

## 1. État du dépôt avant la reprise (commit `d3395aa`)

Un seul commit (« socle technique »), arbre propre, une seule branche (`main`, synchronisée avec `origin/main`).

| Élément | Constat | Qualité |
|---|---|---|
| Django 5.2 LTS, DRF, SimpleJWT, PostgreSQL 16, Docker, CI | Présents et cohérents | Bonne |
| Authentification | JWT (accès 15 min, rotation et liste noire du refresh), connexions auditées | Bonne, mais refresh renvoyé au JavaScript |
| Rôles | Sage-femme, infirmier, gynécologue, admin, super-admin | **Pas de rôle patiente** |
| Patientes | Identité seulement : liste, création, lecture | Pas de modification, pas de recherche |
| Dossier médical | Modules `care`, `alerts`, `teleexpertise`, `ai_assistance`, `notifications` **vides** | Absent |
| Audit | Journal en ajout seul, doublé d'un trigger PostgreSQL | Très bonne |
| Hors ligne | UUID générables par le client | Création seulement, pas de synchronisation |
| Tests | 21 tests, tous verts | Bonne base |

### Défauts relevés dans le code existant (tous corrigés)

| # | Défaut | Risque | Correction |
|---|---|---|---|
| D1 | Cache par défaut en mémoire locale : la limitation de débit (`login: 10/min`) est comptée **par processus** gunicorn (3 workers) | Force brute 3× plus rapide que prévu | Cache PostgreSQL partagé (`core.0001`), sans ajouter Redis |
| D2 | Adresse IP d'audit lue dans le **premier** élément de `X-Forwarded-For` | Adresse falsifiable par le client dans le journal | `TRUSTED_PROXY_COUNT` : seule l'adresse ajoutée par le proxy de confiance est retenue |
| D3 | Refresh token renvoyé dans le corps JSON | Vol par XSS s'il est stocké côté navigateur | Cookie HttpOnly (`SameSite=Lax`, `Secure` en production, chemin `/api/v1/auth/`) |
| D4 | Aucun verrouillage de compte | Force brute ciblée | Verrouillage après 5 échecs pendant 15 min (paramétrable), sans révéler la cause |
| D5 | Un changement de mot de passe laisse valides les jetons d'accès déjà émis | Session volée maintenue | `CHECK_REVOKE_TOKEN` + révocation des refresh tokens |
| D6 | Erreurs non homogènes ; une `ValidationError` Django (mot de passe faible) produisait une **erreur 500** | Contrat API flou, fuite possible de traces | Gestionnaire d'erreurs unique `{code, detail, errors}` ; une erreur 500 renvoie un message neutre |
| D7 | Vues publiques sans authentificateur : DRF répond 403 au lieu de 401 | Le frontend ne sait pas qu'il doit se reconnecter | En-tête `WWW-Authenticate` fourni (401 correct) |
| D8 | Création de dossier non idempotente (doublon → 400) | Rejeu hors ligne vu comme une erreur | Rejeu par le même auteur → 200 + `X-Idempotent-Replay` ; identifiant pris par un autre → 409 `id_conflict` |
| D9 | Ports d'hôte figés dans `docker-compose.yml` | Conflit avec d'autres projets locaux (constaté : port 5432 déjà occupé) | `POSTGRES_HOST_PORT` et `BACKEND_HOST_PORT` |

Rien n'a été supprimé. L'architecture (monolithe modulaire, couches vues/services/politiques, audit immuable) a été **conservée et prolongée**.

---

## 2. Conformité au cahier des charges

### §4.1 Dossier de suivi prénatal

| Exigence | État | Implémentation |
|---|---|---|
| Identification de la femme enceinte, gestion du dossier | ✅ | `patients.Patient` (profil administratif), recherche `?search=` |
| Antécédents obstétricaux et médicaux | ✅ | `care.Antecedent` (7 catégories), `care.MedicalProfile`, `care.Pregnancy` (gestité, parité) |
| Documentation des consultations prénatales | ✅ | `care.Consultation` : brouillon → validée (verrouillée) |
| Constantes, symptômes, examens, observations | ✅ | `care.VitalSigns`, `Consultation.symptoms/examination`, `care.ExamResult`, `documents.Document` |
| Historisation des décisions, orientations, avis | ✅ | `care.Referral`, `teleexpertise.SpecialistOpinion`, chronologie `/patients/{id}/timeline/`, révisions `history/` |
| Formulaires cliniques définitifs | ⛔ | Champs libres + `extra` (JSON), en attente des formulaires validés par les spécialistes |

### §4.2 Agent IA d'assistance

| Exigence | État | Commentaire |
|---|---|---|
| Recueil guidé, données manquantes, signes d'alerte, niveau de risque, orientation proposée | ⛔ ❌ | **Bloqué** : aucun protocole clinique validé, versionné et signé n'existe. Rien n'a été inventé |
| Intégration d'un assistant | ⏳ | Phase ultérieure ; la plateforme fonctionne sans IA |
| Résumé clinique standardisé | ✅ | Généré de façon **déterministe** (sans IA) à partir du dossier : `teleexpertise/summary.py` |
| Règles obligatoires (pas de diagnostic ni de prescription autonomes, pas de retard de référence) | ✅ par conception | Aucune décision automatique ; la sage-femme valide tout |
| Champ réservé aux constats de l'IA | ✅ | `clinical_summary.ai_findings`, `MedicalAlert.source = ai_suggestion` (réservé) |

### §4.3 et §5.3-5.4 Téléassistance et téléexpertise

| Exigence | État | Implémentation |
|---|---|---|
| Demande d'appui (sage-femme → gynécologue), bouton toujours disponible | ✅ | `POST /teleexpertise/requests/` |
| Résumé généré, puis relu, modifié et **validé** avant envoi | ✅ | Édition en brouillon ; `submit` exige `summary_reviewed: true` |
| Pièces utiles | ✅ | `POST .../attachments/` (documents du dossier) |
| Priorisation selon l'urgence | 🟡 | 3 niveaux provisoires, filtrables ; échelle et délais cibles **à valider** |
| Réponse asynchrone par texte ou audio | ✅ | `opinions` (texte + document audio facultatif) |
| Demande de compléments | ✅ | Messages `info_request` / `info_response` (le statut suit) |
| Conduite à tenir, surveillance, référence, passage en téléassistance | ✅ | `SpecialistOpinion.recommendation` |
| Réponse intégrée au dossier + notification | ✅ | Chronologie du dossier + notification in-app |
| Téléassistance vidéo (synchrone) | ❌ | Mode `teleassistance` et champs `session_url` / `session_scheduled_at` prévus ; **intégration Jitsi à faire** |
| Synthèse de téléassistance au dossier | 🟡 | Via l'avis du spécialiste ; la session vidéo elle-même manque |
| Horodatage et traçabilité de tout l'échange | ✅ | Horodatages, révisions, journal d'audit |

### §4.4 et §5.5 Orientation, référence, décision

| Exigence | État | Implémentation |
|---|---|---|
| 5 issues : prise en charge locale, surveillance renforcée, nouvel avis programmé, orientation, référence urgente | ✅ | `Referral.Decision` |
| Circuit de référence | ✅ | décidée → envoyée → reçue → terminée ; l'envoi ouvre l'accès à la structure d'accueil |
| Suggestion d'orientation par l'agent | ⛔ | Dépend des protocoles validés |

### §4.5 Tableau de bord

| Indicateur | État |
|---|---|
| Consultations réalisées | ✅ |
| Situations à risque identifiées | 🟡 nombre d'alertes signalées, par sévérité (pas de classement automatique du risque) |
| Demandes de téléexpertise et délais de réponse | ✅ (délai moyen en heures) |
| Nombre et type de références | ✅ |
| Utilisation par structure et par utilisateur | ✅ |
| Qualité et complétude des dossiers | ⛔ Les critères de complétude doivent être définis par les spécialistes |

### §5 Exigences transverses

| Domaine | Exigence | État | Commentaire |
|---|---|---|---|
| Clinique | Protocoles validés, versionnés, revus ; seuils d'escalade | ⛔ | Emplacement prévu (`protocol_version`) ; aucune règle codée |
| Clinique | Supervision humaine | ✅ | Toute décision appartient au professionnel |
| Sécurité | Authentification, rôles | ✅ | 5 profils, politiques d'objet, refus par défaut |
| Sécurité | Chiffrement en transit | 🟡 | Paramètres HTTPS et HSTS prêts ; **Nginx et TLS non déployés** |
| Sécurité | Chiffrement au repos | ❌ | Dépend de l'hébergeur (volume chiffré, S3 chiffré) |
| Sécurité | Journalisation, traçabilité | ✅ | Lectures, écritures, refus, connexions ; journal immuable |
| Sécurité | Consentement | 🟡 | Historique des consentements ; obligation avant téléexpertise **paramétrable** (`TELEEXPERTISE_REQUIRES_CONSENT`), décision CDP attendue |
| Sécurité | Sauvegarde | ❌ | **Bloquant avant le pilote** (voir `00-bilan-et-suivi.md`) |
| Technique | Smartphone, tablette, ordinateur | 🟡 | API prête ; responsive = frontend |
| Technique | Faible consommation de données | 🟡 | Pagination, synchronisation **différentielle** ; compression gzip à faire au niveau de Nginx |
| Technique | Mode dégradé, synchronisation différée | 🟡 | **Backend fait et testé** (`/sync/`) ; frontend hors ligne **à développer** |
| Technique | Architecture évolutive | ✅ | Monolithe modulaire, API versionnée `/api/v1/` |

## 3. Conformité au document de stack et à la mission

| Exigence | État | Commentaire |
|---|---|---|
| Espace patiente : compte, profil, rendez-vous, consignes, notifications, historique autorisé | ✅ | `/auth/register/`, `/portal/*`, `/appointments/`, `/notifications/` |
| Distinction profil administratif / dossier médical | ✅ | `Patient` ≠ `care.*` ; la patiente ne voit que ce qui lui est destiné |
| La patiente ne modifie jamais les données cliniques | ✅ | Coordonnées et auto-déclarations distinctes, testé |
| 5 profils et moindre privilège | ✅ | Voir `02-architecture.md` §4 |
| Super-admin sans accès automatique aux données médicales | ✅ | Accès exceptionnel justifié, limité dans le temps, en lecture seule, audité et notifié |
| Traçabilité des modifications et des consultations du dossier | ✅ | `RecordRevision` (états antérieurs) + `AuditLog` |
| MFA pour les comptes sensibles | ❌ | À faire avant le pilote (TOTP) |
| Notifications SMS / WhatsApp (Twilio) | ❌ | In-app fait ; les canaux externes arriveront avec Celery |
| Documentation API exploitable | ✅ | `docs/api/openapi.yaml` (versionné, contrôlé en CI) + `docs/05-guide-frontend.md` |

## 4. Verdict sur la stack

| Technologie | Verdict | Justification |
|---|---|---|
| Python, Django 5.2 LTS, DRF | **Conserver** | Permissions, ORM, migrations, sécurité ; version LTS maintenue jusqu'en avril 2028 |
| PostgreSQL 16 | **Conserver** | Intégrité, contraintes partielles, trigger d'audit, séquence de synchronisation, cache partagé |
| SimpleJWT | **Conserver, durci** | Accès court ; refresh en cookie HttpOnly ; révocation au changement de mot de passe |
| Celery + Redis | **Reporter** (phase 3) | Aucun traitement asynchrone indispensable aujourd'hui (notifications in-app synchrones). Les introduire avec les canaux SMS/WhatsApp et les rappels |
| MinIO / S3 | **Abstraction en place** | Stockage privé sur volume au MVP (`documents/storage.py`) ; passage à un S3 compatible selon l'hébergeur, sans changer le reste du code |
| Jitsi Meet | **Conserver comme cible** (phase 4) | Prototype à tester sur le réseau réel du terrain avant engagement |
| FastAPI (service IA) | **Reporter** | Phase ultérieure. Service séparé seulement si le modèle l'exige |
| Twilio (SMS, WhatsApp) | **À valider** | Coût, conformité (transfert hors Sénégal), et **jamais de donnée médicale dans les messages** |
| Docker, Nginx, GitHub Actions | **Conserver** | Nginx (TLS, gzip, limites) à ajouter au déploiement |
| Sentry | **Conserver sous conditions** | `send_default_pii=False`, nettoyage des données, hébergement validé |
| Prometheus / Grafana | **Hors MVP** | |
| Tailwind CSS | **Conserver (décidé par le chef de projet, 16/12/2026)** | ADR-0013. Un seul framework CSS : pas de Bootstrap en parallèle |
