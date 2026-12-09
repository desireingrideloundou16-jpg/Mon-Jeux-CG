# Stratégie de production des 10 000 questions — consolidation du 8 décembre 2026

Statut : **soumis à validation**.

**Ce qui n'a pas été fait :**

- aucun import, aucune publication, aucune suppression ;
- aucune modification de `content_targets`, des paramètres de jeu ou des migrations ;
- aucun accès au Supabase distant ;
- aucun commit.

**Ce qui a été fait :**

- les audits précédents ne sont pas refaits ;
- le registre des sources reçoit une entrée de plus, le décret n° 2008/376, réellement lu ;
- une fiche de faits vérifiés est créée pour les auteurs humains ;
- ce rapport remplace la section 2 (répartition en 12 catégories) du rapport `2026-12-08-banque-10000-questions.md`.

**Objectifs conservés sans changement :**

- 10 000 questions distinctes ;
- 10 régions × 700 questions et 3 000 questions nationales ;
- 170 destinations ;
- français et anglais pour chaque question ;
- explication et fait complémentaire obligatoires ;
- sources vérifiables ;
- validation humaine obligatoire.

---

## 1. Les 13 catégories et leurs objectifs exacts

**Sources des objectifs :**

- `content_targets`, validé le 08/12/2026 (`docs/lancement/decisions-blocages.md`, paramètre 18) ;
- `docs/infrastructure/parametres-preproduction.sql` ;
- `scripts/local-backend/local-settings.json`.

**Sources des libellés :** migration `quiz_engine` (catalogue `quiz_categories`).

| Clé | Nom officiel (documents éditoriaux) | Libellé FR de la base (affiché dans le jeu) | Libellé EN de la base | Objectif |
|---|---|---|---|---|
| geography | Géographie | Géographie | Geography | 1 100 |
| history | Histoire | Histoire | History | 1 100 |
| culture | Culture | Culture et traditions | Culture and traditions | 1 100 |
| tourism | Tourisme | Tourisme et patrimoine | Tourism and heritage | 900 |
| environment | Environnement | Environnement et biodiversité | Environment and biodiversity | 900 |
| science | Sciences | Sciences et faits de société | Science and society | 800 |
| music | Musique | Musique | Music | 700 |
| sport | Sport | Sport | Sport | 700 |
| personalities | Personnalités | Personnalités | Notable figures | 700 |
| politics | Politique | Politique et institutions | Politics and institutions | 600 |
| arts | Arts | Arts | Arts | 600 |
| religion | Religion | Religion et faits religieux | Religion and religious history | 400 |
| cinema | Cinéma | Cinéma | Cinema | 400 |
| **Total** | | | | **10 000** |

**Mise à jour du 09/12/2026 :** les documents éditoriaux et le tableau de couverture emploient désormais les noms officiels. Les libellés de la base ne sont pas modifiés ; les clés techniques et les objectifs restent identiques.

- **Régions :** AD, CE, ES, EN, LT, NO, NW, OU, SU, SW à 700 chacune, plus `national` à 3 000, soit 10 000.
- **Destinations :** 170.
- **État de la base :** ces valeurs ne sont appliquées que par le backend local. La base garde la valeur « en attente » posée par les migrations.
- **Lien avec les titres honorifiques** (`honorary_title_rules`) :
  - six titres reposent sur une catégorie, dont **sport**, **musique** et **cinéma**, qui n'ont aujourd'hui aucune question ;
  - le titre « Légende du Cameroun » restera inaccessible tant que ces catégories seront vides.

## 2. Écarts avec la proposition en 12 catégories du rapport précédent

**Origine des écarts :** la proposition précédente était construite à partir de ta liste de 12 thèmes, et non des 13 catégories existantes.

| Clé existante | Objectif validé | Proposition à 12 catégories | Écart |
|---|---|---|---|
| geography | 1 100 | 1 000 | −100 |
| environment | 900 | 600 | −300 |
| tourism | 900 | 600 | −300 |
| culture | 1 100 | 900 | −200 |
| history | 1 100 | 1 200 | +100 |
| arts | 600 | 700 | +100 |
| politics | 600 | 700 | +100 |
| science | 800 | 1 400 (600 sciences et technologies + 800 économie et société) | +600 |
| music, sport, personalities | 700 chacune | 700 chacune | 0 |
| religion, cinema | 400 chacune | 400 chacune | 0 |
| **Total** | **10 000** | **10 000** | **0** (1 400 déplacées) |

**Différences de structure :**

1. **Catégories retirées ou fusionnées :**
   - « Tourisme et patrimoine » et « Environnement et biodiversité » n'existaient pas comme catégories dans la proposition à 12 ;
   - elles étaient absorbées par Géographie et par Culture.
2. **Libellés différents :**
   - « Politique et institutions » devenait « Institutions et vie publique » ;
   - « Arts » devenait « Littérature et arts » ;
   - « Religion et faits religieux » devenait « Religion et patrimoine religieux ».
3. **Catégorie scindée :** « Sciences et faits de société » était coupée en deux, « Sciences et technologies » et « Économie et société ».

**Décision appliquée dans ce rapport :** la répartition à 13 catégories reste la référence. La proposition à 12 est retirée.

### Proposition d'amélioration (séparée, facultative)

Elle ne change aucun chiffre et ne demande aucune migration.

- **Sous-catégories éditoriales**, créées depuis le back-office (le catalogue gère `parent_key`) pour le suivi seulement, si tu le souhaites :
  - sous `science` : `sciences-technologies` et `economie-societe` ;
  - sous `arts` : `litterature` et `arts-visuels` ;
  - sous `religion` : `patrimoine-religieux`.
- **Pas de quota par sous-catégorie** : les objectifs restent ceux des 13 catégories.

## 3. Registre prioritaire des sources

**Méthode de vérification :** chaque adresse a été ouverte le 08/12/2026.

**Statuts :**

- ✅ accessible, avec un contenu utile ;
- ⚠️ accessible, mais avec peu de contenu ;
- ❌ inaccessible depuis l'outil (l'erreur est indiquée).

**Règles d'usage :**

- Une source n'entre dans `content/sources/registry.json` que lorsqu'un auteur l'a lue pour un lot précis, avec l'emplacement exact de chaque fait.
- Les sources marquées « à identifier » ne sont **pas** des références : ce sont des pistes à chercher.

### 3.1 Sources transversales

| Source | Adresse | État | Usage |
|---|---|---|---|
| INS — Institut national de la statistique | https://www.ins-cameroun.cm/ | ✅ (portail ; chiffres de l'accueil vides) | Annuaires statistiques, comptes nationaux, microdonnées. Déjà utilisé : annuaire 2024 du Centre |
| MINAT — Carte des régions | https://minat.gov.cm/presentation/carte-des-regions/centre/ (et les 9 autres pages) | ✅ | Déjà au registre (`minat-*`). Incohérences internes notées |
| Décret n° 2008/376 (organisation administrative) | Copie PSSFP (adresse au registre, `decret-2008-376`) | ✅ (reproduction) | Régions, chefs-lieux de région, liste des départements. À confronter au Journal officiel |
| HDX / INC — limites administratives | https://data.humdata.org/dataset/cod-ab-cmr | ✅ (au registre) | Géométries, codes. Le site de l'INC (https://www.inc.cm/) ne renvoie qu'une page vide ⚠️ |
| Persée (revues scientifiques) | https://www.persee.fr/search?q=Cameroun | ✅ (13 289 résultats) | Histoire, géographie, sociétés : articles académiques |
| Gallica (BnF) et Cairn | — | ❌ 403 | Lecture manuelle par un auteur |

### 3.2 Par catégorie

| Catégorie | Sources prioritaires (état au 08/12/2026) | Lacunes |
|---|---|---|
| **geography** | Décret 2008/376 ✅ ; MINAT ✅ ; HDX/INC ✅ ; INS ✅ | Textes de création des départements (chefs-lieux) |
| **history** | Archives nationales du Cameroun, https://www.archivesnationales.cm/ ✅ (missions ; loi n° 2024/001 sur les archives en PDF) ; Persée ✅ ; Constitution (prc.cm, voir 3.3) | Page « Histoire » de prc.cm : redirigée vers l'accueil ❌ |
| **culture** | UNESCO patrimoine immatériel, https://ich.unesco.org/fr/etat/cameroun-CM ❌ (connexion interrompue) ; Persée ✅ | MINAC, https://minac.cm/ ❌ 403 : source ministérielle majeure inaccessible |
| **tourism** | MINTOUL, https://www.mintoul.gov.cm/ ✅ (sites, 10 régions, annuaires statistiques, textes) ; UNESCO patrimoine mondial, https://whc.unesco.org/fr/etatsparties/cm ✅ | Fiches UNESCO des biens : 403 ❌ |
| **environment** | Protected Planet (PNUE-WCMC, UICN), https://www.protectedplanet.net/country/CMR ✅ (54 aires protégées) ; MINEE, https://www.minee.cm/ ✅ (eau, énergie, Lom-Pangar, Nachtigal, Memve'ele) | MINFOF ❌ (certificat expiré) ; MINEPDED ❌ (adresse introuvable) |
| **science** | INS ✅ ; BEAC, https://www.beac.int/ ✅ (monnaie, statistiques) ; MINESUP, https://www.minesup.gov.cm/ ✅ (universités) ; Université de Yaoundé I, https://www.uy1.uninet.cm/ ✅ ; MINPOSTEL, https://www.minpostel.gov.cm/ ✅ (textes du numérique) | MINRESI ❌ (adresse introuvable) ; Banque mondiale ❌ 403 ; BUCREP ❌ (certificat) |
| **music** | **À identifier** : société de gestion des droits, presse culturelle de référence, travaux universitaires (Persée) | Aucune source institutionnelle lue. MINAC ❌. Catégorie la plus exposée |
| **sport** | MINSEP, https://www.minsep.cm/ ✅ (fédérations, compétitions) ; FECAFOOT, https://www.fecafoot-officiel.com/ ✅ (sélections, championnats, Coupe, statuts) ; CAF ✅ (peu de contenu Cameroun) | FIFA ⚠️ (page vide) ; olympics.com ❌ ; CNOSC ❌ (page de vérification) |
| **personalities** | Biographies officielles (sites institutionnels : Présidence, Sénat https://www.senat.cm/ ✅) ; Persée ✅ | Personnalités culturelles et sportives : sources à identifier par l'auteur |
| **politics** | Sénat ✅ (rôle, composition, textes) ; Constitution (3.3) ; décret 2008/376 ✅ ; ELECAM ⚠️ (liens seulement) | Assemblée nationale ⚠️ (menus seuls) ; Services du Premier ministre ⚠️ (accueil seul) |
| **arts** | Persée ✅ ; MINTOUL (musées) ✅ | MINAC ❌ ; musées nationaux : à identifier |
| **religion** | UNESCO (sites religieux de la liste indicative, par exemple le lamidat de Rey-Bouba) ✅ ; Persée ✅ | Sites des institutions religieuses : à identifier, en exigeant la neutralité |
| **cinema** | **À identifier** | Écrans Noirs ❌ (page de vérification) ; FESPACO ❌ (redirection vers un domaine étranger au festival, non suivie) ; MINAC ❌ |

### 3.3 Faro-et-Déo : recherche du texte officiel

**Résultat : non confirmé.** Le catalogue est inchangé.

**Ce que dit le décret n° 2008/376 du 12 novembre 2008** (copie lue) :

- article 5 : la région de l'Adamaoua comprend le « département du faro et Déo » ;
- **le décret ne donne aucun chef-lieu de département** ;
- article 16 : « Les départements et les arrondissements existants à la date de publication du présent décret restent maintenus. Leurs limites territoriales et leurs chefs-lieux demeurent inchangés, sauf dispositions contraires expresses ».

**Conséquence :** le chef-lieu relève du texte de création du département, une réorganisation de 1983 selon des sources secondaires. Ce texte n'a pas été trouvé en ligne.

**Ce qui reste à faire :**

- Une page de recherche renvoie vers des sources secondaires qui citent Tignère : un mémoire universitaire, une page de commune et Wikipédia. Ce ne sont pas des preuves suffisantes.
- Il faut obtenir le décret de 1983 (Journal officiel, Archives nationales) ou un acte récent de nomination du préfet du Faro-et-Déo qui mentionne le siège de la préfecture.

**Bénéfice de la lecture du décret :** il confirme que **Mayo-Kani appartient à l'Extrême-Nord** (article 8), et non au Nord. L'erreur se trouve sur la page MINAT du Nord. Il signale aussi un écart à vérifier : Menchum est absent de la liste du Nord-Ouest dans la copie lue.

### 3.4 Constitution : lien officiel, taille, récupération (non téléchargée)

- **Page officielle :** https://www.prc.cm/fr/le-cameroun/constitution (préambule seul).
- **Document de la loi n° 96/06 du 18 janvier 1996 :** https://www.prc.cm/fr/multimedia/documents/6283-loi-n-96-06-du-18-01-1996-revision-constitution-1972-fr
  - Taille : la page de téléchargement du site indique un média original de **23,46 Mo** (PDF) ; la page du document affiche seulement « 111498 », sans unité.
  - Récupération : le lien direct est généré par le site avec un **jeton d'expiration** (`task=get.file…&expire=…`). Il faut passer par la page du document, menu de téléchargement, dans un navigateur.
  - Le fichier dépasse la limite de lecture de l'outil (10 Mo) : il faut un téléchargement local, avec ton autorisation, ou un dépôt manuel du fichier dans le projet.
- **Loi n° 2008/001 du 14 avril 2008 (modification) :** https://www.prc.cm/fr/multimedia/documents/6284-loi-n-2008-001-du-14-04-2008-modifian-constitution-1972-fr. La page affiche « 121820 », sans unité, et utilise le même mécanisme.
- **Versions anglaises :** à retrouver sur https://www.prc.cm/en/cameroon/constitution.

## 4. Plan de production des 10 000 questions

### 4.1 Principe des cycles

**Le cycle :** la production avance par **cycles de 10 lots de 100, soit 1 000 questions**. Chaque cycle respecte exactement les proportions validées.

| Par cycle de 1 000 | geography | history | culture | tourism | environment | science | music | sport | personalities | politics | arts | religion | cinema |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Questions | 110 | 110 | 110 | 90 | 90 | 80 | 70 | 70 | 70 | 60 | 60 | 40 | 40 |

**Composition d'un cycle :**

- **Dix cycles** atteignent exactement les objectifs par catégorie.
- **Chaque lot de 100** porte sur une ou deux catégories, avec des questions nationales et régionales.
- **Répartition régionale sur un cycle :** 300 questions nationales et 70 par région.
- **Régions dans un lot :** au moins 3 régions différentes.
- **Difficulté dans un lot :** environ 30 % faciles, 45 % moyennes et 25 % difficiles.

### 4.2 Priorités sans sacrifier la diversité

| Ordre | Catégories | Pourquoi |
|---|---|---|
| Immédiat (cycle 1) | geography, politics, tourism, environment, history | Sources officielles lues et accessibles : décret 2008/376, MINAT, MINTOUL, UNESCO, Protected Planet, MINEE, Archives nationales, Persée |
| Immédiat, en parallèle | sport | Sources accessibles (MINSEP, FECAFOOT) ; titre honorifique dépendant |
| Dès le cycle 1, en recherche documentaire | music, cinema, culture, arts | Sources institutionnelles inaccessibles (MINAC, festivals). Un documentaliste les identifie pendant le cycle 1 ; la production démarre au cycle 2 |
| Cycle 2 | personalities, religion, science | Exigent des recoupements (biographies, neutralité religieuse, données datées) |

**Règle de diversité :**

- **Rattrapage :** une catégorie en retard sur un cycle est rattrapée au cycle suivant.
- **Plafond :** aucune catégorie ne dépasse **+20 %** de sa part sur deux cycles consécutifs. On évite ainsi une banque à dominante géographique, défaut constaté sur le lot pilote.

**Destinations :**

- Chaque cycle documente au moins **17 destinations**, dans l'ordre des vagues du catalogue.
- Ces destinations reçoivent des questions qui leur sont liées.
- Aucune question n'est liée à une destination sans fiche documentée.

### 4.3 Contrôles de chaque lot (outils existants)

| Contrôle | Outil ou règle | Qui |
|---|---|---|
| Sources | Registre (adresse https, titre, date de lecture) ; chaque question cite `{key, locator}` et `evidence` ; aucun fait sans source lue | Auteur |
| Doublons | Aperçu `admin_import_questions` : doublons exacts bloqués, similarité ≥ 0,6 signalée. Revue de chaque signalement contre la banque **et** contre les lots du même cycle. Clés de lot et d'item uniques | Auteur puis vérificateur |
| Format | 4 options, une seule bonne réponse, distracteurs de même nature ; `validateLibrary` | Automatique |
| Traductions | FR et EN complets ; terminologie officielle (Region, Division, Subdivision) ; relecture par une personne bilingue **différente de l'auteur** | Relecteur bilingue |
| Explication et fait | Obligatoires dans les deux langues (le serveur les exige). L'explication cite la source ; le fait complémentaire est sourcé lui aussi | Auteur |
| Vérification factuelle | Ouverture de la source pour chaque question ; date de validité (`validAsOf`) pour tout chiffre | Vérificateur ≠ auteur |
| Validation indépendante | Circuit du back-office : vérification, avis du modérateur, validation par l'administrateur, publication. Le validateur n'est jamais l'auteur | Modérateur, puis administrateur |
| Origine | `human` uniquement pour un texte écrit par une personne ; tout texte IA reste `ai_generated` et n'est jamais publié | Auteur, contrôlé par le modérateur |

### 4.4 Calendrier proposé

Hypothèses (à confirmer par toi) :

- **Équipe minimale :** 3 auteurs, 2 vérificateurs ou relecteurs bilingues, 1 modérateur, environ 15 h par semaine chacun.
- **Charge par lot :** 14 à 26 h de travail humain (estimation du rapport précédent).

| Phase | Durée | Contenu | Sortie |
|---|---|---|---|
| 0. Préparation | Semaines 1 à 2 | Décisions (section 6), comptes, guide de rédaction, constitution des listes de sources, récupération de la Constitution, recherche du texte Faro-et-Déo | Équipe et sources prêtes |
| 1. Lots d'essai | Semaines 3 à 6 | 2 à 3 lots humains, dont un à partir de la fiche de faits vérifiés ; mesure du temps réel par lot ; ajustement du guide | Premières questions publiées ; rythme mesuré |
| 2. Montée en charge | Semaines 7 à 14 | Cycle 1 (1 000 questions) ; recherche documentaire musique, cinéma, culture et arts | Chaque catégorie jouable (au moins 5 publiées) ; titres accessibles |
| 3. Production régulière | À partir de la semaine 15 | Cycles 2 à 10, à 2 ou 3 lots par semaine | 10 000 questions |

**Durée totale estimée :** environ **9 à 12 mois** avec cette équipe, à recalculer après la phase 1 sur la base du temps réellement mesuré.

**Facteurs qui allongent le délai :**

- un seul auteur : 2 à 3 ans ;
- l'accès aux sources pour la musique et le cinéma.

## 5. Traitement du lot pilote MINAT

**Statut du fichier :**

- `content/questions/ia/pilotes/pilote-minat-regions-2026-12.json` (anciennement `content/questions/pilots/`, déplacé le 09/12/2026) est **conservé tel quel comme document de travail**.
- Il est non importé, et placé hors du dossier importé automatiquement par le backend local.
- Il garde son origine `ai_generated` et ne sera jamais publié.

**Fiche de faits vérifiés pour les auteurs :** `content/questions/faits/faits-verifies-minat-regions-2026-12.md` (anciennement `content/questions/pilots/`, déplacée le 09/12/2026).

- Elle contient **uniquement les faits et leurs sources**, sans aucun texte de question IA.
- Chaque fait a un statut :
  - **C2**, confirmé par deux sources (MINAT et décret 2008/376) : chefs-lieux de région, rattachement des départements ;
  - **M**, MINAT seul : chefs-lieux de département, nombre d'arrondissements, autres faits ;
  - **X**, contradiction : Faro-et-Déo, superficies et populations, Mayo-Kani au Nord.
- Elle décrit la méthode :
  1. l'auteur écrit seul ses questions ;
  2. il crée un nouveau lot, avec une nouvelle clé, en déclarant `"origin": "human"` dès la création ;
  3. il cite la source et l'emplacement exact ;
  4. les contrôles existants sont lancés ;
  5. la relecture est faite par une autre personne.
- **Ce que la fiche interdit :** copier ou reformuler une question du pilote et la déclarer `human`. Ce serait contourner la règle de publication.

**Corrections que le pilote devra intégrer :**

- Mayo-Kani : le décret le place à l'Extrême-Nord ;
- Menchum : son rattachement n'est confirmé que par le MINAT.

Le fichier du pilote n'est pas modifié : ces corrections figurent dans la fiche.

## 6. Premières actions pour lancer la production

1. **Valider ce rapport**, notamment le maintien des 13 catégories, la règle des cycles et le plafond de +20 %.
2. **Constituer l'équipe :**
   - nommer les auteurs, les vérificateurs bilingues et le modérateur ;
   - créer leurs comptes dans le back-office.
3. **Constitution :** autoriser le téléchargement des deux PDF de prc.cm, ou les déposer toi-même dans le projet.
4. **Faro-et-Déo :** obtenir le décret de création de 1983 ou un acte de nomination du préfet du Faro-et-Déo qui indique le siège de la préfecture (Archives nationales, Journal officiel).
5. **Sources musique, cinéma, culture, arts :** désigner une personne chargée d'identifier des sources fiables et accessibles (MINAC inaccessible le 08/12/2026).
6. **Premier lot humain :** un auteur rédige un lot à partir de la fiche de faits vérifiés, en origine `human`, pour mesurer le temps réel et tester le circuit de validation de bout en bout.
7. **Sous-catégories (facultatif) :** décider si elles sont créées dans le back-office (section 2).
