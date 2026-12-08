# Étape 6 — Optimisation, qualité et expérience joueur

Toutes les mesures ont été prises le 2026-12-08 dans le navigateur intégré, sur le serveur de développement relié au backend local. Ce ne sont pas des mesures sur un vrai téléphone. Les tailles 375 × 812 et 360 × 640 sont des émulations, sans aucun appareil physique.

## Test du calendrier
- **Cause :** le test comparait le jour du jeu (Africa/Douala, UTC+1) au `current_date` UTC. Il échouait donc entre 23 h et minuit UTC.
- **Correction :** le test utilise désormais le jour du serveur (`_period('daily')`). Les règles de progression ne changent pas.
- **Nouveaux tests déterministes :**
  - heures de référence 22:59:59Z, 23:00Z, 23:31Z, l'été et le Nouvel An ;
  - fuseaux extrêmes (Etc/GMT-14, Etc/GMT+12).
- **Preuve :** avec le serveur réglé sur Etc/GMT+12, l'ancien test échoue et le nouveau passe.

## Performances (problèmes réels → corrections)

| Problème réel | Correction | Mesure |
|---|---|---|
| Three.js était dans le paquet initial | La scène 3D se charge en arrière-plan | Paquet JS initial : 870 kB → 510 kB (224 → 136 kB gzip) |
| Requêtes de démarrage en double : session, profil, `getUser` réseau, régions | — | 19 → 11 requêtes ; dernière réponse à 456 ms au lieu de 827 ms (une seule mesure) |
| Régions rechargées à chaque ouverture de la carte | Régions mises en cache | Carte : 7 requêtes, ~125 ms |

- **3D stable dans le temps :**
  - 60 i/s, 6 appels de dessin, 41 362 triangles ;
  - 4 géométries et 3 textures, sans fuite.
- **Qualité graphique automatique :** conservée.

## Expérience joueur
- **Nouveau joueur :**
  - un encadré « Premiers pas » en 4 points (carte, réussite, vies, progression) ;
  - il se ferme une fois pour toutes ;
  - le bouton d'accueil devient « Commencer ».
- **Fin de partie :** une section « Ta progression » affiche les gains réellement mesurés par le serveur, le niveau, la barre et les Quiz Coins.
- **Textes :** « Bonnes réponses : 4/5 ».
- **Quiz :**
  - la carte de question défile automatiquement dans l'écran ;
  - les quatre réponses sont visibles à 360 × 640.
- **Réseau (§7) :**
  - un bandeau signale la perte de connexion et son retour ;
  - pendant un quiz, la requête est relancée trois fois, puis un message clair s'affiche, et la partie reprend seule au retour du réseau ;
  - une réponse renvoyée reçoit la même correction : aucune double perte de vie ni double récompense.
- **Session expirée :** l'erreur (JWT expiré, PGRST301/303) est traduite en « Ta session a expiré », avec un bouton de connexion.
- **Clics répétés :** les réclamations et achats étaient déjà verrouillés, côté écran comme côté serveur, par des clés d'idempotence.

## Accessibilité
- Contraste vérifié sur ciel clair, sur l'accueil, le quiz et les réglages : aucun défaut restant.
- Corrections marquées ✓ / ✗ avec un texte lu par les lecteurs d'écran : la couleur n'est jamais le seul signal.
- Cibles tactiles d'au moins 44 à 48 px.
- Le focus revient au bouton Réglages après fermeture ; Échap ferme le dialogue.
- Le mouvement réduit est conservé.

## Back-office : page « Statistiques » (administrateurs)
Migration 0024 :
- **Données enregistrées :**
  - un jour d'activité par joueur ;
  - des codes d'erreur et des noms d'écran issus de listes fermées, plafonnés à 50 par jour.
- **Ce qui n'est pas stocké :** aucun texte libre, aucune adresse IP, aucun identifiant d'appareil.

Indicateurs :
- **Acquisition :** comptes, comptes vérifiés, inscriptions terminées, région déclarée.
- **Engagement :**
  - joueurs actifs sur 1 jour, 7 jours et 30 jours ;
  - parties par joueur et durée des parties ;
  - répartition par mode, destination et catégorie.
- **Rétention :**
  - retour à J1, J7 et J30 ;
  - séries en cours ;
  - récompenses réclamées.
- **Qualité :**
  - réussite de la première partie, abandons et parties expirées ;
  - questions et joueurs signalés ;
  - erreurs affichées et écran de sortie.
- **Publicité :**
  - vues vérifiées et récompenses accordées ;
  - propositions à 0 sans régie ;
  - **aucun revenu affiché tant qu'aucune régie réelle n'est connectée.**

Ce qui n'est pas mesuré est affiché « non mesuré ». C'est le cas du temps passé en dehors des parties.

## Sécurité
- **Audit des fonctions exécutables par un visiteur anonyme :** trois fonctions d'administration de la migration 0023 restaient appelables. Elles refusaient déjà l'accès, mais la règle n'était pas respectée. Elles sont fermées par la migration 0025.
- **Nouveaux tests invariants :**
  - seules `featured_photos` et `quiz_rules` sont publiques ;
  - aucune fonction interne privilégiée n'est appelable par un joueur.
- **Règles déjà en place :** la RLS est active sur toutes les tables (test existant).

## Vérifications

| Vérification | Résultat |
|---|---|
| TypeScript | OK |
| Tests | 67 fichiers, 699 tests, tous réussis |
| Builds de production (exécutés l'un après l'autre) | OK |
| Paquets de production | Aucun code simulé |
| Migrations 0024 et 0025 | Appliquées sur le backend **local** uniquement |

## Reste à faire
- Mesures sur de vrais téléphones Android : aucun appareil disponible.
- Le build de production refuse le backend local, ce qui est voulu. Les temps de réponse ont donc été mesurés en développement.
- Le paquet principal du back-office (696 kB) est inchangé et antérieur à cette étape.
- Les publicités proposées ne seront comptées qu'à la connexion d'une régie.
