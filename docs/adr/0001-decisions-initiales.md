# ADR-0001 — Décisions d'architecture initiales

Statut : acceptées (à revoir si le contexte change).

## ADR-0001 : monolithe modulaire (pas de microservices)
Équipe réduite, domaine encore en cours de définition, exigences d'intégrité fortes (dossier + audit dans la même transaction). Un seul déploiement Django ; modules découplés (`apps/*`) pour extraire un service (IA, vidéo) plus tard sans réécriture.

## ADR-0002 : les rôles d'administration n'accèdent pas au contenu médical
`Role.ADMIN` et `Role.SUPER_ADMIN` sont exclus de `patients.policies.visible_to`. L'admin Django n'enregistre ni `Patient` ni futurs modèles cliniques. Un accès exceptionnel (« bris de glace ») devra être une fonction distincte, justifiée et tracée.

## ADR-0003 : JWT court + rotation/blacklist (provisoire)
**Remplacée par ADR-0008** (refresh en cookie HttpOnly), voir `0002-decisions-reprise.md`.

## ADR-0004 : pas d'`ATOMIC_REQUESTS`
DRF annule la transaction sur toute erreur API gérée ; l'audit des accès refusés serait perdu. Transactions explicites dans les services.

## ADR-0005 : identifiants UUID, générables côté client
Création hors ligne et synchronisation idempotente.

## ADR-0006 : audit en ajout seul, double protection
Application (`save/delete/update` bloqués) + trigger PostgreSQL (UPDATE/DELETE refusés).
