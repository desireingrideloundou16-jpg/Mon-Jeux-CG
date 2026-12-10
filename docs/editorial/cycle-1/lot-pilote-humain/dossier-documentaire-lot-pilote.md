# Lot pilote humain (cycle 1) — dossier documentaire consolidé

**Version 3, du 10/12/2026.** Elle complète la version 2 (consolidée le même jour) par l'examen de deux PDF officiels de la Présidence de la République, téléchargés avec l'autorisation du propriétaire : la Constitution et le code des collectivités territoriales décentralisées (§ 3.3 et § 5).

**État : sélection documentaire figée le 10/12/2026 (21 faits, § 2 bis).** Le propriétaire a validé la lecture des deux PDF officiels et cette sélection. Aucune question n'est rédigée. Rien n'a été importé, validé ni publié. Toute rédaction humaine, importation ou intégration attend un nouvel accord du propriétaire.

**Décisions déjà prises (09/12/2026) :**
- le préfixe des clés est `c01-pilote-` ;
- le périmètre approuvé était celui de la version 1 (18 faits). La version 2 le révise à la demande du propriétaire : les 10 chefs-lieux sont mis en attente d'arbitrage (§ 4), et de nouveaux faits sont ajoutés.

## 0. Règle d'usage de ce dossier

Ce dossier ne contient **que des faits et leurs preuves**. L'IA a servi à :
- chercher les sources ;
- relever les passages qui prouvent chaque fait ;
- classer les faits par statut ;
- repérer les doublons.

Elle n'a rédigé aucun énoncé, aucune proposition, aucune explication, aucun fait complémentaire et aucune traduction ([modèle 2](../../modeles/02-redaction-question.md)).

Les colonnes « Fait » sont des phrases de travail ; elles ne sont pas des énoncés. Les citations servent au champ `evidence` et à la vérification. Certaines sont en anglais, parce que la page officielle n'existe qu'en anglais. **L'auteur humain relit lui-même chaque source** avant d'écrire, puis rédige seul la question, en français et en anglais.

## 1. Statuts

| Statut | Définition |
|---|---|
| **Confirmée** | Fait lu dans une source primaire de l'organisme compétent : UNESCO pour ses listes, Secrétariat de la Convention de Ramsar pour la sienne. Ou fait lu dans une source officielle camerounaise et recoupé |
| **À vérifier** | Source unique non recoupée, reproduction non officielle, ou texte officiel identifié mais pas encore lu |
| **Insuffisamment documentée** | Source unique contenant des incohérences, ou fait non daté susceptible d'avoir changé |
| **Écartée** | Contradiction, doublon d'un fait déjà couvert, ou hors périmètre |
| **En attente d'arbitrage** | Fait confirmé, mais qui évalue exactement le même fait qu'une question existante |

## 2. Bilan

| | Nombre |
|---|---|
| **Faits retenus pour le lot pilote (sélection figée, § 2 bis)** | **21** |
| Fait confirmé non retenu, conservé en réserve (C03) | 1 |
| Faits confirmés en réserve documentaire, issus des PDF officiels (R01 à R14, § 3.3) | 14 |
| **Total des faits confirmés et non redondants** | **36** |
| Faits confirmés en attente d'arbitrage sur les doublons | 11 (10 chefs-lieux, plus les 90 conseillers de l'Assemblée régionale) |
| Faits à vérifier | 5 (B03, B04, B05, B07, B08) |
| Faits insuffisamment documentés | 2 (Est, Sud) |
| Faits écartés | 9 groupes (§ 7) |

**Le critère de réussite (21 à 25 faits confirmés et distincts) est atteint : 21 faits retenus.** Ce résultat ne compte ni les faits en attente d'arbitrage ni aucun fait à vérifier. Conformément à la décision du propriétaire, je n'ai pas cherché à atteindre 25.

## 2 bis. Sélection figée (décision du propriétaire, 10/12/2026)

### Les 21 faits retenus

| Domaine | Faits | Nombre |
|---|---|---|
| Organisation administrative | B01, B02 | 2 |
| Patrimoine mondial | C01, C02, C04, C05, C06 | 5 |
| Patrimoine culturel immatériel | D01, D02, D03, D04, D05, D06 | 6 |
| Réserves de biosphère | E01, E02, E03, E04, E05 | 5 |
| Sites Ramsar | F01, F02, F03 | 3 |
| **Total** | | **21** |

Le détail de chaque fait (réponse, source, emplacement, citation, doublons) se trouve aux § 3.1 et 3.2.

### Ce qui n'est pas retenu

| Faits | Situation | Motif |
|---|---|---|
| C03 (16 sites archéologiques de Diy-Gid-Biy) | **Réserve**. Fait confirmé, conservé dans le dossier | Trop de faits sur un même bien (C01, C02 et C03) |
| R01 à R14 (Constitution, code des collectivités territoriales décentralisées) | **Réserve documentaire**. Faits confirmés, non intégrés au lot | Décision du propriétaire. Limites à conserver : texte de la Constitution de 1996, modifications éventuelles de 2008 non vérifiées (§ 3.3) |
| A01 à A10 (chefs-lieux de région) | **Exclus** | Doublons du pilote IA (§ 4) |
| A11 (90 conseillers de l'Assemblée régionale) | **Exclu** | Doublon exact de `pilote-minat-assemblee-nord-ouest` (§ 4) |
| B03, B04, B05, B07, B08 | **À vérifier**, statut inchangé | Pas de seconde source, ou texte officiel du décret 2008/376 introuvable (§ 5) |
| Est, Sud | **Insuffisamment documentés**, statut inchangé | Source unique (§ 6) |

Le décret 2008/376 n'est utilisé comme source confirmée pour **aucun** des 21 faits. Il ne sert que de recoupement, à titre indicatif, pour B01 et B02. Ces deux faits reposent sur la page MINAT et, pour B02, sur l'art. 61 de la Constitution.

### Vérifications faites avant de figer la sélection (10/12/2026)

1. **Doublons.** J'ai comparé les 21 faits aux 126 questions existantes : pilote IA MINAT (100), lot IA UNESCO (18), lot IA Constitution (3) et `yaounde.json` (5). Les dossiers `content/questions/humain/` sont vides.
   - **Aucun doublon exact.**
   - **Proximités déjà signalées**, à transmettre au vérificateur : C01 et `unesco-cm-diy-gid-biy-massif` ; C04 et `unesco-cm-dja-annee` ; C06 et `unesco-cm-sangha-annee` ; E01 et `unesco-cm-liste-indicative-waza` ; E04 et E05 avec `unesco-cm-crikot`. Le mot « Ntem » (F03) et le mot « Bénoué » (E02) n'apparaissent ailleurs que comme noms de département ou comme distracteur.
2. **Citations.** J'ai relu chaque citation sur la page officielle le 10/12/2026 : MINAT, Services locaux ; UNESCO, biens 1745, 407 et 1380 ; les 5 fiches PCI et la page Cameroun ; les 5 fiches MAB ; la liste Ramsar (nom, date, numéro, superficie).
   - **Toutes concordent.**
   - Deux corrections de forme : D01 commence au milieu d'une phrase, d'où les points de suspension ; dans la piste complémentaire de D03, la source écrit « situé », et non « située ».
3. **Précision des sources.** Chaque fait retenu indique l'organisme, l'adresse exacte de la page ou de la fiche, la section ou le champ (« Description », « Brève synthèse », « Key data », « Références clefs »…) et une citation exacte. L'auteur peut donc retrouver la preuve sans recherche supplémentaire.

## 3. Faits confirmés et non redondants (21 retenus, plus C03 en réserve)

Clés proposées avec le préfixe `c01-pilote-`. Formats et difficultés : propositions, que l'auteur fixe en écrivant. Il n'existe aucune sous-catégorie dans le système : le champ reste vide.

### 3.1 Tableau récapitulatif

| N° | Clé proposée | Fait (réponse attendue en gras) | Catégorie | Région | Difficulté proposée | Source |
|---|---|---|---|---|---|---|
| B01 | `c01-pilote-trois-niveaux` | Les circonscriptions administratives ont trois niveaux : **régions, départements, arrondissements** | `politics` | — | moyenne | MINAT, Services locaux |
| B02 | `c01-pilote-dix-regions` | Le Cameroun compte **10** régions | `politics` | — | facile | MINAT, Services locaux |
| C01 | `c01-pilote-diy-gid-biy-region` | Le paysage culturel Diy-Gid-Biy se trouve dans la région de l'**Extrême-Nord** | `tourism` | EN | moyenne | UNESCO, bien 1745 |
| C02 | `c01-pilote-diy-gid-biy-sens` | « Diy-Gid-Biy » signifie « **Ruine de la demeure du Chef** » en mafa | `culture` | EN | difficile | UNESCO, bien 1745 |
| C03 *(non retenu, réserve)* | `c01-pilote-diy-gid-biy-sites` | Le bien comprend **16 sites archéologiques** répartis dans 7 villages | `tourism` | EN | difficile | UNESCO, bien 1745 |
| C04 | `c01-pilote-dja-creation` | La Réserve de faune du Dja a été créée en **1950** | `environment` | — | difficile | UNESCO, bien 407 |
| C05 | `c01-pilote-dja-fleuve` | La réserve est pratiquement encerclée par le **fleuve Dja** | `environment` | — | moyenne | UNESCO, bien 407 |
| C06 | `c01-pilote-sangha-lobeke` | La composante camerounaise du Trinational de la Sangha est le **parc national de Lobéké** | `environment` | — | moyenne | UNESCO, bien 1380 |
| D01 | `c01-pilote-nguon-bamoun` | Le Nguon est pratiqué par la communauté **bamoun** (région de l'Ouest) | `culture` | OU | moyenne | UNESCO PCI, dossier 01955 |
| D02 | `c01-pilote-ngondo-sawa` | Le Ngondo, culte des oracles de l'eau, est une tradition des **Sawa** | `culture` | — | facile | UNESCO PCI, dossier 02140 |
| D03 | `c01-pilote-guruna-massa` | Le Guruna est une retraite culturelle des **Massa** organisée autour du **bétail** | `culture` | — | difficile | UNESCO PCI, dossier 02260 |
| D04 | `c01-pilote-mvet-oyeng-ekang` | Le Mvet Oyeng est un art musical de la communauté **Ekang** | `music` | — | moyenne | UNESCO PCI, dossier 02253 |
| D05 | `c01-pilote-achu-taro` | L'achu est un plat à base de **purée de taro** et de soupe | `culture` | — | facile | UNESCO PCI, dossier 02428 |
| D06 | `c01-pilote-convention-pci-2012` | Le Cameroun a ratifié la Convention de 2003 pour la sauvegarde du patrimoine culturel immatériel le **16 octobre 2012** | `culture` | — | difficile | UNESCO PCI, page Cameroun |
| E01 | `c01-pilote-waza-biosphere-1979` | La réserve de biosphère de Waza a été désignée en **1979** | `environment` | — | moyenne | UNESCO MAB, Waza |
| E02 | `c01-pilote-benoue-adamaoua` | La réserve de biosphère de la Bénoué se trouve au pied du **plateau de l'Adamaoua** | `environment` | — | moyenne | UNESCO MAB, Bénoué |
| E03 | `c01-pilote-doumba-rey-regions` | La réserve de biosphère de Doumba-Rey est à cheval sur les régions du **Nord et de l'Adamaoua** | `environment` | — | moyenne | UNESCO MAB, Doumba-Rey |
| E04 | `c01-pilote-korup-anciennete` | La forêt de Korup a **plus de 60 millions d'années** | `environment` | SW | facile | UNESCO MAB, Korup |
| E05 | `c01-pilote-takamanda-gorille` | La réserve Takamanda–Cross River Gorilla protège environ un tiers de la population mondiale du **gorille de la Cross River** | `environment` | — | facile | UNESCO MAB, Takamanda |
| F01 | `c01-pilote-barombi-mbo-ramsar` | Le **lac de cratère Barombi Mbo** est un site Ramsar (2006) | `geography` | — | facile | Ramsar, base des sites (RSIS) |
| F02 | `c01-pilote-rio-del-rey-ramsar` | L'**estuaire du Rio del Rey** est un site Ramsar (2010) | `geography` | — | moyenne | Ramsar, base des sites (RSIS) |
| F03 | `c01-pilote-ntem-ramsar` | La **partie camerounaise du fleuve Ntem** est un site Ramsar (2012) | `environment` | — | moyenne | Ramsar, base des sites (RSIS) |

**Répartition par catégorie :**

| Catégorie | Faits |
|---|---|
| Environnement (`environment`) | 9 |
| Culture (`culture`) | 6 |
| Politique (`politics`) | 2 |
| Tourisme (`tourism`) | 1 |
| Géographie (`geography`) | 2 |
| Musique (`music`) | 1 |

Les quotas du cycle ne sont pas modifiés.

**Difficulté proposée :**

| Difficulté | Faits | Repère du projet |
|---|---|---|
| Facile | 6 (29 %) | 30 % |
| Moyenne | 11 (52 %) | 45 % |
| Difficile | 4 (19 %) | 25 % |

**Région :** je ne l'indique que lorsque la source la nomme. Exemples :
- pour Waza, la source écrit « extreme north of Cameroon », sans nommer la région : le champ reste vide ;
- pour le Ngondo, la source cite les rives du Wouri, mais pas la région : le champ reste vide.

### 3.2 Détail, preuves et raisons

Pour chaque fait : citation exacte (`evidence`), emplacement, statut, doublon ou proximité, et piste de fait complémentaire. La piste est un fait lu dans la même source ; l'auteur la rédige lui-même.

#### Organisation administrative

**Source :** MINAT, « Services locaux », https://minat.gov.cm/presentation/services-locaux/, lue le 09/12/2026. Page officielle, non datée (« MINAT © 2023 »).

| N° | Citation exacte | Emplacement | Pourquoi exploitable | Doublons | Piste complémentaire |
|---|---|---|---|---|---|
| B01 | « … les régions (10) les départements (58) et les arrondissements (360) placés respectivement sous l'autorité des Gouverneurs, Préfets et Sous-préfets. » | § d'introduction | Page officielle du ministère compétent ; l'art. 1 du décret 2008/376 dit la même chose (reproduction, à confronter au Journal officiel) | Aucun | Le gouverneur dirige la région (même page) |
| B02 | « Le Cameroun en compte 10, placées chacune sous l'autorité d'un Gouverneur de Région. » | Section « Les régions » | Même page ; recoupé par les dix pages « Carte des régions » du MINAT. **Recoupé le 10/12 par un texte officiel :** Constitution, art. 61 (1), p. 32-33 de la copie (PDF p. 33-34) : « Sont constituées en Régions, les Provinces suivantes : » suivi de dix noms, de l'Adamaoua au Sud-Ouest. Attention : l'art. 61 (2) permet au Président de modifier ou de créer des régions. Le nombre peut donc changer : `validAsOf` obligatoire | Aucun | Le gouverneur est nommé par décret du Président : désormais confirmé (R01, § 3.3) |

`reviewNote` : « Page MINAT non datée ; art. 1 et 4 du décret 2008/376 lus dans une reproduction, à confronter au Journal officiel. »

**Statut :** maintenu à **Confirmée**. Le statut n'est pas dégradé : le fait figure sur une page officielle du ministère et il est stable. La reproduction du décret ne sert que de recoupement, pas de preuve définitive.

#### Patrimoine mondial (UNESCO, Centre du patrimoine mondial)

**Sources**, lues le 09/12/2026 :
- https://whc.unesco.org/fr/list/1745/ — Diy-Gid-Biy ;
- https://whc.unesco.org/fr/list/407/ — Dja ;
- https://whc.unesco.org/fr/list/1380/ — Sangha.

| N° | Citation exacte | Emplacement | Pourquoi distinct des questions existantes | Piste complémentaire |
|---|---|---|---|---|
| C01 | « Situé dans la région de l'Extrême-Nord du Cameroun, ce bien comprend seize sites archéologiques répartis dans sept villages. » | Description | La question IA `unesco-cm-diy-gid-biy-massif` demande le **massif** (monts Mandara) ; ici, c'est la **région administrative**. Fait voisin, mais distinct. **Proximité à signaler** : un joueur qui connaît les monts Mandara peut en déduire la région | Structures « vraisemblablement aménagées entre les XIIe et XVIIe siècles » |
| C02 | « … Diy-Gid-Biy, qui signifie « Ruine de la demeure du Chef » en langue mafa » | Description | Aucune question existante ne porte sur le sens du nom | Ruines « aujourd'hui utilisées par les populations en tant que lieux cultuels » (synthèse) |
| C03 | Même phrase que C01 (« seize sites archéologiques répartis dans sept villages ») | Description | Aucune question existante ne porte sur la composition du bien | Inscription au titre du critère (iii) |
| C04 | « Créée en 1950, la Réserve de faune du Dja fait partie intégrante des forêts denses humides qui constituent le bassin du Congo. » | Brève synthèse | La question IA `unesco-cm-dja-annee` demande **1987, l'année d'inscription**. Ici, c'est la **création, en 1950**. La question doit préciser laquelle des deux dates est demandée | Bassin du Congo (même phrase) |
| C05 | « Pratiquement encerclée par le fleuve Dja, qui en forme la limite naturelle » | Description | Les questions IA portent sur l'année, le statut de bien naturel et le premier bien inscrit, pas sur la limite naturelle | « Elle abrite 107 espèces de mammifères, dont cinq sont menacées » |
| C06 | « Il s'agit du Parc national de Lobéké au Cameroun, du Parc national de Nouabalé-Ndoki en République du Congo et du Parc national de Dzanga-Ndoki en République centrafricaine. » | Brève synthèse | La question IA `unesco-cm-sangha-annee` porte sur l'année d'inscription (2012), pas sur la composante camerounaise | Le bien se trouve à la rencontre de trois pays : Cameroun, Congo, République centrafricaine |

**Risque à gérer (C01 et C02, même bien).** Les questions ne doivent pas se donner mutuellement la réponse : par exemple, une question C02 qui citerait l'Extrême-Nord révélerait la réponse de C01. C03 a été retiré de la sélection le 10/12/2026 pour cette raison ; il reste en réserve.

#### Patrimoine culturel immatériel (UNESCO, Convention de 2003) — domaine nouveau

**Sources**, lues le 10/12/2026 :
- page du Cameroun : https://ich.unesco.org/fr/etat/cameroun-CM ;
- pages des éléments : https://ich.unesco.org/fr/RL/…, dossiers 01955, 02140, 02260, 02253 et 02428.

**Aucune question existante** ne porte sur le patrimoine culturel immatériel. Recherche faite dans tous les lots : Nguon, Ngondo, Guruna, Massa, Mvet, Ekang, achu, taro, Bamoun, Sawa, « immatériel », 2003.

| N° | Citation exacte | Emplacement | Piste complémentaire |
|---|---|---|---|
| D01 | « … les rituels sont observés pendant trois jours par la communauté Bamoun de la Région de l'Ouest du Cameroun. » | Fiche 01955, description. « Inscrit en 2023 (18.COM) sur la Liste représentative du patrimoine culturel immatériel de l'humanité » | Le Mfon (monarque) « se soumet à un « procès » public sur son bilan de gouvernance » ; rituels « vieux de plus de six cents ans » |
| D02 | « Les traditions du Ngondo sont basées sur le culte des oracles de l'eau. Pratiquées par la communauté Sawa du Cameroun… » | Fiche 02140, description. Inscrit en 2024 (19.COM) | Rassemblement « sur les rives du Wouri le premier dimanche de décembre » |
| D03 | « Guruna est une retraite culturelle qui fait office d'école de la vie pour les membres de la communauté Massa… » ; titre : « … autour du bétail chez les Massa » | Fiche 02260. Inscrit en 2025 (20.COM). Élément commun au Tchad et au Cameroun | Communauté « situé des deux côtés de la rivière Logone au Tchad et au Cameroun » |
| D04 | « Le Mvet Oyeng est une tradition culturelle pratiquée par la communauté Ekang. » | Fiche 02253. Inscrit en 2025 (20.COM). Élément commun au Gabon, au Cameroun et au Congo | Récits épiques chantés, « accompagnés de danses et d'un instrument à cordes traditionnel » |
| D05 | « L'achu est un plat à base de purée de taro et de soupe. » | Fiche 02428. Inscrit en 2026 (21.COM) | Pâte servie « sur des feuilles de bananier vertes » |
| D06 | « Ratification de la Convention le 16 octobre 2012 » | Page du Cameroun, « Références clefs » | Le Cameroun compte « 5 éléments inscrits » (au 10/12/2026 : chiffre daté, `validAsOf` obligatoire) |

**Points d'attention :**
- **Éléments multinationaux.** D03 (Tchad) et D04 (Gabon, Congo) sont partagés avec d'autres pays. La question ne doit jamais les présenter comme exclusivement camerounais.
- **D05, inscription récente** (21.COM, 2026). Ajouter `validAsOf`.

#### Réserves de biosphère (UNESCO, programme MAB) — domaine nouveau

**Sources :** https://www.unesco.org/en/mab/waza, …/benoue, …/doumba-rey, …/korup-rainforest, …/takamanda-cross-river-gorilla, lues le 10/12/2026. Ces pages n'existent qu'en anglais.

| N° | Citation exacte | Emplacement | Doublons ou proximité | Piste complémentaire |
|---|---|---|---|---|
| E01 | « Year of nomination 1979 » ; « The Waza Biosphere Reserve is located in the Chad depression in the extreme north of Cameroon. » | Key data ; General information | La question IA `unesco-cm-liste-indicative-waza` porte sur le parc de Waza et la **liste indicative du patrimoine mondial** : même lieu, autre programme, autre fait. **Proximité à signaler** | Plaines du Yaéré ; girafes |
| E02 | « The Benoué Biosphere Reserve is located on the Benoué river plain, at the foot of the Adamaoua plateau in northern Cameroon. » | General information (nomination : 1981) | « Bénoué » n'apparaît que comme distracteur dans la question IA `unesco-cm-crikot` | « The highest peak in the area is Mount Garoua, with an elevation of 1,100 metres » |
| E03 | « … straddling the boundaries of the North and Adamaoua regions… » ; « The fourth biosphere reserve to be designated in Cameroon… » | Ecological characteristics ; General information (nomination : 2022) | Aucun | Quatrième réserve de biosphère du Cameroun (même page) |
| E04 | « Korup Rainforest Biosphere Reserve lies in Cameroon's south-west region… It is one of Africa's oldest rainforests, over 60 million years old… » | General information (nomination : 2023) | La question IA `unesco-cm-crikot` cite Korup dans la **liste indicative** (CRIKOT) : autre fait. **Proximité à signaler** | Liée au parc national de Cross River, au Nigéria |
| E05 | « … shelters approximately one-third of the entire global population of the Cross River gorilla… » | Ecological characteristics (nomination : 2026) | La question IA `unesco-cm-crikot` cite Takamanda (liste indicative) : autre fait. **Proximité à signaler** | Réserve à cheval sur la frontière entre le Cameroun et le Nigéria |

**Points d'attention :**
- **E05 est une nomination de 2026, et le fait porte sur une proportion.** `validAsOf` est obligatoire.
- **Distinguer les programmes.** Les questions doivent dire clairement qu'il s'agit d'une **réserve de biosphère** (programme MAB), et non d'un bien du patrimoine mondial. Waza et Dja relèvent des deux programmes.

#### Zones humides d'importance internationale (Convention de Ramsar) — domaine nouveau

**Source :** Ramsar Sites Information Service (base officielle du Secrétariat de la Convention), https://rsis.ramsar.org/?q=Cameroon, liste des résultats lue le 10/12/2026.

| N° | Données lues (nom, pays, date de désignation, n° du site, superficie) | Pourquoi distinct | Piste complémentaire |
|---|---|---|---|
| F01 | « BAROMBI MBO CRATER LAKE — Cameroon — 08-10-2006 — Site number 1643 — 415 ha » | Aucune question existante sur Ramsar ni sur Barombi Mbo | Superficie de 415 ha (même fiche) |
| F02 | « ESTUAIRE DU RIO DEL REY — Cameroon — 20-05-2010 — 1908 — 165000 ha » | Aucune question existante | Superficie de 165 000 ha |
| F03 | « PARTIE CAMEROUNAISE DU FLEUVE NTEM — Cameroon — 05-06-2012 — 2067 — 39848 ha » | « Ntem » n'apparaît dans le pilote IA que comme nom de département (Vallée-du-Ntem) : autre fait | Superficie de 39 848 ha |

**Limites de cette source :**
- **Lecture partielle.** Seule la première page de résultats a été lue : le site a ensuite bloqué la navigation automatisée (« Forbidden »), et je n'ai pas contourné ce blocage. Je n'ai lu ni les fiches détaillées ni la région de chaque site. **Ne pas poser de question sur le nombre total de sites ni sur leur région.**
- **Statut : Confirmée**, pour le nom, la date et la superficie lus dans la base officielle. L'auteur relira la fiche de chaque site (« Download RIS ») avant d'écrire.

### 3.3 Réserve : faits confirmés par les deux PDF officiels (examen du 10/12/2026)

#### Les documents

| | Constitution | Code des collectivités territoriales décentralisées |
|---|---|---|
| Titre exact | Fiche : « Loi N°96/06 du 18 janvier 1996 portant révision de la Constitution du 02 juin 1972. » En tête du texte : « LA CONSTITUTION » | « Loi 2019/024 du 24 décembre 2019 portant code général des collectivités territoriales décentralisées » |
| Provenance | Site de la Présidence de la République, www.prc.cm, document 6283 | www.prc.cm, document 8036 |
| Nature | Scan de 36 pages, sans couche texte. Cachet sur chaque page : « COPIE CERTIFIEE CONFORME », Secrétariat général de la Présidence, service du fichier législatif et réglementaire | Scan de 123 pages, avec une couche texte (OCR) intégrée. Même cachet de copie certifiée conforme |
| Fichier | 24 600 535 octets ; SHA-256 `db0d698d…3bc6aea` | 23 870 735 octets ; SHA-256 `af8377f2…0acf14` |
| Lecture | Images des pages extraites du PDF, puis lues à l'écran | Couche texte lue. Les images des pages sont en JBIG2 : aucun outil local ne sait les afficher, et aucune installation n'est autorisée |
| Pages | PDF p. 1 : couverture. La page imprimée n de la copie se trouve donc à la page n + 1 du PDF | La page imprimée coïncide avec la page du PDF |

**Limites, à lire avant toute utilisation :**
- **Constitution.** Le texte examiné est celui de 1996, publié par la Présidence. La révision de 2008 (loi n° 2008/001) **n'a pas été examinée**. Je ne peux donc pas affirmer qu'aucune disposition citée n'a été modifiée depuis. L'auteur doit le vérifier avant d'écrire. Autre point : la copie numérote deux titres « IX » (Conseil économique et social, p. 29 ; révision, p. 33). Je relève cette numérotation telle quelle.
- **Code.** Les citations sont tirées de l'OCR. Je n'ai corrigé que les déformations typographiques évidentes : accents, points parasites, lettres déformées. Chaque nombre est écrit dans le texte **en lettres et en chiffres**, et les deux formes concordent : par exemple « quatre-vingt-dix (90) » et « soixante-dix (70) ». L'auteur relira toutefois la page imprimée avant d'écrire.
- **Renvoi illisible.** L'art. 327 (1) du code renvoie à « l'article [numéro illisible] de la Constitution » ; l'OCR lit « 92 ». La Constitution examinée s'arrête bien avant 92. L'art. 62 (2) (« la loi peut tenir compte des spécificités de certaines Régions ») serait le candidat logique, mais **je ne l'affirme pas**. Ce renvoi ne doit faire l'objet d'aucune question.

#### Les 14 faits de la réserve

| N° | Fait (réponse en gras) | Document, article, page | Citation exacte | Ce que le texte permet d'affirmer | Doublons ou proximité | Statut |
|---|---|---|---|---|---|---|
| R01 (ex-B06) | Le gouverneur est nommé par **décret du Président de la République** | Code, art. 73 (3), p. 16 | « Dans la Région, le Gouverneur, nommé par décret du Président de la République, est le représentant de l'Etat. » | La nomination par décret présidentiel, et le rôle de représentant de l'État. Seconde source après la page MINAT | Aucun | **Confirmé** |
| R02 | Le Cameroun est un **État unitaire décentralisé** | Constitution, art. 1 (2), p. 5 (PDF p. 6) | « La République du Cameroun est un État unitaire décentralisé. » | La forme de l'État dans le texte de 1996 | Aucun | **Confirmé** (texte de 1996) |
| R03 | Les langues officielles sont l'**anglais** et le **français** | Constitution, art. 1 (3), p. 5 (PDF p. 6) | « La République du Cameroun adopte l'anglais et le français comme langues officielles d'égale valeur. » | Les deux langues, et leur égale valeur | Aucun | **Confirmé** (texte de 1996) |
| R04 | La devise est « **Paix-Travail-Patrie** » | Constitution, art. 1 (4), p. 5 (PDF p. 6) | « La devise de la République du Cameroun est : Paix-Travail-Patrie. » | La devise | Aucun | **Confirmé** (texte de 1996) |
| R05 | Le drapeau est vert, rouge, jaune, avec une **étoile d'or au centre de la bande rouge** | Constitution, art. 1 (5), p. 5 (PDF p. 6) | « Son drapeau est : Vert, Rouge, Jaune, à trois bandes verticales d'égales dimensions. Il est frappé d'une étoile d'or au centre de la bande rouge. » | Couleurs, ordre de citation, position de l'étoile | Aucun | **Confirmé** (texte de 1996) |
| R06 | L'hymne national est « **O Cameroun, Berceau de nos Ancêtres** » | Constitution, art. 1 (6), p. 5 (PDF p. 6) | « L'hymne national est : "O Cameroun, Berceau de nos Ancêtres". » | Le titre de l'hymne | Aucun | **Confirmé** (texte de 1996) |
| R07 | Le siège des institutions est à **Yaoundé** | Constitution, art. 1 (8), p. 6 (PDF p. 7) | « Le siège des institutions est à Yaoundé. » | Le siège des institutions. Le texte n'emploie pas le mot « capitale » : ne pas le lui prêter | **Proximité** : même réponse que la question IA du chef-lieu du Centre (A02) et que les questions de `yaounde.json`, mais fait différent | **Confirmé** (texte de 1996) |
| R08 | Le pays prend le nom de **République du Cameroun** en vertu de la loi n° 84/1 du **4 février 1984** | Constitution, art. 1 (1), p. 5 (PDF p. 6) | « La République Unie du Cameroun prend, à compter de l'entrée en vigueur de la présente loi, la dénomination de RÉPUBLIQUE DU CAMEROUN (loi n° 84/1 du 4 février 1984). » | L'ancien nom (République unie du Cameroun), le nouveau et la loi de 1984 | Aucun | **Confirmé** |
| R09 | Les collectivités territoriales décentralisées sont les **régions** et les **communes** | Constitution, art. 55 (1), p. 29 (PDF p. 30) ; code, art. 2 (1), p. 2 | Constitution : « Les collectivités territoriales décentralisées de la République sont les régions et les communes. » Code : « Les Collectivités Territoriales de la République sont les Régions et les Communes. » | Deux textes officiels concordants. **Ne pas confondre** avec les circonscriptions administratives (B01 : régions, départements, arrondissements) | Proximité conceptuelle avec B01. Les deux questions ne doivent pas se contredire | **Confirmé** |
| R10 | Un **statut spécial** est reconnu aux régions du **Nord-Ouest** et du **Sud-Ouest** | Code, art. 327 (1), p. 84 | « Un statut spécial est reconnu aux Régions du Nord-Ouest et du Sud-Ouest conformément aux dispositions de l'article [numéro illisible] de la Constitution » | Le statut spécial et les deux régions concernées. Pas le renvoi constitutionnel | La question IA `pilote-minat-assemblee-nord-ouest` porte sur le nombre de conseillers, pas sur le statut | **Confirmé** |
| R11 | L'Assemblée régionale de ces deux régions compte **deux chambres** : la House of Divisional Representatives et la House of Chiefs | Code, art. 332 (2), p. 85 | « Elle comprend deux chambres : la house of divisional representatives ; la house of Chiefs. » | Le nombre et le nom des chambres | Aucun | **Confirmé** |
| R12 | La House of Divisional Representatives compte **70** membres | Code, art. 333 (1), p. 85 | « La house of divisional representatives comprend soixante-dix (70) membres élus par les Conseillers Municipaux de la Région… » | L'effectif et le mode de désignation (élus par les conseillers municipaux) | **Proximité** : 70 est un **distracteur** de la question IA `pilote-minat-assemblee-nord-ouest` | **Confirmé** |
| R13 | La House of Chiefs compte **20** membres | Code, art. 336, p. 86 | « La house of Chiefs comprend vingt (20) membres issus du commandement traditionnel et élus conformément à la législation en vigueur. » | L'effectif et l'origine (commandement traditionnel) | Aucun | **Confirmé** |
| R14 | Le **Public Independent Conciliator** est nommé pour **six ans**, mandat non renouvelable | Code, art. 367 (1) et 368 (1), p. 92 | « Il est institué auprès des Régions du Nord-Ouest et du Sud-Ouest un public independent conciliator. » ; « Le public independent conciliator est nommé par décret du Président de la République […] pour un mandat de six (06) ans non renouvelable. » | L'institution, ses deux régions, la nomination par décret, et la durée du mandat | Aucun | **Confirmé** |

**Choix de lecture.** Je n'ai pas retenu comme fait de quiz l'âge du vote (art. 2 (3), « vingt (20) ans ») : c'est un point électoral qui a pu être modifié après 1996, et je ne l'ai pas vérifié. Même chose pour l'abrogation des lois de 2004 et 2009 par le code (art. 500, p. 123), un point technique noté pour mémoire.

## 4. Faits en attente d'arbitrage sur les doublons

Les 10 chefs-lieux de région sont **confirmés** : page MINAT de chaque région, relue le 09/12/2026, et art. 5 à 14 du décret 2008/376 (reproduction). Mais ils **évaluent exactement le même fait** que les questions du lot pilote IA `content/questions/ia/pilotes/pilote-minat-regions-2026-12.json` (clés `pilote-minat-chef-lieu-region-*`).

Une rédaction humaine indépendante ne rend pas deux questions distinctes. Ces faits **ne sont pas comptés** dans les 21 faits retenus.

| N° | Fait (réponse) | Citation MINAT | Question IA équivalente |
|---|---|---|---|
| A01 | Adamaoua : **Ngaoundéré** | Encadré « Chef-lieu : Ngaoundéré » | `pilote-minat-chef-lieu-region-adamaoua` |
| A02 | Centre : **Yaoundé** | « Son chef-lieu est Yaoundé, qui est aussi la capitale et le siège des institutions du pays. » | `…-region-centre` |
| A03 | Est : **Bertoua** | « Son chef-lieu est Bertoua. » | `…-region-est` |
| A04 | Extrême-Nord : **Maroua** | « Son chef-lieu Maroua… » | `…-region-extreme-nord` |
| A05 | Littoral : **Douala** | « Son chef-lieu est Douala. » | `…-region-littoral` |
| A06 | Nord : **Garoua** | « Son chef-lieu est Garoua. » | `…-region-nord` |
| A07 | Nord-Ouest : **Bamenda** | « Son chef-lieu est Bamenda. » | `…-region-nord-ouest` |
| A08 | Ouest : **Bafoussam** | « Son chef-lieu est Bafoussam. » | `…-region-ouest` |
| A09 | Sud : **Ebolowa** | « Son chef-lieu est Ebolowa. » | `…-region-sud` |
| A10 | Sud-Ouest : **Buea** | « Son chef-lieu est Buea. » | `…-region-sud-ouest` |

**Ajout du 10/12/2026 :**

| N° | Fait (réponse) | Source officielle | Question IA équivalente |
|---|---|---|---|
| A11 | L'Assemblée régionale du Nord-Ouest et du Sud-Ouest compte **90** conseillers régionaux (mandat de cinq ans) | Code des collectivités territoriales décentralisées, art. 332 (1), p. 85 : « L'Assemblée Régionale est composée de quatre-vingt-dix (90) Conseillers Régionaux dont le mandat est de cinq (5) ans. » | `pilote-minat-assemblee-nord-ouest` (« Selon le MINAT, combien de conseillers compte l'Assemblée régionale du Nord-Ouest ? ») |

Ce chiffre était « non vérifié » (statut M, MINAT seul). Il est désormais **confirmé** par la loi, mais il évalue exactement le même fait que la question IA : il n'est donc pas compté.

**Arbitrage possible (décision du propriétaire) :**
- **(a)** Les garder hors du pilote tant que le lot IA existe : c'est la recommandation.
- **(b)** Considérer que le lot IA, jamais publiable, ne compte pas comme contenu existant, et les rendre utilisables. L'aperçu d'import signalerait alors des similarités, si les deux lots se trouvent dans la même base.

## 5. Faits à vérifier

| N° | Fait | Source lue | Ce qui manque |
|---|---|---|---|
| B03 | 58 départements | MINAT, Services locaux | Seconde source et date. Nombre susceptible d'évoluer |
| B04 | 360 arrondissements | Idem | Idem. De plus, la somme des nombres par région (MINAT, fiche de faits) donne **359** : écart à résoudre |
| B05 | Le département est dirigé par un préfet | Idem. Examen du 10/12 : le code (art. 73 (5), p. 17) dit seulement que « Le Préfet est le représentant de l'Etat dans la Commune ». Cela ne prouve pas que le préfet dirige le département | Seconde source (décret 2008/377, non lu). **Reste à vérifier** |
| B07 | Les circonscriptions sont créées par décret du Président (décret 2008/376, art. 2) | Reproduction seule. Examen du 10/12 : l'art. 61 (2) de la Constitution permet au Président de « créer d'autres Régions », mais il vise les **régions, collectivités territoriales**, pas les circonscriptions administratives | Texte officiel du décret. **Reste à vérifier** : la Constitution ne remplace pas le décret |
| B08 | Le décret 2008/376 abroge le décret 72/349 de 1972 (art. 20) | Reproduction seule. Aucun des deux PDF ne traite ce point | Texte officiel. **Reste à vérifier** |

**Sorties de cette liste le 10/12/2026 :**
- B06 (gouverneur nommé par décret) est confirmé par le code, art. 73 (3) : voir R01, § 3.3 ;
- G01 (Constitution) a été lu : voir R02 à R09, § 3.3 ;
- G02 (statut spécial) a été lu : voir R10 à R14, § 3.3, et A11, § 4.

### Décret 2008/376 : état de la recherche (10/12/2026)

**Le décret existe et le MINAT le répertorie officiellement :** « Décret n° 2008-376 du 12 NOV 2008 Portant organisation administrative de la République du Cameroun » (https://minat.gov.cm/telecharger/).

**Aucune copie officielle n'a pu être lue :**
- les deux pages de téléchargement du MINAT (`/download/decret_1339/` et `/download/decret-n2008-376-organisation-adminstrative-cameroun0001/`) renvoient une erreur HTTP 500, le 09/12 comme le 10/12 ;
- la liste des décrets de la Présidence (pages de 2013 et antérieures) ne le contient pas ;
- la page « décrets » du MINAT ne commence qu'en 2013.

**Texte à ne pas confondre :** le décret n° 2025/357 du 22/07/2025, publié par le MINAT, est un **décret de nominations** de sous-préfets. Il ne modifie aucune circonscription.

Les reproductions non officielles (bibliothèque du PSSFP, blogs, Wikipédia) ne sont pas retenues comme preuve.

**Apport des deux PDF officiels (10/12/2026) : aucun pour le décret.** Ni la Constitution ni le code ne reproduisent le décret 2008/376, et aucun des deux ne le cite. Ils traitent des **collectivités territoriales** (régions et communes), pas des **circonscriptions administratives** (régions, départements, arrondissements). Aucun des deux ne remplace le texte officiel du décret.

## 6. Faits insuffisamment documentés

| Fait | Motif |
|---|---|
| Est : barrage de Lom-Pangar « achevé en juin 2017 » | MINAT seul ; aucune seconde source |
| Sud : frontalier de trois pays ; province créée en 1983 | MINAT seul ; aucune seconde source |

## 7. Faits écartés

| Fait | Motif |
|---|---|
| Ratification de la Convention du patrimoine mondial (7 décembre 1982) | Même fait que `unesco-cm-ratification-annee` |
| Nombre de biens inscrits au patrimoine mondial (3) | Même fait que `unesco-cm-nombre-biens` |
| Années d'inscription du Dja (1987) et de la Sangha (2012) | Même fait que `unesco-cm-dja-annee` et `unesco-cm-sangha-annee` |
| Premier bien inscrit ; Dja bien naturel ; Diy-Gid-Biy bien culturel | Mêmes faits que les questions IA correspondantes |
| Sites de la liste indicative (17 sites, Waza, Bafut, Bidzar, CRIKOT, Bimbia…) | Couverts par 9 questions IA |
| Intitulé et date de la loi n° 96/06 | Couverts par 3 questions IA (lot Constitution) |
| Réserve de biosphère du Dja (1981) | Quatrième fait sur le Dja (avec C04, C05 et les questions IA) : risque de confusion entre programmes |
| Ouest « plus petite région » ; Centre « deuxième par l'étendue » ; superficies, populations, densités | Contradictions sur les pages MINAT elles-mêmes |
| Faro-et-Déo, Mayo-Kani au Nord, Menchum ; chefs-lieux de département | Contradiction ou fait non vérifié (fiche de faits) |

## 8. Doublons et proximités : liste consolidée

| Fait du dossier | Contenu existant | Nature | Décision proposée |
|---|---|---|---|
| A01 à A10 | Pilote IA, `pilote-minat-chef-lieu-region-*` | **Doublon exact** (même fait) | En attente d'arbitrage (§ 4) |
| C01 | IA `unesco-cm-diy-gid-biy-massif` | Proximité (massif / région) | Retenu, à signaler au vérificateur |
| C04 | IA `unesco-cm-dja-annee` | Proximité (création 1950 / inscription 1987) | Retenu, avec une question explicite sur la date demandée |
| C05, C06 | IA `unesco-cm-dja-*`, `unesco-cm-sangha-annee` | Même bien, autre fait | Retenus |
| E01 | IA `unesco-cm-liste-indicative-waza` | Même lieu, autre programme | Retenu, à signaler |
| E04, E05 | IA `unesco-cm-crikot` (Korup, Takamanda) | Même lieu, autre programme | Retenus, à signaler |
| E02 | IA `unesco-cm-crikot` (« Bénoué » en distracteur) | Simple mention | Retenu |
| F03 | Pilote IA, département de la Vallée-du-Ntem | Nom commun, autre fait | Retenu |
| C01 à C03 | — | Trois faits sur un même bien | C01 et C02 retenus ; **C03 retiré de la sélection** (décision du 10/12/2026), conservé en réserve |
| A11 (90 conseillers) | Pilote IA, `pilote-minat-assemblee-nord-ouest` | **Doublon exact** | En attente d'arbitrage (§ 4) |
| R12 (70 membres) | Même question IA, où 70 est un distracteur | Proximité | En réserve, à signaler |
| R07 (siège des institutions à Yaoundé) | Pilote IA, chef-lieu du Centre ; `yaounde.json` | Même réponse, fait différent | En réserve, à signaler |
| R09 (régions et communes) | B01 (circonscriptions administratives) | Notions voisines à ne pas confondre | En réserve, à signaler |
| R02 à R06, R08 | Lot IA `constitution-1996` (date et intitulé de la loi 96/06) | Même texte, autres faits | En réserve |

## 9. Sources consultées

| Source | Adresse | Organisme | Résultat |
|---|---|---|---|
| Liste PCI, page Cameroun | https://ich.unesco.org/fr/etat/cameroun-CM | UNESCO | Lue |
| Fiches PCI 01955, 02140, 02260, 02253, 02428 | https://ich.unesco.org/fr/RL/… | UNESCO | Lues |
| Réserves de biosphère : Waza, Bénoué, Doumba-Rey, Korup, Takamanda, Dja | https://www.unesco.org/en/mab/… | UNESCO | Lues |
| Patrimoine mondial : page État partie ; biens 407, 1380, 1745 | https://whc.unesco.org/… | UNESCO | Lues (09/12) |
| Base des sites Ramsar | https://rsis.ramsar.org/?q=Cameroon | Secrétariat de la Convention de Ramsar | Première page lue ; navigation suivante bloquée |
| Services locaux ; Carte des régions et ses 10 pages régionales | https://minat.gov.cm/presentation/… | MINAT | Lues |
| Page de téléchargement ; pages du décret 2008-376 | https://minat.gov.cm/telecharger/, /download/… | MINAT | Décret répertorié ; téléchargement en erreur HTTP 500 |
| Décret n° 2025/357 | https://minat.gov.cm/wp-content/uploads/2025/07/… | MINAT | Lu : décret de nominations, hors sujet |
| Constitution (document 6283) | https://www.prc.cm/fr/multimedia/documents/6283-loi-n-96-06-du-18-01-1996-revision-constitution-1972-fr | Présidence | PDF téléchargé le 10/12 avec autorisation ; copie certifiée conforme. Lus : préambule (p. 1, 2 et 4), art. 1 à 4 (p. 5-6), art. 48 à 51 (p. 27), art. 53 à 55 (p. 29), art. 57 à 63 (p. 31-33) |
| Loi 2019/024 (document 8036) | https://www.prc.cm/fr/multimedia/documents/8036 | Présidence | PDF téléchargé le 10/12 avec autorisation ; copie certifiée conforme. Lus : art. 1-2 (p. 1-2), art. 73 (p. 16-17), art. 326 à 339 (p. 83-86), art. 367 à 370 (p. 92-93), art. 499 à 501 (p. 123) |
| Code des collectivités, plan | https://www.minddevel.gov.cm/le-code-general-des-collectivites-territoriales-decentralisees/ | MINDDEVEL | Plan seulement (titres) |
| Liste des décrets | https://www.prc.cm/fr/actualites/actes/decrets/ | Présidence | Décret 2008/376 non trouvé |

## 10. Décisions

**Prises le 10/12/2026 :**
1. Sélection : 21 faits retenus (§ 2 bis) ; C03 en réserve.
2. Chefs-lieux A01 à A10 et A11 : hors de la sélection (doublons).
3. PDF officiels : téléchargement autorisé et fait ; R01 à R14 conservés en réserve documentaire, sans intégration au lot. Les PDF sont conservés hors du dépôt, dans un dossier de travail temporaire de la session (`pdf-officiels-prc-temporaire`). Ils ne sont pas intégrés à la bibliothèque et disparaîtront avec la session.

**Restant à prendre par le propriétaire :**
1. **Rédaction humaine** des 21 faits : elle attend l'accord explicite du propriétaire.
2. **Décider s'il faut ajouter au registre** `content/sources/registry.json` les sources des 21 faits retenus :
   - MINAT, Services locaux ;
   - UNESCO : biens 1745, 407 et 1380 ;
   - UNESCO PCI : page Cameroun et 5 fiches ;
   - UNESCO MAB : 5 fiches ;
   - Ramsar : 3 fiches.
3. **Désigner trois personnes distinctes** : auteur, relecteur, validateur.
