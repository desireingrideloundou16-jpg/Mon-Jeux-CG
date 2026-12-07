# Décision — Simplification du périmètre du jeu

- **Date :** 7 décembre 2026
- **Décideur :** porteur du projet
- **Statut :** implémenté et testé localement ; **non appliqué** à un projet Supabase distant
- **Migrations :** `20261204001700_simplification.sql` (nouvelle) ; `20261204001800_extras.sql` (bloc en cours, jamais appliqué, renuméroté et allégé des cosmétiques). Les migrations 0001 à 0016 sont inchangées.

## Retiré

| Élément | Base | Jeu | Back-office |
|---|---|---|---|
| Amitiés (demandes, listes, retrait) | tables `friend_requests` supprimées, fonctions `friend_*`, `friends_overview` supprimées | onglet « Amis » retiré | — |
| Statut en ligne | `player_presence` renommée `player_activity` (date PRIVÉE, jamais montrée, utilisée seulement pour la récompense de retour) ; `presence_ping` → `activity_ping` | plus d'indicateur en ligne/hors ligne | — |
| Messagerie privée et réactions | `direct_messages`, `message_reactions`, fonctions `message*` supprimées ; réglage `social_rules` supprimé | onglet « Messages » retiré | état « messagerie » retiré |
| Classement « amis » | portée `friends` refusée par `leaderboard` | filtre retiré | — |
| Notifications d'amitié et de message | supprimées (types `friend_request`, `friend_accepted`, `message`) | — | — |
| Véhicules, accessoires, cosmétiques | jamais appliqués (retirés du bloc 0018 avant toute application) | — | — |
| Personnages et avatars | `avatar_catalog`, `profiles.avatar_key`, `change_my_avatar`, `admin_*_avatar` supprimés ; `create_my_profile(pseudonyme, région, langue)` | choix et changement de personnage retirés ; initiales du pseudonyme | section « Personnages » retirée |

Les fichiers éventuellement déjà déposés dans le compartiment Storage « avatars » ne sont **pas** effacés (seules les autorisations d'écriture sont retirées).

## Quiz Coins

Uniquement pour acheter des vies (plafond de 3, régénération inchangée) et les aides 50/50 et indice. Garde-fous en base :

- `item_catalog_aids_only` : le catalogue d'objets ne peut contenir que `fifty_fifty` et `hint` ;
- `reward_ledger_coins_spend` : aucun débit de Quiz Coins pour une autre raison que `life_purchase` ou `shop_purchase` (aides).

Les gains (parties, missions, récompenses, publicité prévue) sont inchangés.

## Conservé

Duels (par pseudonyme, sans amitié, avec notification), tournois, classements national et régional, saisons, compétitions ; blocage et signalement d'un joueur, restrictions, modération des commentaires, suggestions et notes de questions ; profil public simple (pseudonyme, région, niveau, XP, statistiques, destinations).

## Carte

Le joueur est représenté par un **point** : destination choisie, sinon destination de la partie en cours, sinon dernière destination terminée, sinon dernière découverte. Le point se déplace (animation courte, désactivée si l'utilisateur réduit les animations). Marqueurs, contours des régions et fiches inchangés ; la scène 3D d'arrière-plan n'affichait aucun personnage et reste inchangée.
