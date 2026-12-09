0 | 12 | 0 | 700 || 9 | 0 | 700 || 11 | 0 | 700 || 12 | 0 | 700 || 7 | 0 | 700 || 8 | 0 | 700 || 9 | 0 | 700 || 10 | 0 | 700 |5 | 14 | 0 | 700 |0 | 8 | 0 | 700 |# Organisation de la banque des 10 000 questions — 8 décembre 2026

Statut : **proposition soumise à validation**.

- Aucun paramètre du jeu n'a été modifié.
- Aucune question n'a été importée, validée ou publiée.
- Aucune question n'a été supprimée et aucune migration n'a été créée.
- Le lot pilote de 100 questions n'a pas été importé.

Systèmes réutilisés tels quels (étape 4, migration 0022) :

- registre des sources `content/sources/registry.json` ;
- format de lot JSON ;
- `validateLibrary` (scripts/content/library.mjs) ;
- `admin_import_questions` (aperçu, brouillons, doublons refusés) ;
- cibles `content_targets` ;
- plan des destinations ;
- tableau de bord `/contenu`.

---

## 1. Inventaire réel

**Méthode :**

- Lecture seule de la base locale (PGlite, `.localdb/pgdata`), sauvegardée au préalable dans `.localdb-backups/2026-12-08T15-20-02-124Z.json`.
- Lecture des fichiers `content/`.
- Les traductions ne sont jamais comptées comme des questions : 1 question = 1 ligne FR+EN.

### 1.1 Questions

| Indicateur | Valeur |
|---|---|
| Lignes dans `questions` | 44 |
| dont démonstration locale (`[DÉMO]`, jamais exportée) | 18 |
| **Questions réelles distinctes** | **26** |
| Bilingues complètes FR/EN (énoncé, explication, fait) | 26 / 26 |
| Origine `ai_generated` (brouillons IA) | 26 |
| Origine `human` | 0 |
| Vérifiées / validées / publiées | 0 / 0 / 0 |
| Difficulté facile / moyenne / difficile | 8 / 11 / 7 |

Les 26 brouillons ne sont pas des questions validées. Leur origine IA est immuable : la base refuse de les valider ou de les publier.

**Fichiers sources des 26 questions :**

- `content/questions/yaounde.json` : 5 questions ;
- `batches/unesco-patrimoine-2026-12.json` : 18 questions ;
- `batches/constitution-1996-2026-12.json` : 3 questions.

### 1.2 Catégories (13 clés existantes)

| Couvertes | Non couvertes (0 question) |
|---|---|
| environment 7, history 6, politics 4, culture 3, tourism 3, geography 2, arts 1 | music, sport, cinema, personalities, religion, science |

### 1.3 Régions et destinations

**Régions :**

- 21 questions nationales et 5 questions Centre ;
- **9 régions sur 10 à zéro question régionale.**

**Destinations :**

- 173 candidates au plan, dont 79 justifiées par une source et 94 « à sourcer » ;
- 1 fiche documentée : Yaoundé, en brouillon ;
- **0 destination jouable.**

| Région | AD | CE | ES | EN | LT | NO | NW | OU | SU | SW |
|---|---|---|---|---|---|---|---|---|---|---|
| Candidates au plan | 14 | 22 | 14 | 19 | 16 | 14 | 18 | 22 | 16 | 18 |
| dont sourcées | 6 | 12 | 7 | 10 | 4 | 7 | 9 | 8 | 6 | 10 |

### 1.4 Doublons

- **Doublons exacts** (texte normalisé, toutes questions) : **0**.
- **Similarités** : celles relevées à l'étape 4 sont lexicales (même formulation « Vrai ou faux : … liste indicative »), sans redite de fait.
- Aucune question du pilote n'est proche d'une des 26 existantes : contrôle `admin_import_questions`, seuil 0,6.

### 1.5 Sources et lacunes documentaires

**Sources réellement consultées :**

- registre : HDX/INC (limites administratives) ;
- UNESCO, page « État partie » ;
- Présidence, préambule seul de la Constitution ;
- **nouveau** : les 10 pages régionales du MINAT, lues le 08/12/2026 ;
- en base : Région du Centre, ARC, INS (annuaire 2024 du Centre), Universalis, GCatholic.

**Lacunes bloquantes constatées le 08/12/2026 :**

- **Constitution, texte des articles** : seul un PDF de 23 Mo est disponible sur prc.cm. Le récupérer est un téléchargement : il faut ton accord, ou un dépôt manuel du fichier.
- **UNESCO, fiches des biens et des sites indicatifs** : les 20 pages répondent 403.
- **Sport, musique, cinéma, personnalités, religion, sciences** : aucune source consultée à ce jour.
- **Incohérences internes au MINAT** :
  - superficies et populations en double ;
  - Mayo-Kani listé au Nord et à l'Extrême-Nord ;
  - en-tête « 06 départements » pour 5 départements listés en Adamaoua.

  Elles sont notées dans le registre et écartées du pilote.
- **Écart MINAT / catalogue** : pour le Faro-et-Déo, le MINAT indique le chef-lieu **Kontcha**, le catalogue des destinations indique **Tignère**. Le catalogue n'est pas modifié. Il faut trancher sur un texte officiel (décret de création).

---

## 2. Proposition de répartition en 12 catégories (à valider)

Principes :

- Les 13 clés de la base restent inchangées : pas de migration.
- Les 12 catégories éditoriales forment une grille de planification, rattachée aux clés existantes.
- Deux sous-catégories seraient à créer depuis le back-office, sous `science` : `sciences-technologies` et `economie-societe`.
- Les cibles validées le 08/12 restent en vigueur tant que tu n'as pas tranché.

| # | Catégorie éditoriale | Proposé | Clé(s) de la base | Cible validée actuelle | Écart |
|---|---|---|---|---|---|
| 1 | Géographie du Cameroun | 1 600 | geography 1 000 + environment 600 | geography 1 100, environment 900 | −400 |
| 2 | Histoire | 1 200 | history | 1 100 | +100 |
| 3 | Culture et traditions | 1 500 | culture 900 + tourism (sites, patrimoine) 600 | culture 1 100, tourism 900 | −500 |
| 4 | Sport | 700 | sport | 700 | 0 |
| 5 | Musique | 700 | music | 700 | 0 |
| 6 | Cinéma et audiovisuel | 400 | cinema | 400 | 0 |
| 7 | Littérature et arts | 700 | arts | 600 | +100 |
| 8 | Sciences et technologies | 600 | science › sciences-technologies | science 800 (total) | +600 |
| 9 | Économie et société | 800 | science › economie-societe | (inclus ci-dessus) | (inclus ci-dessus) |
| 10 | Institutions et vie publique | 700 | politics | 600 | +100 |
| 11 | Personnalités camerounaises | 700 | personalities | 700 | 0 |
| 12 | Religion et patrimoine religieux | 400 | religion | 400 | 0 |
| | **Total** | **10 000** | | **10 000** | 0 |

Effet net sur les clés de la base :

- **Baisses** : geography −100, environment −300, tourism −300, culture −200.
- **Hausses** : history +100, arts +100, politics +100, science +600.

En l'appliquant, tu ferais passer « science » de 800 à 1 400 et réduirais le poids du tourisme et de l'environnement. Ceux-ci restent couverts via les destinations (section 3).

---

## 3. Couverture des 10 régions et des destinations

La répartition validée est conservée : **700 questions par région (7 000) et 3 000 nationales.**

Découpage proposé pour chaque bloc régional de 700 questions :

| Part | Contenu | Questions par région |
|---|---|---|
| Destinations | ~17 destinations × ~18 questions, liées à `destination_id` (fiche documentée exigée) | ~300 |
| Région générale | Géographie et organisation administrative, histoire, culture et traditions, personnalités, sport et musique locaux | ~400 |

| Région | Code | Candidates | Brouillons IA existants | Questions du pilote | Validées | Reste (cible 700) |
|---|---|---|---|---|---|---|
| Adamaoua | AD | 14 | 0 | 8 | 0 | 700 |
| Centre | CE | 22 | 5 | 14 | 0 | 700 |
| Est | ES | 14 | 0 | 10 | 0 | 700 |
| Extrême-Nord | EN | 19 | 0 | 9 | 0 | 700 |
| Littoral | LT | 16 | 0 | 8 | 0 | 700 |
| Nord | NO | 14 | 0 | 7 | 0 | 700 |
| Nord-Ouest | NW | 18 | 0 | 12 | 0 | 700 |
| Ouest | OU | 22 | 0 | 11 | 0 | 700 |
| Sud | SU | 16 | 0 | 9 | 0 | 700 |
| Sud-Ouest | SW | 18 | 0 | 12 | 0 | 700 |

Les brouillons et le pilote ne réduisent pas le reste : seules les questions validées comptent.

Ordre de production proposé, aligné sur les vagues du catalogue :

1. Vague 2 : les 10 chefs-lieux de région et les sites majeurs, soit **une destination jouable par région** avant tout le reste.
2. Vague 3 : chefs-lieux de département et sites inscrits.
3. Vague 4 : villes secondaires et sites naturels.

Les 94 candidates « à sourcer » ne reçoivent aucune question tant que leur justification n'est pas sourcée.

---

## 4. Procédure de production par lot de 100

Les étapes reprennent les outils existants. Rien de nouveau n'est créé.

1. **Cadrage du lot.**
   - Fixer une catégorie (ou deux) et une région (ou le niveau national).
   - Fixer la difficulté visée : environ 30 % facile, 45 % moyenne, 25 % difficile.
   - Choisir les destinations concernées.
   - Vérifier le reste à produire sur `/contenu`.
2. **Sources d'abord.**
   - Lire réellement chaque source, dans cet ordre de préférence : sources primaires et institutionnelles (journal officiel, ministères, INS, INC, UNESCO, fédérations), puis académiques, puis presse de référence.
   - L'inscrire au registre avec l'adresse https exacte, le titre, l'éditeur, la date de consultation, et une note sur les limites et incohérences.
   - **Aucune source non consultée, aucune référence, date ou citation inventée.**
3. **Rédaction originale.** Pour chaque question :
   - 4 options, dont une seule bonne réponse ;
   - des distracteurs plausibles, de même nature, tirés autant que possible de la même source ;
   - une explication pédagogique qui cite ce que dit la source ;
   - un fait complémentaire, issu de la même source ;
   - l'emplacement précis dans la source (`locator`), la preuve (`evidence`), un `reviewNote` sur ce qui reste à vérifier, et `validAsOf` pour tout chiffre daté.
4. **Traduction FR ↔ EN** des énoncés, options, explications et faits, avec la terminologie officielle camerounaise anglaise : Division, Subdivision, Regional headquarters.
5. **Contrôles automatiques.**
   - Le lot pilote IA est placé dans `content/questions/ia/pilotes/` (anciennement `content/questions/pilots/`, déplacé le 09/12/2026), que le backend local n'importe pas. Les lots humains suivent `content/questions/humain/brouillons/`, puis `en-relecture/`, puis `relus/`.
   - `validateLibrary` vérifie les clés, les sources du registre et les sources du lot.
   - `admin_import_questions` est lancé en **aperçu** (`dry_run`) : format, 4 options, une seule bonne réponse, traductions, doublons exacts (bloquants), similarités ≥ 0,6 (signalées).
6. **Vérification factuelle humaine.** Une personne autorisée ouvre la source pour chaque question et confirme ou corrige :
   - le fait ;
   - la bonne réponse ;
   - l'absence d'ambiguïté des distracteurs ;
   - la date de validité.
7. **Validation humaine obligatoire.**
   - Une question d'origine IA ne peut jamais être validée : la base le refuse.
   - Chaque question retenue est donc **réécrite par la personne** et saisie ou importée avec l'origine `human`, depuis `/contenu` ou par un lot `human`.
   - Ensuite seulement, elle est validée puis publiée dans le back-office, selon le circuit existant.
8. **Clôture du lot.** Noter dans le lot les questions écartées et pourquoi, mettre à jour le registre et suivre l'avancement sur `/contenu`.

**Rythme recommandé :** un lot n'est lancé que si le précédent a été entièrement relu. Aucune production massive n'est faite avant validation de ce document.

---

## 5. Lot pilote de 100 questions (non importé)

**Fichier :** `content/questions/ia/pilotes/pilote-minat-regions-2026-12.json` (anciennement `content/questions/pilots/`, déplacé le 09/12/2026).

- Il est placé hors de `content/questions/batches/`, que le backend local importe automatiquement au démarrage : il n'est donc ni importé ni publié.
- Origine `ai_generated` : jamais publiable en l'état.
- Source unique : les 10 pages régionales du MINAT lues le 08/12/2026, ajoutées au registre sous `minat-ad` … `minat-sw`.

**Composition :**

| Bloc | Questions | Catégorie | Contenu |
|---|---|---|---|
| A | 10 | geography | Chef-lieu de chaque région |
| B | 48 | geography | Chef-lieu de département |
| C | 18 | geography | Région d'un département : 8 de l'Ouest et 10 des autres régions |
| D | 10 | politics | Nombre d'arrondissements par région (`validAsOf` 2026-12-08) |
| E | 14 | geography 8, history 4, politics 2 | Faits particuliers relevés sur les pages |

Les faits particuliers du bloc E portent sur :

- la plus petite région ;
- le rang du Centre par son étendue ;
- les pays limitrophes de l'Adamaoua et du Sud ;
- Lom-Pangar ;
- l'Assemblée régionale du Nord-Ouest ;
- la province du Sud créée en 1983 ;
- le mont Cameroun ;
- Bertoua en communauté urbaine ;
- la chronologie du Nord-Ouest et du Sud-Ouest ;
- les densités de population.

**Répartitions :**

- par région : AD 8, CE 14, ES 10, EN 9, LT 8, NO 7, NW 12, OU 11, SU 9, SW 12 ;
- par difficulté : 14 faciles, 52 moyennes, 34 difficiles ;
- position de la bonne réponse : 29 / 18 / 32 / 21, sur les positions 1 à 4.

**Résultats des contrôles existants :**

- `validateLibrary` (registre, catalogue, lots existants et pilote) : **0 problème**.
- `admin_import_questions` en aperçu, sur une base de test jetable où les 26 questions existantes avaient d'abord été importées :
  - **100 questions sur 100 sans erreur bloquante** ;
  - 0 doublon exact ;
  - 82 avertissements « similaire », tous **internes au pilote** : mêmes modèles de phrase, entités différentes ;
  - aucune similarité avec les 26 questions existantes.
- Base locale : aucune ligne `pilote-*` importée.

**Écarts volontaires :**

- Faro-et-Déo : désaccord entre le MINAT et le catalogue.
- Mfoundi / Yaoundé : déjà couvert.
- Mayo-Kani au Nord : listé dans deux régions.
- Le barrage de Lagdo : formulation insuffisamment sourcée.
- Toutes les superficies et populations contradictoires.

**Limites à connaître :**

- Le pilote est **déséquilibré** (84 % géographie) : une seule famille de sources officielles a pu être lue.
- Il démontre la chaîne de production (sources, format, contrôles), pas la répartition cible.
- Plusieurs `reviewNote` demandent une confirmation par un texte réglementaire non consulté : décret de 1983, statut spécial, décret Bertoua.
- Les distracteurs non tirés de la source sont signalés.
- Les énoncés « département X » sont sans article (« de la Lekié », « du Wouri ») : l'article est à rédiger à la relecture.

---

## 6. Estimation réaliste du travail restant

**Reste à produire :** 10 000 − 0 publiée = **10 000 questions validées**.

- Les 26 brouillons et les 100 questions du pilote ne sont que des propositions à réécrire.
- Cela représente environ **99 lots de 100**.

| Poste, par lot de 100 | Estimation |
|---|---|
| Recherche et lecture des sources (hors géographie administrative, souvent le goulot) | 4 à 10 h |
| Rédaction assistée, traduction, contrôles automatiques | 2 à 3 h |
| Vérification factuelle humaine (3 à 5 min par question) | 5 à 8 h |
| Réécriture humaine, validation, publication | 3 à 5 h |
| **Total humain par lot** | **≈ 14 à 26 h** |

**Total :** environ **1 400 à 2 600 heures humaines**.

| Équipe | Rythme | Durée |
|---|---|---|
| 1 éditeur | 15 h / semaine | 2 à 3 ans |
| 3 éditeurs | 15 h / semaine chacun | 8 à 14 mois |
| 5 éditeurs, avec un circuit de relecture rodé | — | 5 à 9 mois |

**Goulots identifiés :**

1. **Validation humaine** : c'est l'étape incompressible. Les questions IA ne peuvent jamais être publiées.
2. **Sources à obtenir** pour 6 catégories aujourd'hui à zéro (sport, musique, cinéma, personnalités, religion, sciences), plus le texte complet de la Constitution.
3. **Destinations** : 169 fiches à documenter avant de pouvoir écrire leurs ~18 questions chacune.

---

## 7. Décisions attendues (aucune n'a été prise)

1. **Répartition** : valider, ajuster ou refuser la répartition en 12 catégories (section 2). Si elle est validée, l'appliquer dans `content_targets` et créer les deux sous-catégories depuis le back-office.
2. **Lot pilote** : le relire, puis décider s'il est réécrit en origine `human` par un éditeur.
3. **Faro-et-Déo** : trancher le chef-lieu (Kontcha ou Tignère) sur un texte officiel.
4. **Constitution** : autoriser ou non le téléchargement du PDF de la Constitution (prc.cm, environ 23 Mo), ou le fournir.
5. **Lots suivants** : choisir les thèmes et les sources des prochains lots avant toute production massive.
