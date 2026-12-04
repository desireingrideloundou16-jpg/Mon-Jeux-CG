# Décision technique — Douze rubriques des destinations, coordonnées des destinations cartographiées, photos publiées protégées

- **Date :** 4 décembre 2026
- **Statut :** implémenté et testé localement (PostgreSQL PGlite + interface en mode simulé) ; **non appliqué** à un projet Supabase ; aucun contenu, aucune coordonnée et aucun contour de région réels saisis
- **Demande :** « Correction du modèle des destinations — rubriques complètes et coordonnées géographiques » (V1.0)
- **Migration :** `supabase/migrations/20261204001000_destination_sections.sql` (les migrations 0001 à 0009 sont inchangées)
- **Sauvegarde préalable :** `Documents\Sauvegardes-jeu-cameroun\jeu-cameroun-2026-12-04-4058749.bundle` (S9b, destinations, migration 0009 ; restauration d'essai réussie)
- **Remplace :** la section 4 de `2026-12-04-destinations-back-office.md` (rubriques regroupées) et la règle « coordonnées jamais obligatoires »

## 1. Les douze rubriques

Chaque rubrique a deux colonnes indépendantes, `<clé>_fr` et `<clé>_en` (texte facultatif, 5 000 caractères, mêmes contrôles que S6). Aucune langue n'est jamais recopiée dans l'autre.

| # | Rubrique | Clé | Colonnes |
|---|---|---|---|
| 1 | Présentation générale | `overview` | **nouvelles** (le résumé `summary_fr/en`, obligatoire pour publier, reste à part et s'affiche dans cette rubrique) |
| 2 | Histoire | `history` | S6, inchangées |
| 3 | Géographie | `geography` | nouvelles |
| 4 | Relief | `relief` | nouvelles |
| 5 | Climat | `climate` | nouvelles |
| 6 | Nature et environnement | `environment` | S6, inchangées |
| 7 | Faune et flore | `wildlife` | nouvelles |
| 8 | Culture | `culture` | S6, inchangées |
| 9 | Langues et traditions | `languages` | nouvelles |
| 10 | Patrimoine | `heritage` | nouvelles |
| 11 | Tourisme | `tourism` | S6, inchangées |
| 12 | Lieux et sites remarquables | `places` | nouvelles |

L'ordre est défini une seule fois (`DESTINATION_SECTIONS`, `packages/shared`) : le jeu peut lire et présenter chaque rubrique séparément. Les sources peuvent être liées à chacune des douze rubriques (sujets ajoutés à `destination_sources.topic`).

## 2. Anciennes données

- Les quatre colonnes de S6 **sont** quatre des douze rubriques : elles ne sont ni renommées, ni déplacées, ni supprimées. Aucune donnée n'est copiée, coupée ni effacée ; les composants existants (S6, S8, S9b, back-office) continuent de lire les mêmes colonnes.
- Pendant un jour, l'écran (non appliqué à Supabase) affichait des libellés regroupés : « Culture, patrimoine, langues et traditions » et « Géographie, relief, climat, nature et environnement ». Un texte saisi sous ces libellés reste dans `culture` ou `environment` ; le découper automatiquement exigerait d'interpréter le texte, ce qui est exclu. À relire à la main si un tel texte existe (aucun projet distant n'en contient).
- Test : une base créée avec les migrations 0001 à 0009, remplie, puis migrée en 0010, garde toutes ses valeurs (`destination_sections_map.test.ts`).

## 3. Coordonnées

| Destination | Règle | Contrôlé par |
|---|---|---|
| Publiée, ni sur la carte ni dans le parcours | Coordonnées facultatives. Si présentes : source, vérification humaine, emprise du Cameroun | S6 (contraintes et déclencheur) |
| Cartographiée (`on_map`) ou du parcours (`main_path_stage`) et publiée | Coordonnées **obligatoires**, sourcées, vérifiées, et **dans le contour de sa région** | Déclencheur `destinations_publication_map` (0010) |

- Le contrôle porte sur la publication et sur toute modification d'une destination publiée qui touche la carte, l'étape, les coordonnées ou la localisation ; dépublier reste toujours possible ; une destination brouillon peut être préparée librement.
- « Cohérentes avec la localisation administrative » : le point doit être dans le **contour GeoJSON sourcé** de la région (`regions.boundary_geojson`, S6). Si le contour de la région n'est pas chargé, la cartographie est **refusée** (`destination_region_boundary_missing`) plutôt qu'acceptée sans contrôle.
- **Jouable** = publiée, cartographiée ou dans le parcours, coordonnées vérifiées (`_destination_playable`). `_destination_accessible` (S8) est remplacée pour l'exiger : le moteur de quiz ne démarre jamais une partie sur une autre destination (`destination_locked`). La règle partagée (`isPlayableDestination`, `accessibleDestinations`) est identique.
- Une ligne publiée avant 0010 qui ne respecte pas la règle n'est plus jouable ; ses textes restent modifiables ; changer son étape ou sa carte exige des coordonnées conformes.

## 4. Photographies publiées

- **Base :** déclencheur `destination_photos_keep_published` : une photo publiée ne peut pas être supprimée (`photo_published`), même par un super administrateur. Dépublier d'abord (par exemple si les droits sont retirés). Exception : suppression en cascade d'une destination brouillon.
- **Storage :** les politiques `destinations_admin_update` et `destinations_admin_delete` sont recréées pour interdire le remplacement et l'effacement du fichier d'une photo publiée. **Non testé** : le schéma `storage` n'existe pas dans les tests locaux et aucun projet Supabase de test n'a été utilisé.
- Permissions inchangées (écriture : administrateur et plus ; modérateur : lecture). Toutes les opérations restent journalisées (`audit_logs`, déclencheurs S6), y compris la suppression d'une photo.

## 5. Back-office

- Fiche : navigation interne vers les douze rubriques, état de chaque rubrique (vide, FR seul, EN seul, FR + EN), aide de contenu par rubrique, compteurs de caractères, champs larges pour les longues descriptions.
- Coordonnées : case « Afficher sur la carte interactive », explication de la règle, message si le contour de la région n'est pas chargé.
- Liste : badge « Carte », filtre « Sur la carte ». Parcours : alerte pour toute destination sans coordonnées vérifiées.
- Lecture : `admin_search_destinations` et `admin_main_path_overview` remplacées (même signature, champs ajoutés) ; `admin_regions_with_boundary` ajoutée (modérateur et plus).

## 6. Limites et décisions ouvertes

- **Contours des régions** : aucun n'est chargé. Tant qu'un contour sourcé n'est pas fourni, aucune destination ne peut être publiée sur la carte ou dans le parcours : la première destination jouable (S7) en dépend.
- La précision des coordonnées n'a pas de seuil chiffré (5 décimales au plus, comme S6) ; la vérification humaine en tient lieu.
- La cohérence avec la **localité** (et non seulement la région) n'est pas contrôlée : les localités n'ont pas de contour.
- Si le contour d'une région est modifié, les destinations déjà publiées ne sont pas recontrôlées automatiquement.
- Storage réel non testé ; non appliqué à Supabase.

## 7. Tests

- SQL : `supabase/tests/destination_sections_map.test.ts` (15 tests). Les jeux de données de test S8 et S9b ont été complétés (destinations de test cartographiées avec coordonnées et contour **de test**, `supabase/tests/support/playable.ts`) ; leurs assertions sont inchangées.
- Partagés : +6 tests ; interface et mode simulé : +5 tests.
