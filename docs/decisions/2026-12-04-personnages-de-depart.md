# Décision technique — Catalogue des personnages de départ

- **Date :** 4 décembre 2026
- **Statut :** **REMPLACÉE le 7 décembre 2026** — personnages et avatars retirés du périmètre (voir `2026-12-07-simplification-du-perimetre.md`, migration 0017). Document conservé pour l'historique.
- **Référence :** cahier des charges §19.3 et §19.4 ; feuille de route, phases 2 et 10
- **Migration :** `supabase/migrations/20261204000500_starter_characters.sql` (les migrations 0001 à 0004 sont inchangées)

## 1. Architecture retenue

```text
Back-office (apps/admin)                 Jeu (apps/game)
  Section « Personnages »                  Création de profil  ─┐
  CharacterCatalog ──┐                     Changer de personnage├─ AccountAdapter
                     │                     Accueil (secours)  ──┘
                     ▼                                │
  Supabase : fonctions admin_* (rôle admin)    lecture RLS (actifs) + change_my_avatar
             table avatar_catalog  ◄───── profiles.avatar_key (clé étrangère existante)
             audit_logs (journal en ajout seul)
             Storage « avatars » (portraits, modèles .glb futurs)
packages/shared/src/characters.ts : règles de validation communes (identiques au SQL)
```

| Élément | Choix | Raison |
|---|---|---|
| Table | **Enrichir `avatar_catalog`** (migration 0001) au lieu d'en créer une autre | `profiles.avatar_key` la référence déjà ; aucune donnée à migrer |
| Statuts | `draft` → `active` ↔ `inactive`, colonne `status` qui fait foi ; `is_active` d'origine synchronisé par déclencheur | Les fonctions validées (`create_my_profile`) et les données existantes continuent de fonctionner sans modification |
| Écritures | Uniquement `admin_create_avatar`, `admin_update_avatar` et `admin_set_avatar_status` (rôle **admin** minimum, vérifié en base) | Même modèle que les invitations (migration 0002) |
| Lecture | Visiteurs et joueurs : personnages **actifs** seulement (RLS). Modérateurs et plus : tout le catalogue, en lecture | Les brouillons restent invisibles aux joueurs |
| Journal | Chaque création, modification (liste des champs changés) et changement de statut est inscrit dans `audit_logs`, avec l'auteur | Exigence de traçabilité ; le journal ne peut être ni modifié ni effacé |
| Choix du joueur | `change_my_avatar(clé)` agit uniquement sur le profil de l'appelant ; seuls les personnages **de départ actifs** sont acceptés | Une requête manipulée (clé désactivée, inventée, brouillon ou cosmétique) est refusée par le serveur |
| Visuels | Chemins dans le compartiment Storage public `avatars`, sous `starters/<clé>/…`. Portraits WebP, PNG ou JPEG de **300 Ko** maximum (le compartiment accepte 1 Mo). Modèle `.glb` facultatif, prévu pour la 3D | Ressources légères pour les appareils modestes ; aucune URL externe arbitraire |

## 2. Décisions prises

| # | Décision |
|---|---|
| C1 | Un personnage est créé en **brouillon**. Pour l'activer, il faut un nom en français, un nom en anglais et un portrait. Un personnage actif ne peut pas perdre son portrait. |
| C2 | Le retour au brouillon est interdit : un personnage déjà proposé a pu être choisi par des joueurs. |
| C3 | **Aucune suppression** : on désactive. Les profils gardent leur référence. |
| C4 | Le dernier personnage de départ actif ne peut pas être désactivé ni retiré des personnages de départ (`avatar_last_active_starter`). Sinon, les nouveaux joueurs ne pourraient plus créer de profil. |
| C5 | La clé technique est **définitive**, protégée par un déclencheur, puisque les profils la référencent. |
| C6 | Noms (40 caractères au plus) et descriptions (280 au plus) en **français et en anglais**. Ils refusent les chevrons et les caractères de contrôle. L'interface du jeu échappe aussi tout texte. |
| C7 | La « présentation » (féminine, masculine ou neutre) est **facultative**. Elle servira à la compatibilité des futures tenues, sans rien imposer au joueur. |
| C8 | **Comportement de secours** : si le personnage d'un joueur est désactivé, son profil, son pseudonyme et sa progression restent intacts. L'accueil affiche un message neutre et propose d'en choisir un autre. Le joueur n'est rien imposé. |
| C9 | Les colonnes « créé par » et « modifié par » ne sont pas lisibles par les clients : l'historique se consulte dans le journal d'audit. |
| C10 | Mode simulé : les personnages sont des **exemples fictifs sans visuel** (silhouette neutre), sans aucune direction artistique. Le code simulé reste absent des builds de production ; la vérification a été renforcée. |

## 3. Évolution prévue (non implémentée)

L'architecture prévoit la personnalisation avancée de la V1.0, sans l'implémenter maintenant :

- une table `avatar_items` pour les éléments (cheveux, tenue, accessoire, etc.), avec :
  - un emplacement ;
  - une compatibilité de présentation ;
  - une origine : de départ, région, événement, progression ou récompense ;
  - un statut, sur le même modèle que `avatar_catalog` ;
- une table `player_avatar_items` pour les éléments débloqués, crédités par le futur module inventaire, de façon idempotente ;
- `profiles.avatar_loadout` pour les éléments portés, modifiés par une fonction contrôlée sur le modèle de `change_my_avatar` ;
- des ressources modulaires (§19.4) rangées sous `items/<clé>/…` dans le même compartiment.

L'ancienne ligne de développement `dev_cosmetic_hat` (non « de départ ») montre déjà qu'un élément non proposé au départ est refusé partout.

## 4. Limites

- Le **compartiment Storage et ses règles** sont créés par la migration uniquement si le schéma `storage` existe. Ils ne sont **pas couverts** par les tests locaux (PGlite) et seront à vérifier sur un projet Supabase (blocage B2).
- Pas de **recadrage ni de compression automatiques** des portraits : le poids et le format sont contrôlés, mais l'image doit être préparée avant l'envoi.
- Un portrait remplacé reste dans le stockage (nettoyage à prévoir avec la gestion des médias).
- Le jeu affiche un **portrait 2D**. Les modèles 3D (`.glb`) sont seulement référencés, en attendant la phase 3 et la direction artistique.
- Aucun personnage définitif n'existe : il faut les visuels et les textes, avec leurs droits.
