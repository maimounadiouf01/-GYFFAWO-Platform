# GYFFAWO frontend V5.1 — état

Légende : INTÉGRÉ = écran branché sur l'API réelle. TESTÉ API = appels vérifiés sur un backend local de test (PostgreSQL embarqué, comptes fictifs), pas dans un navigateur. ANALYSÉ = lu, non implémenté.

## Ajouts V5.1
| Fonctionnalité | Écran | Statut |
|---|---|---|
| Inscription patiente (POST /auth/register/ : email, password, first_name, last_name, phone facultatif) | lien « Patiente : créer mon compte » | INTÉGRÉ, TESTÉ API (mot de passe faible, e-mail invalide, doublon refusés ; création OK) |
| Code de liaison (POST /patients/{id}/link-code/) | fiche patiente, affichage masqué, copie, effacement auto 2 min | INTÉGRÉ, TESTÉ API (201 pour sage-femme ; 403 patiente/admin ; 409 si déjà relié) |
| Chronologie patiente (GET /portal/timeline/) | /mon-dossier | INTÉGRÉ, TESTÉ API (200 patiente reliée, 409 non reliée, 403 personnel) |
| Régénération du résumé (POST …/regenerate-summary/) | détail téléexpertise, demandeur, brouillon ou compléments demandés, avec confirmation | INTÉGRÉ, TESTÉ API |
| Pièces jointes téléexpertise (POST …/attachments/ {document}) | détail téléexpertise, demandeur | INTÉGRÉ, TESTÉ API (OK ; document inexistant refusé) |
| Calendrier des rendez-vous (lecture de GET /appointments/) | /rendez-vous, onglet Calendrier | INTÉGRÉ, NON TESTÉ dans un navigateur ; données API testées |
| Synchronisation | — | ANALYSÉ : voir SYNC_ANALYSIS.md |

## Corrections V5.1 issues des tests
- Détail téléexpertise : la `version` est rafraîchie après chaque action (sinon soumission refusée en conflit).
- Accueil du gynécologue : plus d'appel au tableau de bord (403).
- Accueil patiente : redirection vers /mon-dossier.

## Droits observés (GET, codes HTTP) — détail dans TESTS_ROLES.md
Menu par rôle : patiente (Mon dossier, Rendez-vous, Notifications, Profil) ; sage-femme/infirmier (Accueil, Patientes, Rendez-vous, Téléexpertise, Notifications) ; gynécologue (Accueil, Téléexpertise, Notifications) ; admin (Accueil, Structures, Utilisateurs, Audit, Notifications) ; super-admin (idem + Urgence).

## Points ouverts
- Le gynécologue peut lire /patients/, /documents/, prescriptions et alertes côté API (200) mais n'a pas de menu « Patientes » : son accès au dossier d'une patiente reste à définir avec vous (non ajouté par prudence).
- Backend : regenerate-summary après soumission renvoie une erreur 500 au lieu d'un 409 (le frontend ne propose pas le bouton dans cet état).
- Le gynécologue n'a pas accès à /appointments/ (403) ; l'admin et le super-admin non plus.
- Calendrier limité à 20 pages de résultats ; pas de création depuis le calendrier.
- Non réalisés : synchronisation, mode hors ligne, DESIGN_SYSTEM.md.

## Endpoints utilisés
/auth/login, refresh, logout, me (GET/PATCH), password/change, register ; /patients/ (+ {id}, link-code, emergency-access et revoke) ; /care/pregnancies, consultations, vital-signs, exam-results, prescriptions, referrals (+ actions) ; /alerts/ (+ acknowledge, resolve) ; /appointments/ (+ confirm, decline, cancel, complete, no-show) ; /notifications/ (+ read, read-all) ; /teleexpertise/requests/ (+ submit, accept, cancel, close, messages, opinions, regenerate-summary, attachments) ; /documents/ (+ download) ; /portal/ record, profile, link, self-reports, timeline, documents/{id}/download ; /users/ (+ activate, deactivate) ; /structures/ ; /audit/logs/ ; /dashboard/stats/ ; /health/, /health/ready/.
## Endpoints non utilisés
/sync/manifest, push, pull ; /portal/instructions, /portal/prescriptions (couverts par /portal/record/) ; /portal/documents/ (liste, couverte par record) ; consentements des patientes (action observée dans patients/views.py, non analysée) ; /care/ autres ressources non listées (antécédents/instructions : vérifier à la recette).
