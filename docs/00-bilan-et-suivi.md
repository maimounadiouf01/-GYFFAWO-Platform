# Bilan de la reprise et suivi — GYFFAWO

Date : 14 décembre 2026 · Branche : `main` · Point de départ : commit `d3395aa` (socle technique, 21 tests).

> Ce document distingue **ce qui est implémenté et vérifié** de **ce qui est recommandé**. Une recommandation n'est pas une fonctionnalité.

## 1. Ce qui a été réalisé (backend)

| Domaine | Réalisé | Vérification |
|---|---|---|
| Authentification | Connexion, refresh en cookie HttpOnly avec rotation et liste noire, déconnexion, `me`, inscription des patientes, changement de mot de passe (révocation des sessions), verrouillage après 5 échecs, limitation de débit | tests `test_auth.py`, test de bout en bout dans Docker |
| Rôles | 6 rôles (patiente, sage-femme, infirmier·ère, gynécologue, admin, super-admin), politiques d'objet centralisées | `test_patients_permissions.py`, `test_governance.py` |
| Comptes | Gestion par l'administrateur (sa structure) et le super-administrateur, activation et désactivation | `test_users_admin.py` |
| Profil patiente | Profil administratif versionné, contact d'urgence, liaison compte-dossier par code, consentements, espace `/portal/` (fiche, carnet partagé, historique, consignes, prescriptions partagées, documents, déclarations, rendez-vous) | `test_portal.py` |
| Dossier médical | Profil médical, antécédents, grossesses, consultations (brouillon → validée), constantes, examens, prescriptions, consignes, références, alertes, documents, déclarations de la patiente, synthèse (carnet) et historique chronologique ; historique des révisions ; aucune suppression | `test_care.py`, `test_documents.py` |
| Téléexpertise | Cycle complet (brouillon, envoi, prise en charge, messages, avis, clôture), résumé minimisé sans nom, accès du spécialiste limité aux demandes acceptées et fermé 30 jours après la clôture ; possibilité de recontacter le même spécialiste | `test_teleexpertise.py` |
| Gouvernance | Aucun accès médical pour les administrateurs, bris de glace tracé (super-admin, 60 min au maximum), journal d'audit consultable et lui-même audité, statistiques agrégées | `test_governance.py` |
| Hors ligne (serveur) | UUID client, création idempotente, versions, `sync/push`, `sync/pull`, manifeste, fenêtre de stabilisation | `test_sync.py`, test de bout en bout |
| Qualité | Gestion d'erreurs uniforme, pas de données médicales dans les logs, OpenAPI validé sans avertissement, CI renforcée | ruff, `spectacular --fail-on-warn` |

**Résultats des vérifications** (exécutées le 14/12/2026, tests relancés le 17/12/2026) : `pytest` donne **135 tests réussis** ; `ruff check` et `ruff format --check` passent ; `makemigrations --check` ne détecte aucun changement ; `manage.py check` ne signale rien ; `check --deploy` (réglages prod) ne signale que `W021` (préchargement HSTS, volontaire). L'image dev démarre sous Docker, les migrations s'appliquent sur une base vierge, `/health/ready/` répond et le test de bout en bout (13 étapes) réussit. L'image prod se construit et démarre sous un utilisateur non-root.

## 2. Ce qui reste à faire

### Bloquant avant un pilote
- [ ] **Frontend** (développeuse Frontend, hors périmètre backend) : interfaces des 5 espaces et mode hors ligne côté terminal, à intégrer sur l'API ([guide](05-guide-frontend.md), [04](04-hors-ligne-synchronisation.md)).
- [ ] **Validation médicale** des listes et des règles provisoires (voir §4).
- [ ] **Sauvegardes** chiffrées avec test de restauration ; **reverse proxy TLS** ([03](03-deploiement.md)).
- [ ] **Hébergement** et démarches auprès de la CDP.

### Sécurité (court terme)
- [ ] MFA (TOTP) pour les administrateurs, le super-administrateur et les spécialistes.
- [ ] Chiffrement au repos (base et fichiers) selon l'hébergeur.
- [ ] Supervision (Sentry sans données de requête, alertes d'audit).
- [ ] Analyse antivirus des documents téléversés (le type est déjà contrôlé par signature binaire).
- [ ] Tests d'intrusion avant l'ouverture.

### Fonctionnalités ultérieures
- [ ] Téléassistance vidéo (Jitsi ou équivalent), à cadrer.
- [ ] Notifications externes (SMS, WhatsApp, Twilio) avec une file de tâches (Celery) ; actuellement les notifications sont internes.
- [ ] Assistant IA, une fois le fournisseur, l'hébergement des données et les protocoles validés.
- [ ] Indicateur de complétude du dossier (`record_completeness` vaut `null` tant que les critères ne sont pas définis).
- [ ] Langues locales (wolof, etc.).

## 3. Plan priorisé

| Priorité | Contenu |
|---|---|
| **MVP** | Frontend en ligne (5 espaces) sur l'API existante ; validation médicale des listes ; déploiement de recette |
| **Sécurité** | TLS, sauvegardes, MFA, supervision, hébergement conforme |
| **Hors ligne** | Frontend PWA hors ligne pour les sages-femmes et infirmier·ères, puis essais en conditions réelles de réseau |
| **Plus tard** | Vidéo, SMS/WhatsApp, IA, statistiques avancées |

## 4. Décisions attendues

| # | Question | Par défaut aujourd'hui | Qui |
|---|---|---|---|
| D1 | Framework CSS | **Décidé : Tailwind CSS** (ADR-0013, 16/12/2026) | Chef de projet |
| D2 | Combien de temps le gynécologue garde-t-il l'accès au dossier après la clôture d'une téléexpertise ? | **Décidé (17/12/2026) : 30 jours**, puis nouvelle demande pour le recontacter | Chef de projet |
| D3 | La patiente voit-elle ses prescriptions ? | **Décidé (17/12/2026) : oui, celles que le soignant partage** | Chef de projet |
| D4 | Qui peut prescrire (`PRESCRIBER_ROLES`) ? | **Décidé (17/12/2026) : sages-femmes et infirmier·ères** | Chef de projet |
| D5 | Le consentement est-il obligatoire avant une téléexpertise (`TELEEXPERTISE_REQUIRES_CONSENT`) ? | **Décidé (17/12/2026) : non**, l'indication relève du soignant. **À rediscuter après la présentation.** Recommandé : informer la patiente ; avis d'un juriste lors de la déclaration CDP | Chef de projet |
| D6 | Hébergeur et localisation des données | Non choisi | Chef de projet |
| D7 | Échelles de sévérité des alertes (`info/warning/critical`) et de priorité de téléexpertise (`routine/urgent/emergency`) et délais associés | Provisoires | Équipe médicale |
| D8 | Critères de complétude d'un dossier | Non définis | Équipe médicale |
| D9 | Canal SMS/WhatsApp (Twilio ou autre), coûts | Non choisi | Chef de projet |
| D10 | Inscription autonome des patientes ouverte ? | Oui (`PATIENT_SELF_REGISTRATION`) | Chef de projet |

## 5. Problèmes rencontrés pendant la reprise

- Le socle renvoyait le refresh dans le corps de la réponse : le contrat a été changé volontairement (cookie HttpOnly, ADR-0008) et les tests adaptés.
- Certaines erreurs (`ValidationError` de Django, UUID invalide dans un filtre) provoquaient une erreur 500 : elles sont corrigées et couvertes par les tests.
- En vérification Docker, d'anciens conteneurs `gyffawo-db-1` et `gyffawo-backend-1`, antérieurs à la reprise et adossés à des volumes existants, ont redémarré avec un mot de passe différent. Ils ont été remis à l'arrêt **sans suppression de volume**. Les vérifications ont été faites dans un projet Compose isolé, supprimé ensuite. L'image locale `gyffawo-backend:latest` a été reconstruite (cible dev).
- Le schéma OpenAPI nomme `PatientRequestRequest` la demande de rendez-vous d'une patiente (nom généré). C'est sans conséquence fonctionnelle et pourra être renommé.

## 6. Documents

| Document | Contenu |
|---|---|
| [01-audit-et-conformite.md](01-audit-et-conformite.md) | Audit, tableaux de conformité, stack finale |
| [02-architecture.md](02-architecture.md) | Architecture globale et backend, rôles, profil patiente, dossier médical |
| [03-deploiement.md](03-deploiement.md) | Environnements, variables, prérequis du pilote |
| [04-hors-ligne-synchronisation.md](04-hors-ligne-synchronisation.md) | Stratégie hors ligne |
| [05-guide-frontend.md](05-guide-frontend.md) | Intégration de l'API pour le frontend |
| [api/openapi.yaml](api/openapi.yaml) | Contrat d'API (généré, vérifié en CI) |
| [adr/](adr/) | Décisions d'architecture |
