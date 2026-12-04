# Destination pilote : Yaoundé (S7, préparation)

Date : 2026-12-04. Statut : **brouillon, NON jouable**. Aucune migration modifiée, aucune
règle de validation assouplie, rien de publié, aucune base distante touchée.

## Fichiers

| Fichier | Rôle |
|---|---|
| `content/destinations/yaounde.json` | Fiche : 5 sources, 12 rubriques FR/EN avec leurs sources, Mfoundi, 7 arrondissements, localité, photos candidates, points à vérifier |
| `content/geo/centre-adm1.geojson` | Contour réel de la région du Centre (OCHA/INC, CC BY-IGO), géométrie non transformée |
| `scripts/content-sql.mjs` | Contrôle la fiche, puis produit un SQL d'import idempotent qui ne remplace rien (base locale) |
| `supabase/tests/yaounde_content.test.ts` | 15 tests : contenu, import PGlite, contour réel, refus de publication, moteur de jeu, back-office |
| `apps/admin/src/destinations/yaounde.test.tsx` | Affichage de la fiche dans l'éditeur du back-office |

Usage : `node scripts/content-sql.mjs content/destinations/yaounde.json > yaounde.sql`
(ne pas exécuter sur un projet distant sans accord).

## Sources

| Clé | Source | Usage |
|---|---|---|
| minat | MINAT, page « Centre » (2023) | statut de capitale, Mfoundi, voisins, cours d'eau |
| arc | Association des Régions du Cameroun, vitrine Centre | peuples, relief, climat, sites touristiques |
| crc | Conseil régional du Centre, présentation (9 juin 2022) | sièges des 7 communes, langue fang-beti, relief régional |
| hdx | OCHA / INC, COD-AB v01, HDX `cod-ab-cmr` (CC BY-IGO) | contour, Mfoundi, arrondissements, point de Yaoundé |
| universalis | R. Pourtier, « Yaoundé », Encyclopædia Universalis (partie libre) | histoire, relief, climat, population, économie |

Toutes ont été consultées le 2026-12-04. Les chiffres divergents sont signalés dans les notes
des sources (superficie, densité, population, saisons).

## Contenu : complet / à vérifier

- **Rempli et sourcé (11 rubriques)** : présentation, histoire, géographie, relief, climat,
  nature et environnement, culture, langues et traditions, patrimoine, tourisme, lieux remarquables.
  Plusieurs rubriques restent partielles (voir `toVerify` dans la fiche).
- **Vide (1)** : faune et flore. Aucune source propre à Yaoundé n'a été trouvée.
- **À vérifier ou compléter** :
  - décrets et dates de l'histoire municipale ;
  - normales climatiques (météorologie nationale) ;
  - population (INS 2024 / BUCREP) ;
  - langues officielles et parlées en ville ;
  - dates et auteurs du Monument de la Réunification ;
  - situation et altitude du mont Fébé ;
  - Bois Sainte-Anastasie, cathédrale Notre-Dame des Victoires, marché Mokolo, boulevard du 20 Mai.
- **Non consultés ou non accessibles** :
  - yaounde.cm/la-ville-de-yaounde/ : 404 ;
  - annuaire INS 2024 ;
  - geoportail.cm.

## Données géographiques

- **Archive** `cmr_admin_boundaries.geojson.zip` :
  - SHA-256 `f24a75c4…14ab5a` ;
  - téléchargée le 2026-12-04 avec le classeur `.xlsx` ;
  - CRS : OGC CRS84 (WGS 84, ordre lng, lat).
- **Contour du Centre** (CM002) :
  - Polygon, 1 anneau, 4 114 sommets, fermé ;
  - aucune auto-intersection détectée ;
  - emprise lng 10,23–13,25, lat 3,10–6,26 ;
  - 68 722 km² selon le fichier (MINAT : 68 926).
  - Aucune transformation : la géométrie est identique à la source (vérifié octet à octet en JSON).
- **Mfoundi** (CM002007) : 289 km². Les 7 arrondissements, de CM002007001 à CM002007007, viennent de la même couche.
- **Point de Yaoundé** :
  - couche `cmr_admincapitals`, 3,866667 N ; 11,516667 E ;
  - arrondi à 5 décimales, soit 3,86667 / 11,51667 (écart ≤ 0,4 m) ;
  - contrôlé dans le Centre, le Mfoundi et Yaoundé 1er, par le script et par la fonction de la base `_geojson_contains`.
  - **`coordinates_verified` reste à `false`** : la vérification est humaine.
- **Défaut de la source** : la couche des capitales utilise d'anciens pcodes (CM02, CM0207) ; ils ne sont pas utilisés ici.

## Photos et licences

Aucune photo n'est téléchargée ni intégrée. Le stockage exige un fichier local et des droits
vérifiés par une personne. Cinq candidates Wikimedia Commons sont documentées dans la fiche
(auteur, date, licence, crédit, usage commercial, textes alternatifs FR/EN) :

- vue générale (Bdx, CC BY-SA 4.0) ;
- Musée national (Z. NGNOGUE, CC BY-SA 3.0) ;
- mont Fébé (ADAMBITA, CC BY-SA 4.0) ;
- rond-point du 20 Mai (Bdx, CC BY-SA 4.0).
- **Bloquée** : Monument de la Réunification. Commons signale une œuvre protégée sans liberté de panorama.

Aucune candidate n'a été trouvée pour le marché Mokolo, le boulevard du 20 Mai ni la cathédrale (le seul fichier trouvé ne la montre pas clairement).
Le partage à l'identique (CC BY-SA) s'applique aux œuvres dérivées : à valider avant tout usage commercial.

## État de la fiche

Brouillon, sur la carte (`on_map`), hors parcours principal (étape à décider), coordonnées
sourcées mais non vérifiées. La base **refuse** sa publication (`destination_coordinates_unverified`) ;
elle n'est ni jouable ni accessible à un joueur. Après vérification humaine, le point passe le
contrôle du contour réel (testé dans une transaction annulée).

## Tests

- Ciblés : 15 (SQL) + 1 (back-office), tous verts.
- Suite complète : 33 fichiers, 589 tests, tous verts.
- `npm run typecheck` sans erreur.

## Blocages

1. Vérification humaine des coordonnées, puis choix de l'étape du parcours.
2. Rubrique « faune et flore » et compléments listés ci-dessus : sources à trouver.
3. Photos : vérification des droits, import dans le stockage, monument à clarifier.
4. Aucun projet Supabase réel : l'import n'est exécuté qu'en base de test locale.
5. Aucune question de quiz liée à Yaoundé : le moteur exige des questions publiées pour jouer.
