# Décision technique — Modèle géographique et destinations (bloc S6)

- **Date :** 4 décembre 2026
- **Statut :** modèle de données implémenté et testé localement (PostgreSQL PGlite) ; **non appliqué** à un projet Supabase ; aucun écran
- **Référence :** cahier des charges §5, §6, §19 ; feuille de route, phases 4, 5 et 10 ; plan d'exécution, bloc S6
- **Migration :** `supabase/migrations/20261204000600_geography.sql` (les migrations 0001 à 0005 sont inchangées)
- **Sauvegarde préalable :** `Documents\Sauvegardes-jeu-cameroun\jeu-cameroun-2026-12-04-8741a26.bundle` (historique Git complet, vérifié ; voir `LISEZMOI.txt` dans le même dossier)

## 1. Modèle de données

```text
regions (10, existantes : AD CE ES EN LT NO NW OU SU SW)
  │  + summary_fr/en, sort_order, boundary_geojson (+ source obligatoire)
  ├── departments ──── arrondissements
  │        │                 │
  │        └──── localities ◄┘   (ville, bourg, village, quartier, autre ; coordonnées facultatives et sourcées)
  │                   ▲
  └── destinations ───┘ (localité facultative, toujours de la même région)
         ├── destination_sources ──► content_sources (sources documentaires)
         ├── destination_photos  ──► content_sources (photo : crédit, licence, droits vérifiés)
         └── player_destination_progress (découverte, réussite, meilleur score)
```

| Table | Rôle | Points clés |
|---|---|---|
| `regions` | 10 régions (migration 0001) enrichies | Code immuable ; pas d'ajout ni de suppression ; modification par `admin_update_region` (rôle admin), journalisée |
| `departments`, `arrondissements` | Découpage administratif | Noms FR/EN obligatoires ; uniques par parent (sans tenir compte de la casse) ; chef-lieu facultatif, forcément dans le département |
| `localities` | Villes, villages… | Rattachement région → département → arrondissement vérifié par déclencheur ; département déduit de l'arrondissement |
| `destinations` | Fiche de destination | Slug stable ; 1 à 4 catégories (ville, site touristique, site naturel, monument, lieu historique, lieu culturel, lieu patrimonial) ; nom, résumé et 4 sections (histoire, culture, tourisme, environnement) en FR et EN ; coordonnées facultatives ; statut ; étape du parcours principal ; ordre |
| `content_sources` | Sources citées | Type, titre, auteur, éditeur, URL https, dates ; **notes internes jamais lisibles par les clients** |
| `destination_sources` | Source ↔ destination, par thème | Thèmes : général, histoire, culture, tourisme, environnement, coordonnées |
| `destination_photos` | Photos (Storage « destinations ») | Chemin contrôlé (jamais d'URL externe) ; textes alternatifs et légendes FR/EN ; crédit, licence, droits vérifiés ; une seule couverture |
| `player_destination_progress` | Progression du joueur | Écriture uniquement par fonction serveur ; chacun lit la sienne |

## 2. Décisions prises

| # | Décision |
|---|---|
| G1 | **Aucune donnée inventée.** La migration n'insère ni département, ni localité, ni destination, ni coordonnée. Le contenu sera saisi depuis le back-office, à partir de sources vérifiées (blocage B3). Les tests utilisent des données de test clairement nommées. |
| G2 | **Coordonnées facultatives**, jamais remplacées par 0. Si elles existent : la paire complète, dans le rectangle englobant du Cameroun (garde-fou contre les inversions, pas un contrôle de frontière) et avec une source. Une destination ne se publie qu'avec des coordonnées **vérifiées par une personne**, ou sans coordonnées. |
| G3 | **Publication contrôlée par la base** : noms et résumés FR **et** EN, au moins une source, localité de la même région. Un brouillon peut être incomplet ou dans une seule langue. |
| G4 | Statuts `draft` → `published` ↔ `unpublished`. **Pas de retour au brouillon** : une destination publiée a pu être découverte. **Suppression : brouillons uniquement**, et jamais si un joueur l'a découverte. |
| G5 | Une destination publiée **garde toujours au moins une source** ; une source citée ne peut pas être supprimée. |
| G6 | Une photo publiée exige : droits vérifiés, textes alternatifs FR et EN, crédit et licence. Elle n'est visible du public que si la destination l'est aussi. |
| G7 | **Droits** : lecture publique de la hiérarchie administrative ; destinations, photos et sources **publiées** seulement pour les visiteurs et joueurs ; tout le contenu en lecture pour les modérateurs et plus ; **écriture : rôle admin** (RLS, `has_admin_role`), y compris pour un admin suspendu → refusé. |
| G8 | **Traçabilité** : auteur et dates fixés par la base (valeurs du client ignorées) ; chaque insertion, modification (liste des champs) et changement de statut est inscrit dans `audit_logs`. Les colonnes « créé par / modifié par » ne sont pas lisibles par les clients. |
| G9 | **Cohérence de la hiérarchie** : toute contradiction (`geo_hierarchy_mismatch`) est refusée ; un parent qui a déjà des localités ne change plus de rattachement, une localité liée à une destination ne change plus de région (`geo_hierarchy_locked`). |
| G10 | Les régions restent **non modifiables directement** (comportement validé de la migration 0001) ; une fonction dédiée, réservée aux admins, modifie leur présentation. |
| G11 | Contour des régions (`boundary_geojson`) prévu pour la carte, **vide** tant que la source et la licence ne sont pas choisies (blocage B6). |

## 3. Exploration (préparée, non affichée)

Règle validée : **un parcours principal structuré, avec un choix libre** parmi plusieurs destinations accessibles.

- `destinations.main_path_stage` : étape du parcours (1, 2, 3…). Plusieurs destinations sur la même étape = le joueur choisit laquelle faire. `null` = hors parcours (découverte libre, toujours accessible).
- `accessibleDestinations()` (`packages/shared/src/geography.ts`) : l'étape suivante s'ouvre dès qu'**une** destination de l'étape courante est réussie. Calcul pur et testé ; il sera repris côté serveur avec le moteur de quiz (S8), qui écrira `completed_at` et `best_score`. Le seuil exact reste à confirmer avec le contenu.
- `record_destination_discovery(id)` : enregistre la découverte d'une destination **publiée** (idempotent) ; refuse les brouillons, les destinations dépubliées ou inconnues, et les comptes sans profil.
- Sélection des régions, présentation avant le départ et quiz par destination s'appuieront sur ces tables ; **aucune carte ni animation 3D** n'est réalisée dans ce bloc.

## 4. Back-office (préparé)

- `apps/admin/src/geography/repository.ts` : interface `GeographyRepository` (liste, création, modification, publication/dépublication, suppression de brouillon, sources), correspondances lignes ↔ objets, codes d'erreur traduisibles (jamais le message brut).
- `apps/admin/src/geography/supabaseRepository.ts` : implémentation Supabase (lecture des seules colonnes autorisées ; aucune clé privilégiée).
- `packages/shared/src/geography.ts` : constantes, pré-validation du formulaire et conditions de publication **identiques au SQL**, slug proposé, chemin des photos.
- Permissions réutilisées : `has_admin_role` (admin pour écrire, modérateur pour lire), journal `audit_logs`.
- **Reste à faire** (bloc ultérieur, phase 10) : écrans (liste, formulaire bilingue, envoi de photos, sources, publication), gestion des départements et localités, saisie des contours.

## 5. Limites

- Le **compartiment Storage « destinations »** (512 Ko par fichier) et ses règles ne sont créés que si le schéma `storage` existe : **non couverts** par les tests locaux (blocage B2).
- Le rectangle du Cameroun ne garantit pas qu'un point est dans le pays ; la vérification humaine (`coordinates_verified`) reste nécessaire.
- Pas d'écran : le modèle n'est utilisable que par SQL ou par le module d'accès, en attendant la phase 10.
- La progression ne fait qu'enregistrer la découverte ; la réussite dépend du moteur de quiz (S8).
- Aucune donnée réelle n'est présente ; les noms et découpages administratifs devront être saisis depuis une source officielle.
