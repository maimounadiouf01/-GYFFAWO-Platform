# ADR-0007 à 0013 — Décisions prises lors de la reprise du backend

Statut : acceptées côté technique ; celles marquées **(à confirmer)** attendent la décision du chef de projet ou de l'équipe médicale.

## ADR-0007 : le compte patiente et le dossier sont deux objets distincts
Le dossier (`Patient`) est créé par la structure, souvent avant que la patiente n'ait un compte, et parfois sans qu'elle n'en ait jamais. Le compte (`User`, rôle `patiente`) est relié au dossier par un **code à usage unique** (HMAC, valable 72 h) remis en personne par la sage-femme. Il n'y a pas d'appariement automatique par nom ou téléphone, qui serait trop risqué (homonymes, numéros partagés). La patiente ne lit que ce qui est **partagé avec elle**, via `/portal/`.

## ADR-0008 : jeton de renouvellement en cookie HttpOnly
Le refresh est placé dans le cookie `gyffawo_refresh` (HttpOnly, `Secure` en production, `SameSite`, chemin `/api/v1/auth/`), avec rotation et liste noire. Le jeton d'accès (15 min) reste en mémoire côté client. Un jeton XSS ne peut donc pas voler la session longue. `CHECK_REVOKE_TOKEN` invalide les jetons après un changement de mot de passe. Le refresh dans le corps de la requête reste désactivable (`JWT_REFRESH_IN_BODY=False`).

## ADR-0009 : synchronisation par journal d'opérations et curseur de séquence
Chaque objet synchronisable porte `version` (contrôle optimiste) et `sync_seq` (séquence PostgreSQL globale). Le push rejoue les vues REST (une seule source de règles), de manière idempotente par `op_id`. Le pull lit `sync_seq > since` avec une fenêtre de stabilisation. Les conflits sont résolus **par un humain**, sans fusion automatique. Les dates (`updated_at`) ne servent pas de curseur, à cause de la dérive d'horloge et des transactions concurrentes. Voir `04-hors-ligne-synchronisation.md`.

## ADR-0010 : aucune suppression des données médicales
Les saisies erronées sont marquées `entered_in_error` avec un motif. Chaque modification conserve l'état précédent (`RecordRevision`, en ajout seul). Les seules actions possibles sont `PATCH` avec `version` et `void`. Cela répond à l'exigence de traçabilité et permet de propager une annulation hors ligne.

## ADR-0011 : cache Django en base de données
La limitation de débit doit être partagée entre les workers gunicorn ; un cache local au processus ne suffit pas. La table `gyffawo_cache` suffit au volume visé, sans ajouter de service (Redis). À revoir seulement si la charge le justifie.

## ADR-0012 : bris de glace pour le super-administrateur
Le super-administrateur n'a **aucun** accès médical par défaut (ADR-0002). En cas de besoin, il crée un `EmergencyAccess` portant sur une patiente, avec une justification obligatoire et une durée maximale de 60 minutes, révocable. L'accès est en lecture seule, tracé à l'ouverture et à chaque lecture. Les administrateurs de structure n'ont pas cette possibilité.

## ADR-0013 : Tailwind CSS pour le frontend
Décision du chef de projet (16/12/2026) : **Tailwind CSS**, conformément au document de stack du projet. Bootstrap, évoqué dans la mission, n'est pas retenu ; un seul framework CSS est utilisé. Ce choix ne concerne que le frontend : le backend (API JSON) n'en dépend pas.
