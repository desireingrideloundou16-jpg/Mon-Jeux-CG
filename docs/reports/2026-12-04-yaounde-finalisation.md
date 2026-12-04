# Yaoundé, destination pilote : finalisation (2e passe)

Date : 2026-12-04. Suite de [2026-12-04-yaounde-pilote.md](2026-12-04-yaounde-pilote.md).
**Statut : brouillon, NON jouable.**

Garanties :
- aucune migration modifiée (dernière : `20261204001000_destination_sections.sql`) ;
- aucune règle assouplie ;
- rien de publié, poussé ou déployé ;
- aucun accès à Supabase distant.

## 1. Informations complétées

Les **12 rubriques** sont maintenant remplies en français et en anglais. Chaque rubrique est
sourcée, et chaque texte indique l'échelle de l'information : ville, Mfoundi ou région.

- **Faune et flore** (nouveau) :
  - le Mfoundi est en zone de forêt semi-décidue ;
  - c'est le seul département de la région sans braconnage signalé (milieu urbain) ;
  - la faune régionale se trouve surtout dans d'autres départements ;
  - le jardin zoo-botanique de Mvog-Betsi est une aire protégée de 4,07 ha (MINFOF).
- **Population** :
  - Mfoundi au RGPH 2005 : 1 881 876 habitants, dont 1 817 524 urbains (BUCREP, par l'INS) ;
  - agglomération en 2022 : environ 4 millions (Africapolis, par Universalis), en précisant qu'elle déborde du département.
- **Organisation administrative**, au 31/12/2024 :
  - 7 arrondissements, de Yaoundé 1er à Yaoundé 7e ;
  - 1 communauté urbaine et 7 communes d'arrondissement ;
  - Mfoundi : 297 km², 0,4 % de la région.
- **Relief** : plateau sud-camerounais d'environ 650 m en moyenne ; montagnes de 1 000 à 1 300 m aux environs de Yaoundé (INS).
- **Climat** : valeurs régionales 2023 de l'ONACC (23,7 °C ; 1 432,5 mm), présentées comme régionales et sur une seule année.
- **Environnement** : réseau hydrographique, et atteintes relevées par l'INS (couvert végétal, pollution des cours d'eau, réserves forestières).
- **Langues** : groupes beti (Ewondo, Bene) et fang (Etudi) pour le Mfoundi, en précisant que ce ne sont pas toutes les langues parlées en ville.
- **Histoire** : création de la région du Centre (22 août 1983) et passage des provinces au statut de régions (décret du 12 novembre 2008).
- **Patrimoine et lieux** : la cathédrale Notre-Dame des Victoires, cathédrale de l'archidiocèse métropolitain, a reçu la visite de Jean-Paul II le 10 août 1985 ; ajout du jardin de Mvog-Betsi.

## 2. Informations encore manquantes

La liste complète figure dans `toVerify` de la fiche.
- Population actuelle : le dernier chiffre officiel est la projection BUCREP 2015 (2 765 568 pour le Mfoundi).
- Normales climatiques 1991-2020 de la station de Yaoundé.
- Décrets de la ville (1974, 1987, 1993, 2007), à vérifier au Journal officiel.
- Dates et auteurs du Monument de la Réunification et de la cathédrale.
- Histoire du bâtiment du Musée national.
- Altitude du mont Fébé.
- Langues officielles et langues parlées en ville.
- Sites non documentés : Bois Sainte-Anastasie, marché Mokolo, boulevard du 20 Mai.
- Sources inaccessibles :
  - géoportail de l'INC : erreur 502 le 04/12/2026 ;
  - fiches Kew « TIPAs » : accès automatique refusé (403).

## 3. Sources

| Clé | Source | Statut |
|---|---|---|
| ins | INS, *Annuaire statistique 2024 de la région du Centre* (publié le 1er avril 2025) : PDF de 14,8 Mo, SHA-256 `b64ba0cb…ca18b2` | **nouvelle**, institutionnelle |
| gcatholic | GCatholic.org, fiche de la cathédrale | **nouvelle**, répertoire non officiel, usage limité |
| minat, arc, crc, hdx, universalis | voir le premier rapport | inchangées |

Pour l'INS, les chapitres 1 à 4 et le chapitre 16 ont été utilisés. Ses données viennent elles-mêmes du MINAT, du BUCREP, de l'ONACC et du MINFOF.

Sources consultées mais **non retenues** dans la fiche (trop secondaires ou contradictoires) :
- Osidimbea ;
- Encyclopaedia Africana ;
- Wikipédia ;
- sites de climat commerciaux ;
- OpenStreetMap, utilisé seulement pour contrôler le point.

## 4. Contradictions documentées

| Sujet | Valeurs | Traitement |
|---|---|---|
| Superficie du Mfoundi | 297 km² (INS, MINAT) ; 289 km² (contour INC, calcul) | les deux sont citées |
| Superficie du Centre | 68 953 km² (INS, CRC) ; 68 926 km² (MINAT, ARC) ; 68 722 km² (contour) | l'INS est retenu dans le texte |
| Population du Centre | plus de 5 M en 2020 (MINAT) ; 4 159 492 (CRC, en réalité la projection 2015) ; 5 225 915 en 2023 (INS) | non affichée dans la fiche de la ville |
| Climat régional | « équatorial » (ARC) ; « guinéen » (CRC) ; saisons découpées différemment | remplacé par les mesures ONACC 2023, présentées comme régionales |
| Monument de la Réunification | construit en 1972, 1973 ou entre 1973 et 1976 ; auteurs attribués différemment | non utilisé |
| Cathédrale | 1952 (début ou ouverture), 1955 (consécration) | non utilisé |
| Décrets de 1987 et 1993 | numéros et dates discordants (87/1365 ou 87/1366 ; 93/312 ou 93/321) | non utilisé |

## 5. Coordonnées

- **Point** : 3,86667 N ; 11,51667 E, issu de la couche des capitales OCHA/INC (HDX).
- **Précision** : le point d'origine est arrondi à la minute d'arc. **C'est un point de ville d'environ 1 km de précision, pas un lieu précis.**
- **Contrôle** : il est bien dans le Centre, le Mfoundi et Yaoundé 1er.
- **Comparaison OpenStreetMap** (ODbL, 04/12/2026) :
  - centre de la Communauté urbaine : à environ 0,6 km ;
  - Poste centrale (Yaoundé III) : à environ 0,8 km au sud.
- **Recommandation** :
  - le valider comme point de ville ;
  - ou le remplacer par un point de centre-ville mieux défini, en citant sa source et sa licence.
- `coordinates_verified` reste **false** : la vérification est humaine. Aucune validation n'est simulée dans les données ; les tests la simulent seulement dans des transactions annulées.

## 6. Photos et licences

**Point juridique** : selon Commons, la loi camerounaise n° 2000/011 (art. 32) ne permet pas la
liberté de panorama pour un **usage commercial**. Les photos dont le sujet principal est un
bâtiment ou une œuvre sont donc classées « restricted » ou « blocked ». Ce point est à faire
confirmer par un juriste.

| Statut | Photos |
|---|---|
| candidate (sujet naturel ou animalier) | mont Fébé, végétation (ADAMBITA, CC BY-SA 4.0) ; vue depuis le mont Fébé en 1972 (J.-L. Heckly, CC BY-SA 4.0) ; lionnes de Mvog-Betsi (Fotsingboris, CC BY-SA 4.0) ; aigle du zoo (Fawaz.tairou, CC BY-SA 4.0) |
| restricted (avis juridique nécessaire) | vue générale depuis le Marché central ; rond-point du 20 Mai (Bdx, CC BY-SA 4.0) ; Musée national (Z. NGNOGUE, CC BY-SA 3.0) |
| blocked | Monument de la Réunification |
| aucune photo trouvée | cathédrale, marché Mokolo, boulevard du 20 Mai, Bois Sainte-Anastasie |

- **Métadonnées** : fichiers originaux, dimensions, auteurs et licences ont été vérifiés par l'API de Commons.
- **Prêt pour chaque photo** : crédits, liens de licence et textes alternatifs FR/EN.
- **Défauts relevés** :
  - description Commons incohérente pour la photo du mont Fébé ;
  - « Mvog-Béti » au lieu de « Mvog-Betsi » pour les lionnes.
- **Aucune image n'est téléchargée ni intégrée.**

## 7. Les cinq questions préparées

Fichier : `content/questions/yaounde.json`. Les questions sont importées en **brouillon**, avec l'origine
**`ai_generated`**. La base refuse toute validation d'une question d'IA (`question_ai_not_allowed`, testé).
Une personne doit les vérifier, puis les saisir comme questions humaines dans le back-office.

| # | Question (FR) | Réponse | Difficulté, catégorie | Source |
|---|---|---|---|---|
| 1 | Dans quel département se trouve Yaoundé ? | le Mfoundi | facile, géographie | INS, tableau 1-1 |
| 2 | Combien d'arrondissements compte le Mfoundi ? | 7 | facile, institutions | INS, tableaux 2-2 et 2-3 |
| 3 | En 1921, quelle ville était capitale avant Yaoundé ? | Douala | moyenne, histoire | Universalis (une seule source, à recouper) |
| 4 | Quel type de forêt couvre naturellement le Mfoundi ? | forêt semi-décidue | moyenne, environnement | INS, § 1.5 |
| 5 | Nom du jardin zoo-botanique du Mfoundi ? | Mvog-Betsi | facile, environnement | INS, tableau 16-4 |

Chaque question comporte :
- 4 propositions et une seule bonne réponse ;
- une explication et une information complémentaire, en FR et en EN ;
- le passage précis de la source (`evidence`) et, si nécessaire, un point à vérifier (`reviewNote`).

Aucune question n'a d'image.

## 8. Proposition de parcours (non appliquée)

- **Étape 1 : Yaoundé, seule destination de l'étape.**
  - C'est la capitale et le chef-lieu de la région.
  - C'est la seule destination documentée.
  - Ses thèmes sont simples et structurants : institutions, géographie administrative, histoire de la capitale.
- **Étape 2 : choix entre destinations de la région du Centre** citées par l'ARC et l'INS.
  - parc national de la Méfou ou parc animalier de Mfou (Mefou-et-Afamba, en création selon l'INS) ;
  - chutes de Nachtigal (Sanaga) ;
  - Nyong et pont d'Ebebda (Lekié).
  - Cohérence : on reste dans la région, on passe de la ville à la nature, on approfondit l'hydrographie déjà vue.
- **Étape 3 : régions voisines.**
  - Douala (Littoral) prolonge directement la question 3 (les deux capitales).
  - Puis le Sud et l'Ouest.
- **Conditions avant de fixer l'étape 1** :
  - Yaoundé publiée, ce qui suppose des coordonnées vérifiées ;
  - au moins 5 questions humaines publiées (`questions_per_destination` = 5) ;
  - davantage de questions pour renouveler les tentatives suivantes.
- Le parcours n'est **pas** modifié : `main_path_stage` reste null.

## 9. Validations humaines encore nécessaires

1. Relire les 12 rubriques et chaque chiffre (fichier `content/destinations/yaounde.json`).
2. Vérifier le point, puis cocher « coordonnées vérifiées » dans le back-office.
3. Contrôler les photos, obtenir l'avis juridique sur la liberté de panorama, puis téléverser les photos retenues et cocher « droits vérifiés ».
4. Vérifier les 5 questions, les saisir comme questions humaines, puis les faire relire et valider par un modérateur.
5. Décider de l'étape du parcours.
6. Seulement ensuite, publier la destination.

## 10. Tests

| Vérification | Résultat |
|---|---|
| Tests ciblés Yaoundé (base + back-office) | 23/23 |
| Tests du back-office (`apps/admin`) | 7 fichiers, 70 tests, tous verts |
| `npm run typecheck` (jeu, back-office, partagé) | aucune erreur |
| `npm run build` (jeu + back-office + contrôle des builds) | réussi ; « aucun code du mode simulé » ; avertissement existant de taille de lot (> 500 ko) |
| Suite complète | 33 fichiers, **596 tests**, tous verts |
| Export SQL (`node scripts/content-sql.mjs … yaounde.json content/questions/yaounde.json`) | 209 Ko, idempotent (testé) |

## 11. Fichiers

| Fichier | Changement |
|---|---|
| `content/destinations/yaounde.json` | 12 rubriques, sources `ins` et `gcatholic`, `coordinatesReview`, photos reclassées, `photoPolicy`, `photoGaps`, `toVerify` |
| `content/questions/yaounde.json` | **nouveau** : 5 questions en brouillon |
| `scripts/content-sql.mjs` | validation des photos ; `validateQuestions`, `buildQuestionsSql` ; second argument facultatif en ligne de commande |
| `supabase/tests/yaounde_content.test.ts` | échelles des données, photos, revue des coordonnées, questions (import, refus de validation, rien de publié) |
| `apps/admin/src/destinations/yaounde.test.tsx` | 12 rubriques affichées, aucune signalée vide |
| `docs/reports/2026-12-04-yaounde-finalisation.md` | **nouveau** : ce rapport |
| `README.md`, `DEVELOPMENT_ROADMAP.md` | état de S7 |

Le PDF de l'INS et les données HDX restent hors du dépôt, dans des dossiers temporaires.
