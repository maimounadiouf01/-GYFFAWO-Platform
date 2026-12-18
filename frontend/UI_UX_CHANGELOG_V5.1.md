# GYFFAWO V5.1 — première passe de refonte UI/UX

## Périmètre traité

Cette première livraison améliore les composants transversaux avant de poursuivre la revue détaillée de chaque espace métier.

### `src/main.tsx`
- Activation du bouton de notification de la topbar.
- Ajout d'un aperçu des cinq notifications les plus récentes.
- Affichage de l'état lu / non lu et d'un compteur calculé sur les notifications chargées.
- Actualisation à l'ouverture du panneau et périodiquement (60 secondes).
- Marquage comme lue lors de l'ouverture d'une notification.
- Synchronisation de l'indicateur de la topbar avec les actions de la page Notifications.
- Fermeture des menus lors d'un changement de route.
- Correction du bouton « Mon profil » qui ne déclenchait aucune action.
- Suppression de l'entrée « Paramètres » redondante : le projet ne possède pas de page de paramètres distincte ; les paramètres du compte sont regroupés dans le profil.
- Titres de topbar adaptés aux principales routes.

### `src/modules.tsx`
- Harmonisation de la structure des pages de listes.
- Présentation commune des tableaux, états de chargement, erreurs et états vides.
- Pagination plus cohérente et accessible.
- Présentation plus lisible des statuts de notification.
- Synchronisation de la page Notifications avec le compteur de la topbar après les actions de lecture.

### `src/more.tsx`
- Refonte de « Mon profil » en deux sections : informations personnelles et sécurité du compte.
- Mise en évidence du rôle et de l'identité du compte.
- E-mail et structure présentés en lecture seule lorsqu'ils ne sont pas modifiables par le formulaire.
- États d'enregistrement et erreurs plus explicites.
- Suppression de l'alerte navigateur lors du changement de mot de passe ; confirmation affichée dans la page avant déconnexion.

### `src/index.css`
- Harmonisation des boutons, champs, cartes, listes et tableaux.
- Correction du curseur de la notification qui était déclaré indisponible.
- Ajout du panneau de notifications et de ses états.
- Recentrage du bloc éditorial de la page de connexion et suppression des translations verticales contradictoires.
- Suppression de quelques règles manifestement redondantes ou obsolètes.
- Ajout de styles dédiés au profil et aux listes administratives.

### `tsconfig.json`
- Ajout de `DOM.Iterable` aux bibliothèques TypeScript afin de prendre en charge `FormData` et `Object.fromEntries` avec la configuration TypeScript fournie.

## Vérifications effectuées

- `tsc --noEmit` : réussi avec le compilateur TypeScript 5.8.3 disponible dans l'environnement de contrôle.
- Analyse syntaxique CSS avec `tinycss2` : aucune erreur de syntaxe détectée.
- Routes frontend repérées : accueil, liste et création de patientes, fiche patiente, rendez-vous, téléexpertise, profil, notifications, structures, utilisateurs, dossier patiente, urgence, audit et route 404.

## Limites de validation

Le ZIP fourni contient des dépendances natives Windows dans `node_modules`. L'environnement de contrôle est Linux : le binaire natif Rolldown/Vite Windows ne peut pas être exécuté ici. Le build Vite complet n'a donc pas pu être validé dans cet environnement. Il faudra lancer `npm run build` dans l'environnement Windows du projet après extraction.

Les appels API réels et les parcours navigateur des six rôles n'ont pas été rejoués dans cette passe.

## Suite de la refonte

Cette livraison est une première tranche, pas une déclaration que toutes les pages sont terminées. Les prochaines passes doivent porter notamment sur :
- les tableaux de bord et leurs statistiques ;
- la fiche patiente et ses sections médicales ;
- la téléexpertise et ses détails ;
- les rendez-vous et le calendrier ;
- les formulaires d'inscription et les codes de liaison ;
- les espaces administrateur et super-administrateur ;
- les alertes, modales et composants restants ;
- la revue systématique des styles et classes CSS encore présents.


## Deuxième passe — sections cliniques du dossier patiente

### `src/clinical.tsx`
- Refonte du composant commun des sections Prescriptions, Références et orientations, et Alertes.
- Hiérarchie plus claire entre titre, action d'ajout, formulaire et éléments enregistrés.
- États de chargement, erreurs, réessai et listes vides harmonisés.
- Statuts visuels différenciés sans modifier les valeurs métier reçues du serveur.
- Actions protégées contre les doubles clics pendant leur exécution.
- Messages de confirmation conservés pour les actions sensibles d'arrêt ou d'annulation.
- Remplacement de la saisie native `prompt()` pour clôturer une alerte par un formulaire intégré, avec note obligatoire et confirmation explicite.
- Formulaires mieux structurés et libellés raccourcis pour rester orientés utilisateur.
- Suppression des indications techniques internes affichées aux professionnels.

### `src/index.css`
- Ajout de styles dédiés aux sections cliniques : barre de titre, actions, statuts, métadonnées, erreurs, formulaires et confirmation de clôture.
- Ajustements responsive pour les listes et formulaires sur petits écrans.
- Prise en compte de `prefers-reduced-motion` dans les sections médicales.

### Vérifications de cette passe
- `tsc --noEmit` avec TypeScript 5.8.3 disponible dans l'environnement de contrôle : réussi.
- Analyse syntaxique CSS : à confirmer lors de la validation du paquet final.
- Build Vite complet : non exécuté dans cet environnement, car les dépendances natives du ZIP fourni ciblent Windows. Le build Windows de la copie de test reste le contrôle de référence.
- Les appels API et permissions n'ont pas été modifiés. Les tests navigateur des actions de cette passe restent à réaliser.

## Quatrième passe — espace de téléexpertise

### `src/more.tsx`
- Refonte de la liste des demandes avec hiérarchie visuelle, statuts, priorités et informations de suivi plus faciles à parcourir.
- Ajout d'indicateurs de synthèse à partir des demandes déjà chargées (volume, demandes soumises, prises en charge et avis rendus).
- Refonte du formulaire de création : libellés plus explicites, champs mieux organisés, aide à la rédaction et états d'enregistrement.
- Réorganisation de la fiche d'une demande : résumé clinique, question, statut, priorité, décision finale et actions regroupés par usage.
- Présentation distincte des échanges et des avis du spécialiste, avec dates et rôles des auteurs.
- Formulaires d'envoi de message et de transmission d'avis clarifiés ; protection des actions contre les doubles soumissions.
- Conservation des conditions d'affichage selon le rôle et le statut, ainsi que des mêmes routes et payloads API.

### `src/modules3.tsx`
- Refonte de la section des pièces jointes : état de chargement, liste des documents, ajout d'un document existant et retours d'erreur.
- Conservation de l'endpoint et du payload existants pour l'association d'un document à une demande.

### `src/index.css`
- Ajout d'un système de styles dédié à la téléexpertise : statuts, priorités, cartes de demande, résumé, messagerie, avis, pièces jointes et formulaires.
- Adaptation des grilles et actions aux écrans mobiles.

### Vérifications de cette passe
- Transpilation syntaxique TypeScript/TSX de `more.tsx` et `modules3.tsx` : aucune erreur de syntaxe.
- Analyse syntaxique CSS : aucune erreur de premier niveau.
- `npm run build` : non validé dans l'environnement de contrôle, car les dépendances locales sont incomplètes (`vite/client` absent). À exécuter dans l'environnement Windows après `npm install`.
- Aucun endpoint, nom de champ API, payload métier ou contrôle de permission n'a été volontairement modifié.
- Les parcours navigateur et les appels API réels de cette passe restent à tester.


## Cinquième passe — tableaux de bord et rendez-vous
- Tableau de bord : contextualisation des indicateurs, hiérarchie visuelle des cartes et accès rapides vers rendez-vous et téléexpertise. Aucun chiffre ou indicateur calculé côté interface.
- Rendez-vous : titre et sélecteur liste/calendrier plus explicites, badges de statut cohérents, calendrier avec repère du jour, jours ayant des événements et détail de la date sélectionnée.
- Création : validation défensive de la date, état d'enregistrement et prévention des doubles soumissions.
- Aucun changement de route, contrat API, permission ou règle métier/backend.

## Sixième passe — portail patiente et administration

- Portail patiente : en-tête d'accueil plus lisible, repère de dossier personnel et navigation rapide vers coordonnées, suivi, documents et messages.
- Regroupement visuel de la chronologie, des consultations partagées, recommandations et prescriptions dans une zone de suivi.
- Administration des utilisateurs et des structures : formulaires d'édition mieux identifiés, en-têtes contextuels et fermeture explicite.
- Styles responsive et focus clavier pour la navigation du portail ; les sections utilisent des ancres DOM sans modifier le routage.
- Aucun changement de route API, de payload, de règle clinique ou de permission.
- Vérification statique CSS : aucune erreur de parsing. Build complet à confirmer sous Windows avec `npm install` puis `npm run build`.

## Septième passe — finition transversale
- Renforcement cohérent des indicateurs de focus clavier sur liens, boutons et champs.
- États désactivés plus explicites et prévention des débordements de contenu dans les formulaires et cartes.
- Défilement horizontal maîtrisé pour les tableaux sur petits écrans, sans comprimer les colonnes.
- Ajustements mobiles des grilles de formulaires, actions cliniques, barres d'outils et calendrier.
- Respect global de la préférence système de réduction des animations.
- Aucun changement des appels API, règles métier, rôles ou permissions.

## Huitième passe — Connexion et inscription patiente

- Refonte éditoriale du panneau gauche : message de positionnement plus professionnel, hiérarchie typographique, trois bénéfices fonctionnels, signature de marque et fond photographique assombri.
- Recomposition du panneau de connexion : titres et textes clarifiés, champs plus lisibles, bouton principal renforcé, indication de sécurité et meilleure respiration.
- Déplacement de l'accès « Créer mon compte patiente » dans le panneau droit, sous le formulaire de connexion, sous forme de carte dédiée. Suppression du lien isolé placé sous l'écran qui provoquait le débordement vertical.
- Refonte de l'inscription patiente dans la même identité visuelle : panneau éditorial, formulaire structuré, prénom/nom côte à côte sur grand écran, champs avec aides visuelles, retour en haut et note sur le code de liaison.
- Écran de confirmation d'inscription harmonisé avec les écrans d'authentification.
- Adaptation responsive : composition compacte sur mobile, formulaire scrollable si nécessaire et suppression des débordements dus au lien de création de compte.
- Contrats API et payloads d'inscription inchangés ; aucune modification backend ni des rôles/permissions.

## Neuvième passe — Authentification cadrée et compacte
- Recomposition des écrans connexion et inscription en deux panneaux équilibrés, dimensionnés sur la hauteur de la fenêtre desktop.
- Suppression des textes promotionnels longs au profit d'une identité éditoriale courte et directe.
- Image de fond confinée au panneau gauche, recadrée en `cover` sans imposer la hauteur du document.
- Panneau droit centré, champs et espacements resserrés ; accès patiente compact intégré à la zone de connexion.
- Inscription patiente simplifiée visuellement, retour à la connexion discret, formulaires adaptatifs.
- Sur mobile, retour à un flux vertical naturel avec largeur contenue et sans débordement horizontal.
- Aucun changement d'API, de backend ou de permissions.

## Dixième passe — équilibre vertical et authentification mobile
- Descente du bloc éditorial du panneau gauche pour le rapprocher du centre visuel de l'écran, sans déplacer les repères de marque et de pied de panneau.
- Ajout d'une respiration au-dessus du bouton « Accéder à mon espace », après le champ mot de passe.
- Espacement accru sous l'indication d'accès sécurisé et avant le bloc de création de compte patiente.
- Sur mobile, suppression du grand panneau photo placé au-dessus du formulaire : la connexion devient une carte unique, centrée, avec une signature GYFFAWO compacte.
- Sur mobile, l'inscription conserve uniquement une barre de marque courte ; le texte éditorial et le grand panneau photo sont retirés pour laisser la priorité au formulaire.
- Aucun changement d'API, de backend, de payload, de règles cliniques ou de permissions.
