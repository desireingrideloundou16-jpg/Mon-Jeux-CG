# Première simulation de partie — 10/12/2026

Simulation d'un nouveau joueur, sur **mobile (375 × 812)**, avec le **backend local** et ses données de démonstration (« [DÉMO] »).
La préproduction en ligne n'a pas pu servir : aucune destination n'y est publiée, et le défi du jour et le quiz par catégorie y sont désactivés, car les 18 paramètres ne sont pas appliqués.

Compte de test : `scripts/local-backend/simulation-accounts.json`. Il existe uniquement sur le backend local.

## Parcours joué

| Étape | Résultat |
|---|---|
| Accueil | « Mboaquiz » et le slogan s'affichent |
| Création de compte (e-mail et mot de passe) | OK |
| Profil : pseudonyme « Simu_Ndolè », région Littoral | OK : message de bienvenue, niveau 1, 3 vies, 0 Quiz Coin |
| « Comment jouer » | OK, se ferme avec « Compris » |
| Carte, puis destination de démonstration | OK : fiche, bouton « Jouer (5 questions) » |
| Quiz : chronomètre, réponses, correction, explication | OK |
| Mauvaises réponses : 1 bonne sur 4, vies de 3 à 0 | OK : partie en pause, heure de la prochaine vie, reprise promise |
| Abandon (avec confirmation) | OK : « Partie abandonnée », 1/5 (4 requises) |
| « Donner mon avis », puis « Signaler une erreur » | OK : « Suggestion envoyée à l'équipe éditoriale », « 1 en attente » |
| 12 rubriques de l'accueil | Toutes s'ouvrent, sans erreur dans la console |

## Corrigé pendant la simulation

1. La mention « question non relue » renvoyait vers un bouton « Signaler une erreur » qui n'existe pas en fin de partie. Elle indique maintenant le vrai chemin : « Donner mon avis sur les questions », puis « Signaler une erreur ».
2. Plusieurs textes du jeu étaient devenus **faux** depuis l'adoption des questions IA non relues :
   - les Réglages affirmaient que les questions IA sont « vérifiées … par une personne avant publication » ;
   - les mini-jeux annonçaient des questions « vérifiées par l'équipe » ;
   - le quiz par catégorie parlait de questions « validées ».

   Ces textes disent maintenant « publiées » et expliquent la bêta non relue (FR et EN).

## Reste à faire avant de publier

**Bloquant**

- **Contenu en ligne :**
  - aucune destination publiée ;
  - 11 questions seulement ;
  - les 18 paramètres ne sont pas appliqués en préproduction.
- ~~**Bandeau du jeu**~~ : retiré le 10/12/2026 ; la barre du haut affiche « Mboaquiz », et l'onglet du navigateur aussi.
- **Hébergement :** aucun hébergeur ni nom de domaine pour la landing et le jeu.
- **Contact :** pas d'adresse de contact publique sur la landing ni dans les mentions légales.
- **Pages légales :** toujours marquées « PROJET — à faire valider par un juriste ».
- **E-mails :** l'envoi réel (inscription, mot de passe oublié) n'est pas testé sur la préproduction.

**À améliorer**

- Le bouton « Retour à l'accueil » est peu lisible sur la carte (contraste faible).
- Le signalement d'une erreur demande deux clics après la partie : un bouton direct sous chaque question non relue serait plus simple.
- La confirmation d'abandon utilise la boîte de dialogue native du navigateur : à vérifier sur de vrais téléphones Android.
- L'affichage du profil reste plusieurs secondes sur « Chargement… ».
