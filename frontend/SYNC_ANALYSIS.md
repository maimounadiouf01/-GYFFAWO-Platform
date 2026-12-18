# Synchronisation (/sync/*) — analyse, aucune implémentation

## Protocole observé dans le backend (apps/sync/views.py)
- GET /sync/manifest/ : entités synchronisables (`push` vrai/faux), `pull_max`, `push_max`, `settle_seconds`.
- GET /sync/pull/?since=<curseur>&limit=&patient=<uuid> : changements visibles depuis le curseur (0 = complet) ; répéter avec `next_cursor` tant que `has_more`.
- POST /sync/push/ : { device_id?, operations:[{op_id, entity, action: create|update, id, base_version (obligatoire en update), data, client_timestamp?}] } ; résultat par opération : applied, duplicate, conflict (avec `current`), rejected, forbidden, not_found, error.

## Ce qu'il faut avant d'implémenter (rien de cela n'existe dans le frontend)
1. Stockage local chiffré (IndexedDB) : décision de sécurité sur les données de santé hors ligne (perte/vol d'appareil, effacement à la déconnexion, durée de conservation). Les jetons sont aujourd'hui en mémoire seulement.
2. Service worker / PWA pour charger l'application hors ligne.
3. File d'opérations persistante avec `op_id` UUID, ordre de saisie, reprise après coupure.
4. Gestion des conflits (`conflict` + `current`) : écran de résolution par le professionnel.
5. Réécriture des écrans de saisie pour écrire localement d'abord (et non via l'API REST directe) et pour afficher l'état « en attente / synchronisé / en conflit ».
6. Définition du périmètre : entités à rendre disponibles hors ligne (liste dans /sync/manifest/), dossiers à précharger.
7. Jeu de tests réseau instable sur les appareils réels des structures.
Recommandation : valider d'abord les points 1 et 6 avec l'équipe médicale et sécurité ; ne pas annoncer de mode hors ligne avant tests terrain.
