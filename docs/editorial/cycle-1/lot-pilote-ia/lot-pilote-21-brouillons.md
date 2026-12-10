# Lot pilote, cycle 1 — 21 brouillons générés par IA

**Rédigés par Claude (IA) le 10/12/2026, à la demande du propriétaire.**

Les brouillons préparés auparavant dans ChatGPT n'ont jamais été enregistrés localement : l'audit du 10/12/2026 n'en a retrouvé aucune trace. **Ce fichier ne les reproduit pas.** C'est une rédaction nouvelle, faite à partir du dossier documentaire [`dossier-documentaire-lot-pilote.md`](../lot-pilote-humain/dossier-documentaire-lot-pilote.md) (§ 2 bis, 3.1 et 3.2).

## Statut de ce fichier

| | |
|---|---|
| **Origine** | `ai_generated` : énoncés, propositions, explications, faits complémentaires et traductions sont tous écrits par l'IA |
| **Statut de chaque fiche** | **Brouillon IA — non validé** |
| **Auteur humain** | Aucun. Ces fiches ne doivent être attribuées à aucune personne |
| **Publication** | **Pas en l'état.** Depuis la [décision du 10/12/2026](../../../decisions/2026-12-10-proposition-regle-ia.md) (option B), une question `ai_generated` est publiable après les avis humains obligatoires (vérification factuelle sur la source, relecture bilingue) et la validation par un administrateur ; en bêta fermée, la même personne peut valider 24 heures après son dernier avis (mode solo). L'origine reste `ai_generated` |
| **Bibliothèque** | Converti le 10/12/2026 en lot importable [`c01-pilote-ia-2026-12.json`](../../../../content/questions/batches/c01-pilote-ia-2026-12.json), clés `c01-ia-…` (les clés `c01-pilote-…` restent réservées au lot humain). Import en brouillon seulement ; ce fichier Markdown n'est pas lu par `scripts/content/library.mjs` |

Les clés reprennent celles du dossier (`c01-pilote-…`). Si ces brouillons devaient un jour être importés comme contenu IA, il faudrait leur donner un préfixe distinct, pour ne pas occuper les clés réservées au lot humain.

## Règles suivies

- **Une seule source par fait** : celle du dossier, relue le 10/12/2026. Aucune donnée n'est ajoutée sans source. Ce qui n'a pas pu être vérifié est signalé.
- **Quatre propositions, une seule bonne réponse.** Les distracteurs sont faux d'après la source, ou relèvent d'une autre notion, qui est alors nommée dans l'explication.
- **Pas d'indice involontaire** : l'énoncé ne contient pas la réponse.
- **Corrections demandées par le propriétaire** :
  - B01 : terminologie uniforme ;
  - B02 : référence temporelle ;
  - C04 : dates distinctes ;
  - D05 : inscription en 2026 ;
  - E05 : désignation en 2026 et frontière avec le Nigéria ;
  - F01 à F03 : seulement les chiffres de la base Ramsar.

---

## B01 — Niveaux de circonscriptions administratives

- **Identifiant :** `c01-pilote-trois-niveaux` · catégorie `politics` · difficulté moyenne
- **FR :** Selon le ministère de l'Administration territoriale (MINAT), quels sont les trois niveaux de circonscriptions administratives du Cameroun ?
  - A. Régions, départements et arrondissements ✅
  - B. Régions, communes et chefferies
  - C. Provinces, départements et arrondissements
  - D. Régions, départements et districts
- **EN:** According to the Ministry of Territorial Administration (MINAT), what are Cameroon's three levels of administrative units?
  - A. Regions, divisions and subdivisions ✅
  - B. Regions, councils and chiefdoms
  - C. Provinces, divisions and subdivisions
  - D. Regions, divisions and districts
- **Explication FR :** Le MINAT présente trois niveaux de circonscriptions administratives : les régions, les départements et les arrondissements, placés respectivement sous l'autorité des gouverneurs, des préfets et des sous-préfets. Ne pas les confondre avec les collectivités territoriales décentralisées, qui sont les régions et les communes.
- **Explanation EN:** MINAT describes three levels of administrative units: regions, divisions and subdivisions, headed respectively by governors, senior divisional officers and divisional officers. They should not be confused with the decentralised local authorities, which are the regions and the councils.
- **Fait complémentaire FR :** Dans la région, le gouverneur, représentant de l'État, est nommé par décret du Président de la République.
- **Additional fact EN:** In each region, the governor, who represents the State, is appointed by decree of the President of the Republic.
- **Sources :**
  - MINAT, « Services locaux », https://minat.gov.cm/presentation/services-locaux/ : « … les régions (10) les départements (58) et les arrondissements (360) placés respectivement sous l'autorité des Gouverneurs, Préfets et Sous-préfets. »
  - Collectivités territoriales : Constitution, art. 55 (1), p. 29 de la copie certifiée (prc.cm, document 6283).
  - Gouverneur : loi n° 2019/024, art. 73 (3), p. 16 (prc.cm, document 8036).
- **Réserves :**
  - Les termes anglais suivent la consigne du propriétaire (« regions, divisions and subdivisions »). Ils correspondent à l'usage administratif anglophone camerounais, mais je ne les ai pas lus sur une page officielle en anglais : la version anglaise de la page MINAT n'existe pas (erreur 404).
  - « Senior divisional officers » (préfets) et « divisional officers » (sous-préfets) ne sont pas vérifiés non plus. Un relecteur bilingue doit les contrôler.
  - Les nombres 58 et 360 de la citation ne sont pas utilisés : ils restent à vérifier (B03, B04).
- **Statut :** brouillon IA — non validé

## B02 — Nombre de régions

- **Identifiant :** `c01-pilote-dix-regions` · `politics` · facile · `validAsOf` : 2026-12-10
- **FR :** Selon le MINAT (site consulté en décembre 2026), combien de régions compte le Cameroun ?
  - A. 8
  - B. 10 ✅
  - C. 12
  - D. 13
- **EN:** According to MINAT (website consulted in December 2026), how many regions does Cameroon have?
  - A. 8
  - B. 10 ✅
  - C. 12
  - D. 13
- **Explication FR :** Le MINAT indique que le Cameroun compte 10 régions, chacune placée sous l'autorité d'un gouverneur. Ce nombre n'est pas figé : la Constitution permet au Président de la République de modifier les régions ou d'en créer d'autres.
- **Explanation EN:** MINAT states that Cameroon has 10 regions, each headed by a governor. This number is not fixed: the Constitution allows the President of the Republic to change the regions or create new ones.
- **Fait complémentaire FR :** La Constitution de 1996 prévoit que les dix provinces de l'époque sont constituées en régions.
- **Additional fact EN:** The 1996 Constitution provides that the ten provinces of the time are constituted as regions.
- **Sources :**
  - MINAT, « Services locaux » (page non datée) : « Le Cameroun en compte 10, placées chacune sous l'autorité d'un Gouverneur de Région. »
  - Constitution, art. 61 (1) et (2), p. 32-33 de la copie certifiée (prc.cm, document 6283).
- **Réserves :**
  - Le texte de la Constitution examiné est celui de 1996 ; la révision de 2008 n'a pas été examinée.
  - Le nombre peut changer : la date `validAsOf` est obligatoire.
- **Statut :** brouillon IA — non validé

## C01 — Région de Diy-Gid-Biy

- **Identifiant :** `c01-pilote-diy-gid-biy-region` · `tourism` · région EN · moyenne
- **FR :** Dans quelle région du Cameroun se trouve le paysage culturel Diy-Gid-Biy, inscrit au patrimoine mondial de l'UNESCO ?
  - A. Nord
  - B. Extrême-Nord ✅
  - C. Adamaoua
  - D. Nord-Ouest
- **EN:** In which Cameroonian region is the Diy-Gid-Biy cultural landscape, a UNESCO World Heritage property, located?
  - A. North
  - B. Far North ✅
  - C. Adamawa
  - D. North-West
- **Explication FR :** Selon l'UNESCO, le paysage culturel Diy-Gid-Biy se trouve dans la région de l'Extrême-Nord. Il comprend seize sites archéologiques répartis dans sept villages.
- **Explanation EN:** According to UNESCO, the Diy-Gid-Biy cultural landscape lies in the Far North Region. It comprises sixteen archaeological sites spread across seven villages.
- **Fait complémentaire FR :** Ces structures ont vraisemblablement été aménagées entre le XIIe et le XVIIe siècle.
- **Additional fact EN:** These structures were probably built between the 12th and 17th centuries.
- **Source :** UNESCO, Centre du patrimoine mondial, bien 1745, https://whc.unesco.org/fr/list/1745/, section « Description » : « Situé dans la région de l'Extrême-Nord du Cameroun, ce bien comprend seize sites archéologiques répartis dans sept villages. »
- **Réserves :**
  - Proximité avec la question IA existante `unesco-cm-diy-gid-biy-massif` : monts Mandara.
  - L'explication contient le contenu de C03, qui n'est pas retenu ; ce n'est pas un problème.
  - L'énoncé ne doit pas citer les monts Mandara.
- **Statut :** brouillon IA — non validé

## C02 — Sens du nom Diy-Gid-Biy

- **Identifiant :** `c01-pilote-diy-gid-biy-sens` · `culture` · région EN · difficile
- **FR :** Que signifie le nom « Diy-Gid-Biy » en langue mafa ?
  - A. Montagne des ancêtres
  - B. Muraille du roi
  - C. Ruine de la demeure du Chef ✅
  - D. Village de pierre
- **EN:** What does the name "Diy-Gid-Biy" mean in the Mafa language?
  - A. Mountain of the ancestors
  - B. Wall of the king
  - C. Ruin of the Chief's residence ✅
  - D. Stone village
- **Explication FR :** D'après l'UNESCO, Diy-Gid-Biy signifie « Ruine de la demeure du Chef » en langue mafa. Le nom désigne d'anciennes structures en pierre sèche.
- **Explanation EN:** According to UNESCO, Diy-Gid-Biy means "Ruin of the Chief's residence" in the Mafa language. The name refers to ancient dry-stone structures.
- **Fait complémentaire FR :** Aujourd'hui, ces ruines sont utilisées par les populations comme lieux de culte.
- **Additional fact EN:** Today, local people use these ruins as places of worship.
- **Source :** UNESCO, bien 1745, « Description » : « … Diy-Gid-Biy, qui signifie « Ruine de la demeure du Chef » en langue mafa ».
- **Réserves :**
  - La traduction anglaise du nom vient de la page française. La formulation exacte de la page anglaise de l'UNESCO n'a pas été relue.
  - « Pierre sèche » vient d'une lecture de la page anglaise faite le 09/12/2026 (« dry-stone structures ») ; ce passage n'est pas cité dans le dossier.
  - L'explication évite de citer la région, pour ne pas donner la réponse de C01.
- **Statut :** brouillon IA — non validé

## C04 — Création de la réserve de faune du Dja

- **Identifiant :** `c01-pilote-dja-creation` · `environment` · difficile
- **FR :** En quelle année la réserve de faune du Dja a-t-elle été créée ?
  - A. 1932
  - B. 1950 ✅
  - C. 1968
  - D. 1987
- **EN:** In which year was the Dja Faunal Reserve created?
  - A. 1932
  - B. 1950 ✅
  - C. 1968
  - D. 1987
- **Explication FR :** Selon l'UNESCO, la réserve de faune du Dja a été créée en 1950. Elle n'a été inscrite sur la Liste du patrimoine mondial qu'en 1987 : il ne faut pas confondre la création de la réserve et son inscription par l'UNESCO.
- **Explanation EN:** According to UNESCO, the Dja Faunal Reserve was created in 1950. It was only inscribed on the World Heritage List in 1987: the creation of the reserve should not be confused with its UNESCO inscription.
- **Fait complémentaire FR :** Le bien inscrit au patrimoine mondial couvre 526 000 hectares.
- **Additional fact EN:** The World Heritage property covers 526,000 hectares.
- **Source :** UNESCO, bien 407, https://whc.unesco.org/fr/list/407/.
  - « Brève synthèse » : « Créée en 1950, la Réserve de faune du Dja fait partie intégrante des forêts denses humides qui constituent le bassin du Congo. »
  - Fiche du bien : « Date d'inscription : 1987 » ; « Bien : 526,000 ha ».
- **Réserves (correction C04) :**
  - La page UNESCO ne précise pas la catégorie juridique de 1950 (« réserve de faune et de chasse ») et ne mentionne pas le Code forestier de 1973. Je n'ai lu aucune source officielle sur ces deux points : ils ne sont **pas utilisés**.
  - Le distracteur 1987 est volontaire. La question IA existante `unesco-cm-dja-annee` a 1987 pour réponse : le vérificateur doit s'assurer que les deux questions ne se contredisent pas, puisque l'une porte sur la création et l'autre sur l'inscription.
- **Statut :** brouillon IA — non validé

## C05 — Limite naturelle de la réserve du Dja

- **Identifiant :** `c01-pilote-dja-fleuve` · `environment` · moyenne
- **FR :** Quelle aire protégée camerounaise, inscrite au patrimoine mondial, est presque entièrement encerclée par le cours d'eau dont elle porte le nom ?
  - A. Parc national de Lobéké
  - B. Réserve de faune du Dja ✅
  - C. Parc national de Waza
  - D. Parc national de la Bénoué
- **EN:** Which Cameroonian protected area, inscribed as World Heritage, is almost entirely encircled by the river whose name it bears?
  - A. Lobéké National Park
  - B. Dja Faunal Reserve ✅
  - C. Waza National Park
  - D. Bénoué National Park
- **Explication FR :** Selon l'UNESCO, la réserve de faune du Dja est pratiquement encerclée par le fleuve Dja, qui en forme la limite naturelle.
- **Explanation EN:** According to UNESCO, the Dja Faunal Reserve is almost entirely encircled by the Dja River, which forms its natural boundary.
- **Fait complémentaire FR :** La réserve abrite 107 espèces de mammifères, dont cinq sont menacées.
- **Additional fact EN:** The reserve is home to 107 mammal species, five of which are threatened.
- **Source :** UNESCO, bien 407, « Description » : « Pratiquement encerclée par le fleuve Dja, qui en forme la limite naturelle » ; « Elle abrite 107 espèces de mammifères, dont cinq sont menacées ».
- **Réserves :**
  - Le dossier formule le fait dans l'autre sens (réponse : le fleuve Dja). Je l'ai retourné : poser la question sur le fleuve en nommant la réserve « du Dja » aurait donné la réponse.
  - Unicité : parmi les propositions, seule la réserve du Dja porte le nom du cours d'eau qui l'encercle.
  - Lobéké est aussi inscrit au patrimoine mondial, comme composante du Trinational de la Sangha. Waza et la Bénoué ne sont pas des biens du patrimoine mondial : un joueur informé peut les éliminer. Le vérificateur doit juger si c'est acceptable.
- **Statut :** brouillon IA — non validé

## C06 — Partie camerounaise du Trinational de la Sangha

- **Identifiant :** `c01-pilote-sangha-lobeke` · `environment` · moyenne
- **FR :** Quel parc national constitue la partie camerounaise du Trinational de la Sangha, bien du patrimoine mondial partagé par trois pays ?
  - A. Parc national de Campo-Ma'an
  - B. Parc national de Korup
  - C. Parc national de Lobéké ✅
  - D. Parc national de la Bénoué
- **EN:** Which national park forms the Cameroonian part of the Sangha Trinational, a World Heritage property shared by three countries?
  - A. Campo-Ma'an National Park
  - B. Korup National Park
  - C. Lobéké National Park ✅
  - D. Bénoué National Park
- **Explication FR :** Selon l'UNESCO, le Trinational de la Sangha réunit le parc national de Lobéké au Cameroun, le parc national de Nouabalé-Ndoki en République du Congo et le parc national de Dzanga-Ndoki en République centrafricaine.
- **Explanation EN:** According to UNESCO, the Sangha Trinational brings together Lobéké National Park in Cameroon, Nouabalé-Ndoki National Park in the Republic of the Congo and Dzanga-Ndoki National Park in the Central African Republic.
- **Fait complémentaire FR :** Les deux autres composantes du bien se trouvent en République du Congo (Nouabalé-Ndoki) et en République centrafricaine (Dzanga-Ndoki).
- **Additional fact EN:** The property's two other components are in the Republic of the Congo (Nouabalé-Ndoki) and the Central African Republic (Dzanga-Ndoki).
- **Source :** UNESCO, bien 1380, https://whc.unesco.org/fr/list/1380/, « Brève synthèse » : « Il s'agit du Parc national de Lobéké au Cameroun, du Parc national de Nouabalé-Ndoki en République du Congo et du Parc national de Dzanga-Ndoki en République centrafricaine. »
- **Réserves :**
  - Le fait complémentaire reprend une partie de l'explication : la page ne fournit pas d'autre donnée vérifiée qui ne recoupe pas une question existante. L'année d'inscription (2012) est déjà demandée par `unesco-cm-sangha-annee`.
  - Campo-Ma'an, Korup et Bénoué sont de vrais parcs camerounais, qui ne font pas partie du bien d'après la citation.
- **Statut :** brouillon IA — non validé

## D01 — Nguon

- **Identifiant :** `c01-pilote-nguon-bamoun` · `culture` · région OU · moyenne
- **FR :** Le Nguon, inscrit en 2023 au patrimoine culturel immatériel de l'humanité, est pratiqué par quelle communauté ?
  - A. Bamiléké
  - B. Bassa
  - C. Bamoun ✅
  - D. Peul
- **EN:** The Nguon, inscribed in 2023 as Intangible Cultural Heritage of Humanity, is practised by which community?
  - A. Bamileke
  - B. Bassa
  - C. Bamoun ✅
  - D. Fulani
- **Explication FR :** Selon l'UNESCO, les rituels du Nguon sont observés pendant trois jours par la communauté bamoun de la région de l'Ouest. Ils réunissent le Mfon, le monarque, et son peuple.
- **Explanation EN:** According to UNESCO, the Nguon rituals are observed over three days by the Bamoun community of the West Region. They bring together the Mfon, the monarch, and his people.
- **Fait complémentaire FR :** Pendant le Nguon, le Mfon se soumet à un « procès » public sur son bilan de gouvernance.
- **Additional fact EN:** During the Nguon, the Mfon submits to a public "trial" on his record as a ruler.
- **Source :** UNESCO, patrimoine culturel immatériel, dossier 01955, https://ich.unesco.org/fr/RL/le-nguon-rituels-de-gouvernance-et-expressions-associees-dans-la-communaute-bamoun-01955 : « … les rituels sont observés pendant trois jours par la communauté Bamoun de la Région de l'Ouest du Cameroun » ; « Inscrit en 2023 (18.COM) ».
- **Réserves :** l'orthographe « Bamoun » est celle de la fiche UNESCO. « Bamum » est aussi employé en anglais ; le relecteur bilingue choisira.
- **Statut :** brouillon IA — non validé

## D02 — Ngondo

- **Identifiant :** `c01-pilote-ngondo-sawa` · `culture` · facile
- **FR :** Le Ngondo, tradition fondée sur le culte des oracles de l'eau, est pratiqué par quelle communauté ?
  - A. Sawa ✅
  - B. Ewondo
  - C. Bamiléké
  - D. Gbaya
- **EN:** The Ngondo, a tradition based on the worship of water oracles, is practised by which community?
  - A. Sawa ✅
  - B. Ewondo
  - C. Bamileke
  - D. Gbaya
- **Explication FR :** Selon l'UNESCO, les traditions du Ngondo sont fondées sur le culte des oracles de l'eau et pratiquées par la communauté sawa. Elles sont inscrites depuis 2024 sur la Liste représentative du patrimoine culturel immatériel de l'humanité.
- **Explanation EN:** According to UNESCO, the Ngondo traditions are based on the worship of water oracles and are practised by the Sawa community. They have been on the Representative List of the Intangible Cultural Heritage of Humanity since 2024.
- **Fait complémentaire FR :** La partie sacrée se déroule sur les rives du Wouri, le premier dimanche de décembre.
- **Additional fact EN:** The sacred part takes place on the banks of the Wouri, on the first Sunday of December.
- **Source :** UNESCO PCI, dossier 02140, https://ich.unesco.org/fr/RL/le-ngondo-culte-des-oracles-de-l-eau-et-traditions-culturelles-associees-chez-les-sawa-02140 : « Les traditions du Ngondo sont basées sur le culte des oracles de l'eau. Pratiquées par la communauté Sawa du Cameroun… » ; « sur les rives du Wouri le premier dimanche de décembre ».
- **Réserves :** j'ai écarté « Bassa » des distracteurs : son lien avec l'ensemble sawa n'est pas établi par la source, et il aurait pu rendre la réponse contestable.
- **Statut :** brouillon IA — non validé

## D03 — Guruna

- **Identifiant :** `c01-pilote-guruna-massa` · `culture` · difficile
- **FR :** Le Guruna, retraite culturelle des Massa inscrite au patrimoine culturel immatériel de l'humanité, est organisé autour de quoi ?
  - A. La pêche
  - B. Le bétail ✅
  - C. La culture du mil
  - D. La forge
- **EN:** The Guruna, a cultural retreat of the Massa inscribed as Intangible Cultural Heritage of Humanity, is organised around what?
  - A. Fishing
  - B. Cattle ✅
  - C. Millet farming
  - D. Blacksmithing
- **Explication FR :** Selon l'UNESCO, le Guruna est une retraite annuelle des Massa. Les jeunes garçons et les hommes se déplacent avec leur bétail vers un camp, où ils apprennent notamment les techniques traditionnelles d'élevage. L'élément, inscrit en 2025, est partagé par le Tchad et le Cameroun.
- **Explanation EN:** According to UNESCO, the Guruna is an annual retreat of the Massa. Young boys and men move with their cattle to a camp, where they learn, among other things, traditional herding techniques. The element, inscribed in 2025, is shared by Chad and Cameroon.
- **Fait complémentaire FR :** La communauté massa vit des deux côtés de la rivière Logone, au Tchad et au Cameroun.
- **Additional fact EN:** The Massa community lives on both sides of the Logone River, in Chad and Cameroon.
- **Source :** UNESCO PCI, dossier 02260, https://ich.unesco.org/fr/RL/guruna-pratique-des-retraites-pastorale-socioculturelle-et-artistique-autour-du-betail-chez-les-massa-02260.
  - Titre : « … autour du bétail chez les Massa ».
  - Description : « … les jeunes garçons et les hommes se déplacent avec leur bétail vers un camp… » ; « … des deux côtés de la rivière Logone au Tchad et au Cameroun ».
- **Réserves :**
  - L'élément est multinational (Tchad) : le texte ne le présente pas comme exclusivement camerounais.
  - « La pêche » est un distracteur plausible pour une population riveraine du Logone. Il est faux pour le Guruna d'après la source.
- **Statut :** brouillon IA — non validé

## D04 — Mvet Oyeng

- **Identifiant :** `c01-pilote-mvet-oyeng-ekang` · `music` · moyenne
- **FR :** Le Mvet Oyeng, art musical inscrit en 2025 au patrimoine culturel immatériel de l'humanité, est une tradition de quelle communauté ?
  - A. Bakweri
  - B. Haoussa
  - C. Toupouri
  - D. Ekang ✅
- **EN:** The Mvet Oyeng, a musical art inscribed in 2025 as Intangible Cultural Heritage of Humanity, is a tradition of which community?
  - A. Bakweri
  - B. Hausa
  - C. Tupuri
  - D. Ekang ✅
- **Explication FR :** Selon l'UNESCO, le Mvet Oyeng est une tradition pratiquée par la communauté ekang. Il consiste à chanter des récits épiques, accompagnés de danses et d'un instrument à cordes traditionnel. L'élément est partagé par le Gabon, le Cameroun et le Congo.
- **Explanation EN:** According to UNESCO, the Mvet Oyeng is a tradition practised by the Ekang community. It consists of singing epic tales, accompanied by dances and a traditional stringed instrument. The element is shared by Gabon, Cameroon and the Congo.
- **Fait complémentaire FR :** Le terme « Mvet Oyeng » désigne à la fois les récits, le conteur, l'instrument et le musicien.
- **Additional fact EN:** The term "Mvet Oyeng" refers to the tales, the storyteller, the instrument and the musician alike.
- **Source :** UNESCO PCI, dossier 02253, https://ich.unesco.org/fr/RL/mvet-oyeng-art-musical-pratiques-et-savoir-faire-associes-a-la-communaute-ekang-02253 : « Le Mvet Oyeng est une tradition culturelle pratiquée par la communauté Ekang. » ; « Le terme « Mvet Oyeng » désigne à la fois les récits, le conteur, l'instrument et le musicien. »
- **Réserves :** l'élément est multinational (Gabon, Congo).
- **Statut :** brouillon IA — non validé

## D05 — Achu

- **Identifiant :** `c01-pilote-achu-taro` · `culture` · facile · `validAsOf` : 2026-12-10
- **FR :** L'achu, plat inscrit en 2026 au patrimoine culturel immatériel de l'humanité, est préparé à base de quel aliment ?
  - A. Le manioc
  - B. Le maïs
  - C. L'igname
  - D. Le taro ✅
- **EN:** Achu, a dish inscribed in 2026 as Intangible Cultural Heritage of Humanity, is made mainly from which food?
  - A. Cassava
  - B. Maize
  - C. Yam
  - D. Taro ✅
- **Explication FR :** Selon l'UNESCO, l'achu est un plat à base de purée de taro et de soupe. Il a été inscrit en 2026 sur la Liste représentative du patrimoine culturel immatériel de l'humanité.
- **Explanation EN:** According to UNESCO, achu is a dish made of mashed taro and soup. It was inscribed in 2026 on the Representative List of the Intangible Cultural Heritage of Humanity.
- **Fait complémentaire FR :** La pâte d'achu est servie sur des feuilles de bananier vertes ou dans des assiettes.
- **Additional fact EN:** Achu paste is served on green banana leaves or on plates.
- **Source :** UNESCO PCI, dossier 02428, https://ich.unesco.org/fr/RL/l-achu-une-expression-de-l-art-culinaire-traditionnel-du-cameroun-02428 : « L'achu est un plat à base de purée de taro et de soupe. » ; « Inscrit en 2026 (21.COM) ».
- **Réserves (correction D05) :**
  - **Le statut est clair** : l'inscription en 2026 figure sur la fiche de l'élément et sur la page du Cameroun (« 2026 : L'achu… (RL) »). Il n'y a pas d'incertitude sur l'inscription.
  - La page de la décision elle-même (lien « Décision » de la fiche) n'a pas été lue.
  - J'ai volontairement écarté la banane des distracteurs : la fiche indique que « le taro et la banane bouillis sont pilés », ce qui aurait rendu la réponse contestable.
- **Statut :** brouillon IA — non validé

## D06 — Ratification de la convention sur le patrimoine immatériel

- **Identifiant :** `c01-pilote-convention-pci-2012` · `culture` · difficile
- **FR :** À quelle date le Cameroun a-t-il ratifié la Convention de l'UNESCO pour la sauvegarde du patrimoine culturel immatériel ?
  - A. 7 décembre 1982
  - B. 16 octobre 2012 ✅
  - C. 18 janvier 1996
  - D. 16 octobre 2018
- **EN:** On what date did Cameroon ratify the UNESCO Convention for the Safeguarding of the Intangible Cultural Heritage?
  - A. 7 December 1982
  - B. 16 October 2012 ✅
  - C. 18 January 1996
  - D. 16 October 2018
- **Explication FR :** Selon l'UNESCO, le Cameroun a ratifié la Convention pour la sauvegarde du patrimoine culturel immatériel le 16 octobre 2012. Il ne faut pas la confondre avec la Convention du patrimoine mondial, que le Cameroun a ratifiée en 1982.
- **Explanation EN:** According to UNESCO, Cameroon ratified the Convention for the Safeguarding of the Intangible Cultural Heritage on 16 October 2012. It should not be confused with the World Heritage Convention, which Cameroon ratified in 1982.
- **Fait complémentaire FR :** Au 10 décembre 2026, cinq éléments camerounais sont inscrits au titre de cette convention.
- **Additional fact EN:** As of 10 December 2026, five Cameroonian elements are inscribed under this convention.
- **Source :** UNESCO PCI, page du Cameroun, https://ich.unesco.org/fr/etat/cameroun-CM, « Références clefs » : « Ratification de la Convention le 16 octobre 2012 » ; « 5 éléments inscrits ».
- **Réserves :**
  - Les distracteurs sont choisis pour leur valeur pédagogique :
    - 7 décembre 1982 est la ratification de la Convention du patrimoine mondial (fait écarté du dossier, § 7 ; question IA `unesco-cm-ratification-annee`) ;
    - 18 janvier 1996 est la date de la loi constitutionnelle n° 96/06.
  - Le chiffre de cinq éléments évolue : `validAsOf` est obligatoire.
- **Statut :** brouillon IA — non validé

## E01 — Waza, réserve de biosphère

- **Identifiant :** `c01-pilote-waza-biosphere-1979` · `environment` · moyenne
- **FR :** En quelle année Waza a-t-elle été désignée réserve de biosphère par l'UNESCO ?
  - A. 1968
  - B. 1979 ✅
  - C. 1981
  - D. 1992
- **EN:** In which year was Waza designated a UNESCO biosphere reserve?
  - A. 1968
  - B. 1979 ✅
  - C. 1981
  - D. 1992
- **Explication FR :** Selon l'UNESCO, la réserve de biosphère de Waza a été désignée en 1979. Elle se trouve dans la dépression du Tchad, dans l'extrême nord du Cameroun.
- **Explanation EN:** According to UNESCO, the Waza Biosphere Reserve was designated in 1979. It lies in the Chad depression, in the far north of Cameroon.
- **Fait complémentaire FR :** Les plaines d'inondation du Yaéré sont essentielles à la capacité d'accueil de la région de Waza.
- **Additional fact EN:** The Yaéré floodplains are vital to the carrying capacity of the Waza area.
- **Source :** UNESCO MAB, https://www.unesco.org/en/mab/waza : « Year of nomination 1979 » ; « The Waza Biosphere Reserve is located in the Chad depression in the extreme north of Cameroon. » ; « the Yaéré floodplains with perennial grasses are vital to the carrying capacity of the Waza region ».
- **Réserves :**
  - Le distracteur 1981 est l'année de désignation de la Bénoué et du Dja : c'est volontaire.
  - Proximité avec la question IA `unesco-cm-liste-indicative-waza` (liste indicative du patrimoine mondial) : autre programme de l'UNESCO.
- **Statut :** brouillon IA — non validé

## E02 — Bénoué, réserve de biosphère

- **Identifiant :** `c01-pilote-benoue-adamaoua` · `environment` · moyenne
- **FR :** Au pied de quel plateau se trouve la réserve de biosphère de la Bénoué ?
  - A. Le plateau bamiléké
  - B. Le plateau sud-camerounais
  - C. Le plateau de l'Adamaoua ✅
  - D. Le plateau de Jos
- **EN:** At the foot of which plateau does the Bénoué Biosphere Reserve lie?
  - A. The Bamileke plateau
  - B. The South Cameroon plateau
  - C. The Adamawa plateau ✅
  - D. The Jos plateau
- **Explication FR :** Selon l'UNESCO, la réserve de biosphère de la Bénoué se trouve dans la plaine de la Bénoué, au pied du plateau de l'Adamaoua, dans le nord du Cameroun. Elle a été désignée en 1981.
- **Explanation EN:** According to UNESCO, the Bénoué Biosphere Reserve lies on the Bénoué river plain, at the foot of the Adamawa plateau in northern Cameroon. It was designated in 1981.
- **Fait complémentaire FR :** Le point culminant de la zone est le mont Garoua, à 1 100 mètres d'altitude.
- **Additional fact EN:** The highest point in the area is Mount Garoua, at 1,100 metres.
- **Source :** UNESCO MAB, https://www.unesco.org/en/mab/benoue : « The Benoué Biosphere Reserve is located on the Benoué river plain, at the foot of the Adamaoua plateau in northern Cameroon. » ; « Year of nomination 1981 » ; « The highest peak in the area is Mount Garoua, with an elevation of 1,100 metres above sea level. »
- **Réserves :**
  - Le plateau de Jos se trouve au Nigéria : c'est un distracteur extérieur au Cameroun.
  - « Adamawa » est la graphie anglaise usuelle ; la source anglaise écrit « Adamaoua ».
- **Statut :** brouillon IA — non validé

## E03 — Doumba-Rey, réserve de biosphère

- **Identifiant :** `c01-pilote-doumba-rey-regions` · `environment` · moyenne
- **FR :** Entre quelles régions se trouve la réserve de biosphère de Doumba-Rey ?
  - A. Adamaoua et Est
  - B. Nord et Extrême-Nord
  - C. Centre et Est
  - D. Nord et Adamaoua ✅
- **EN:** Between which regions does the Doumba-Rey Biosphere Reserve lie?
  - A. Adamawa and East
  - B. North and Far North
  - C. Centre and East
  - D. North and Adamawa ✅
- **Explication FR :** Selon l'UNESCO, la réserve de biosphère de Doumba-Rey, désignée en 2022, est à cheval sur les régions du Nord et de l'Adamaoua, dans une zone de transition entre savanes et forêts.
- **Explanation EN:** According to UNESCO, the Doumba-Rey Biosphere Reserve, designated in 2022, straddles the North and Adamawa regions, in a transition zone between savannahs and forests.
- **Fait complémentaire FR :** Doumba-Rey est la quatrième réserve de biosphère désignée au Cameroun.
- **Additional fact EN:** Doumba-Rey is the fourth biosphere reserve to be designated in Cameroon.
- **Source :** UNESCO MAB, https://www.unesco.org/en/mab/doumba-rey : « … straddling the boundaries of the North and Adamaoua regions… » ; « The fourth biosphere reserve to be designated in Cameroon… » ; « Year of nomination 2022 ».
- **Réserves :** « quatrième » décrit l'ordre de désignation ; ce n'est pas le nombre actuel de réserves, qui est d'au moins six en 2026.
- **Statut :** brouillon IA — non validé

## E04 — Korup

- **Identifiant :** `c01-pilote-korup-anciennete` · `environment` · région SW · facile
- **FR :** Selon l'UNESCO, quel âge a la forêt de Korup, dans la région du Sud-Ouest ?
  - A. Environ 10 000 ans
  - B. Environ 500 000 ans
  - C. Plus de 60 millions d'années ✅
  - D. Environ 2 millions d'années
- **EN:** According to UNESCO, how old is the Korup rainforest in the South-West Region?
  - A. About 10,000 years
  - B. About 500,000 years
  - C. Over 60 million years ✅
  - D. About 2 million years
- **Explication FR :** Selon l'UNESCO, la forêt de Korup est l'une des plus anciennes forêts tropicales d'Afrique : elle a plus de 60 millions d'années. Elle est devenue réserve de biosphère en 2023.
- **Explanation EN:** According to UNESCO, the Korup rainforest is one of Africa's oldest rainforests: it is over 60 million years old. It became a biosphere reserve in 2023.
- **Fait complémentaire FR :** La réserve de Korup est écologiquement liée au parc national de Cross River, au Nigéria.
- **Additional fact EN:** The Korup reserve is ecologically linked to Cross River National Park in Nigeria.
- **Source :** UNESCO MAB, https://www.unesco.org/en/mab/korup-rainforest : « Korup Rainforest Biosphere Reserve lies in Cameroon's south-west region… and is ecologically linked to Nigeria's Cross River National Park. It is one of Africa's oldest rainforests, over 60 million years old… » ; « Year of nomination 2023 ».
- **Réserves :**
  - La source donne une borne inférieure (« over »). La bonne réponse le reprend (« plus de »), et aucun distracteur ne dépasse 60 millions d'années.
  - Proximité avec la question IA `unesco-cm-crikot` (Korup sur la liste indicative du patrimoine mondial).
- **Statut :** brouillon IA — non validé

## E05 — Takamanda–Cross River Gorilla

- **Identifiant :** `c01-pilote-takamanda-gorille` · `environment` · facile · `validAsOf` : 2026-12-10
- **FR :** Une réserve de biosphère désignée en 2026, à cheval sur la frontière entre le Cameroun et le Nigéria, abrite environ un tiers de la population mondiale de quel grand singe ?
  - A. Le gorille de montagne
  - B. Le bonobo
  - C. Le gorille des plaines de l'Est
  - D. Le gorille de la Cross River ✅
- **EN:** A biosphere reserve designated in 2026, straddling the Cameroon–Nigeria border, is home to about one third of the world population of which great ape?
  - A. Mountain gorilla
  - B. Bonobo
  - C. Eastern lowland gorilla
  - D. Cross River gorilla ✅
- **Explication FR :** Selon l'UNESCO, la réserve de biosphère Takamanda–Cross River Gorilla, désignée en 2026 à cheval sur la frontière entre le Cameroun et le Nigéria, abrite environ un tiers de la population mondiale du gorille de la Cross River.
- **Explanation EN:** According to UNESCO, the Takamanda–Cross River Gorilla Biosphere Reserve, designated in 2026 and straddling the Cameroon–Nigeria border, shelters about one third of the entire world population of the Cross River gorilla.
- **Fait complémentaire FR :** La réserve abrite aussi le drill, le chimpanzé du Nigéria-Cameroun et des éléphants de forêt.
- **Additional fact EN:** The reserve is also home to the drill, the Nigeria-Cameroon chimpanzee and forest elephants.
- **Source :** UNESCO MAB, https://www.unesco.org/en/mab/takamanda-cross-river-gorilla : « Straddling the Cameroon–Nigeria border… » ; « Year of nomination 2026 » ; « … shelters approximately one-third of the entire global population of the Cross River gorilla… » ; « The biosphere reserve also harbours the endangered drill monkey and Nigeria-Cameroon chimpanzee, forest elephants… »
- **Réserves (correction E05) :**
  - **Année de désignation 2026 : confirmée** (« Year of nomination 2026 », relu le 10/12/2026).
  - **Caractère transfrontalier : confirmé** par la phrase « Straddling the Cameroon–Nigeria border » de la page.
  - L'énoncé ne nomme pas la réserve : son nom contient la réponse.
  - J'ai écarté le chimpanzé des distracteurs : il est présent dans la réserve, et sa part de la population mondiale n'est pas indiquée, ce qui aurait pu rendre la question contestable.
  - Proportion et désignation récentes : `validAsOf` est obligatoire.
- **Statut :** brouillon IA — non validé

## F01 — Lac Barombi Mbo, site Ramsar

- **Identifiant :** `c01-pilote-barombi-mbo-ramsar` · `geography` · facile
- **FR :** En quelle année le lac de cratère Barombi Mbo a-t-il été désigné zone humide d'importance internationale (site Ramsar) ?
  - A. 1996
  - B. 2006 ✅
  - C. 2010
  - D. 2016
- **EN:** In which year was Lake Barombi Mbo, a crater lake, designated a Wetland of International Importance (Ramsar Site)?
  - A. 1996
  - B. 2006 ✅
  - C. 2010
  - D. 2016
- **Explication FR :** Selon la base officielle des sites Ramsar, le lac de cratère Barombi Mbo a été désigné le 8 octobre 2006 (site n° 1643).
- **Explanation EN:** According to the official Ramsar Sites database, Barombi Mbo Crater Lake was designated on 8 October 2006 (site no. 1643).
- **Fait complémentaire FR :** Le site couvre 415 hectares.
- **Additional fact EN:** The site covers 415 hectares.
- **Source :** Ramsar Sites Information Service, https://rsis.ramsar.org/?q=Cameroon (vue en liste, relue le 10/12/2026) : « BAROMBI MBO CRATER LAKE — Cameroon — Designation date 08-10-2006 — Site number 1643 — 415 ha ».
- **Réserves (correction F01 à F03) :**
  - Seules la date, le numéro et la superficie de la liste officielle sont utilisés.
  - La fiche détaillée du site (RIS) n'a pas été lue : aucune donnée géographique ou biologique n'est donc avancée, ni la région.
  - Le format « année » évite une question sur le nom du lac, dont l'unicité ne peut pas être garantie : la liste complète des sites camerounais n'a pas été lue.
- **Statut :** brouillon IA — non validé

## F02 — Estuaire du Rio del Rey, site Ramsar

- **Identifiant :** `c01-pilote-rio-del-rey-ramsar` · `geography` · moyenne
- **FR :** En quelle année l'estuaire du Rio del Rey a-t-il été désigné site Ramsar ?
  - A. 2002
  - B. 2006
  - C. 2010 ✅
  - D. 2014
- **EN:** In which year was the Rio del Rey estuary designated a Ramsar Site?
  - A. 2002
  - B. 2006
  - C. 2010 ✅
  - D. 2014
- **Explication FR :** Selon la base officielle des sites Ramsar, l'estuaire du Rio del Rey a été désigné zone humide d'importance internationale le 20 mai 2010 (site n° 1908).
- **Explanation EN:** According to the official Ramsar Sites database, the Rio del Rey estuary was designated a Wetland of International Importance on 20 May 2010 (site no. 1908).
- **Fait complémentaire FR :** Le site couvre 165 000 hectares.
- **Additional fact EN:** The site covers 165,000 hectares.
- **Source :** RSIS, même liste : « ESTUAIRE DU RIO DEL REY — Cameroon — Designation date 20-05-2010 — Site number 1908 — 165000 ha ».
- **Réserves :** mêmes limites que F01.
- **Statut :** brouillon IA — non validé

## F03 — Partie camerounaise du fleuve Ntem, site Ramsar

- **Identifiant :** `c01-pilote-ntem-ramsar` · `environment` · moyenne
- **FR :** En quelle année la partie camerounaise du fleuve Ntem a-t-elle été désignée site Ramsar ?
  - A. 2004
  - B. 2008
  - C. 2012 ✅
  - D. 2016
- **EN:** In which year was the Cameroonian part of the Ntem River designated a Ramsar Site?
  - A. 2004
  - B. 2008
  - C. 2012 ✅
  - D. 2016
- **Explication FR :** Selon la base officielle des sites Ramsar, la partie camerounaise du fleuve Ntem a été désignée zone humide d'importance internationale le 5 juin 2012 (site n° 2067).
- **Explanation EN:** According to the official Ramsar Sites database, the Cameroonian part of the Ntem River was designated a Wetland of International Importance on 5 June 2012 (site no. 2067).
- **Fait complémentaire FR :** Le site couvre 39 848 hectares.
- **Additional fact EN:** The site covers 39,848 hectares.
- **Source :** RSIS, même liste : « PARTIE CAMEROUNAISE DU FLEUVE NTEM — Cameroon — Designation date 05-06-2012 — Site number 2067 — 39848 ha ».
- **Réserves :**
  - Mêmes limites que F01.
  - « Ntem » apparaît aussi dans le pilote IA, mais comme nom de département (Vallée-du-Ntem) : ce n'est pas le même fait.
- **Statut :** brouillon IA — non validé

---

## Contrôle de l'ensemble (10/12/2026)

| Critère | Résultat |
|---|---|
| 1. Exactitude factuelle | Chaque bonne réponse, explication et fait complémentaire repose sur une citation relue le 10/12/2026, sauf les réserves signalées : B01 (termes anglais), C02 (traduction anglaise du nom, « pierre sèche »), D05 (page de décision non lue) |
| 2. Unicité de la bonne réponse | Vérifiée pour chaque fiche. Trois reformulations l'ont garantie : C05 (question inversée), E05 (réserve non nommée) et F01 à F03 (format « année ») |
| 3. Crédibilité des propositions | Distracteurs de même nature que la réponse ; plusieurs sont pédagogiques (1987 en C04, 1981 en E01, 1982 en D06) |
| 4. Indices involontaires | Aucun énoncé ne contient sa réponse. C05 et E05 ont été reformulés pour cela. Les explications de C01 et C02 ne se donnent pas mutuellement la réponse |
| 5. Explications | Elles reprennent la source et signalent la confusion à éviter quand il y en a une (B01, B02, C04, D06) |
| 6. Faits complémentaires | Tous tirés de la même source que le fait principal. C06 recoupe en partie son explication |
| 7. Traduction anglaise | Fidèle au français. À contrôler par un relecteur bilingue : B01 (titres des préfets et sous-préfets), C02 (sens du nom), D01 (Bamoun/Bamum) |
| 8. Références | Chaque fiche donne l'organisme, l'adresse exacte, la section et la citation |
| 9. Doublons exacts | Aucun, par rapport aux 126 questions existantes |
| 10. Rapprochements | C01 (`unesco-cm-diy-gid-biy-massif`), C04 (`unesco-cm-dja-annee`), C06 (`unesco-cm-sangha-annee`), D06 (`unesco-cm-ratification-annee`), E01 (`unesco-cm-liste-indicative-waza`), E04 (`unesco-cm-crikot`), F03 (département Vallée-du-Ntem) |

**Faiblesse connue :** trois questions de même format (« en quelle année… site Ramsar ») se suivent, F01 à F03. Ce choix est imposé par les limites de la source Ramsar. Il est à reconsidérer si une fiche détaillée (RIS) est lue plus tard.
