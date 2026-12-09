# Fiche de faits vérifiés — organisation territoriale (pour auteurs humains)

Document de travail tiré du lot pilote `content/questions/ia/pilotes/pilote-minat-regions-2026-12.json` (qui reste inchangé, non importé).

Cette fiche ne contient **que des faits et leurs sources** : aucun énoncé, aucune option, aucune explication rédigés par l'IA. L'auteur humain écrit ses propres questions à partir de ces faits (voir la méthode en fin de document).

Sources (registre `content/sources/registry.json`) :

- `minat-ad` … `minat-sw` : pages « Carte des régions » du MINAT, lues le 08/12/2026 ;
- `decret-2008-376` : décret n° 2008/376 du 12/11/2008 portant organisation administrative, copie hébergée par le PSSFP, lue le 08/12/2026 (reproduction à confronter au Journal officiel).

Statuts :

- **C2** : confirmé par les deux sources ;
- **M** : MINAT seul, à recouper avant validation ;
- **X** : contradiction, ne pas utiliser.

## 1. Régions et chefs-lieux (C2)

Sources : décret, art. 5 à 14 ; page MINAT de chaque région.

| Région | Code | Chef-lieu | Arrondissements (M, au 08/12/2026) |
|---|---|---|---|
| Adamaoua | AD | Ngaoundéré | 21 |
| Centre | CE | Yaoundé | 70 |
| Est | ES | Bertoua | 33 |
| Extrême-Nord | EN | Maroua | 47 |
| Littoral | LT | Douala | 34 |
| Nord | NO | Garoua | 21 |
| Nord-Ouest | NW | Bamenda | 34 |
| Ouest | OU | Bafoussam | 39 |
| Sud | SU | Ebolowa | 29 |
| Sud-Ouest | SW | Buea | 31 |

## 2. Départements et chefs-lieux

Le rattachement d'un département à sa région est **C2**, sauf mention contraire. Le chef-lieu de département est **M** : le décret de 2008 ne les donne pas (art. 16 : chefs-lieux existants maintenus), il faudra donc le texte de création de chaque département.

| Région | Département — chef-lieu (M) |
|---|---|
| Adamaoua | Djérem — Tibati ; Mayo-Banyo — Banyo ; Mbéré — Meiganga ; Vina — Ngaoundéré ; Faro-et-Déo — **X** (MINAT : Kontcha ; catalogue : Tignère) |
| Centre | Haute-Sanaga — Nanga-Eboko ; Lekié — Monatélé ; Mbam-et-Inoubou — Bafia ; Mbam-et-Kim — Ntui ; Mefou-et-Afamba — Mfou ; Mefou-et-Akono — Ngoumou ; Mfoundi — Yaoundé ; Nyong-et-Kellé — Eseka ; Nyong-et-Mfoumou — Akonolinga ; Nyong-et-So'o — Mbalmayo |
| Est | Boumba-et-Ngoko — Yokadouma ; Haut-Nyong — Abong-Mbang ; Kadey — Batouri ; Lom-et-Djerem — Bertoua |
| Extrême-Nord | Diamaré — Maroua ; Logone-et-Chari — Kousseri ; Mayo-Danay — Yagoua ; Mayo-Kani — Kaélé ; Mayo-Sava — Mora ; Mayo-Tsanaga — Mokolo |
| Littoral | Moungo — Nkongsamba ; Nkam — Yabassi ; Sanaga-Maritime — Edéa ; Wouri — Douala |
| Nord | Bénoué — Garoua ; Faro — Poli ; Mayo-Louti — Guider ; Mayo-Rey — Tcholliré |
| Nord-Ouest | Boyo — Fundong ; Bui — Kumbo ; Donga-Mantung — Nkambé ; Menchum — Wum (rattachement **M** : absent de la copie du décret ; non vérifié tant qu'il n'est pas recoupé) ; Mezam — Bamenda ; Momo — Mbengwi ; Ngok-Ketunjia — Ndop |
| Ouest | Bamboutos, Haut-Nkam, Hauts-Plateaux, Koung-Khi, Menoua, Mifi, Ndé, Noun — chefs-lieux non donnés par les deux sources |
| Sud | Dja-et-Lobo — Sangmélima ; Mvila — Ebolowa ; Océan — Kribi ; Vallée-du-Ntem — Ambam |
| Sud-Ouest | Fako — Limbé ; Kupe Muanenguba — Bangem ; Lebialem — Menji ; Manyu — Mamfe ; Meme — Kumba ; Ndian — Mundemba |

**Graphie des noms.** La forme retenue dans les tableaux ci-dessus est celle de la page MINAT de la région, qui seule donne les chefs-lieux de département. Variantes relevées le 09/12/2026, à conserver pour la traçabilité :

| Forme retenue (MINAT) | Variante d'une autre source | Source de la variante |
|---|---|---|
| Kupe Muanenguba | Koupe Manengouba | `decret-2008-376` (art. 14) |
| Ngok-Ketunjia | Ngo-Ketunjia | `decret-2008-376` (art. 11) |
| Nyong-et-Kelle | Nyong et Kellé | `decret-2008-376` (art. 6) ; le tableau ci-dessus garde la forme accentuée « Nyong-et-Kellé » |
| Eseka | — | MINAT seul (le décret ne donne pas les chefs-lieux) |
| Edéa | Édéa | même page MINAT (`minat-lt`), les deux graphies y figurent |

Une question ne doit pas porter sur la graphie elle-même. En cas de divergence, l'auteur écrit la forme retenue et signale la variante dans `reviewNote`.

**Mayo-Kani : ne pas le rattacher au Nord.** La page MINAT du Nord le liste aussi, à tort : le décret le place à l'Extrême-Nord (art. 8). La région du Nord compte 4 départements selon le décret (art. 10).

## 3. Autres faits relevés sur les pages MINAT (M)

| Région | Fait | Réserve |
|---|---|---|
| Ouest | « La Région de l'Ouest est la plus petite en superficie » | Ne pas citer la superficie de l'en-tête (erronée) |
| Centre | « Deuxième région du pays par son étendue » ; limitrophe de cinq autres régions | Superficie double (68 926 / 68 953 km²) : X |
| Adamaoua | Limitrophe de la République centrafricaine et du Nigéria | — |
| Sud | Frontalière de la Guinée équatoriale, du Gabon et du Congo ; province créée en 1983, région depuis la réforme de 2008 | Recouper par le décret de 1983 |
| Est | Barrage de Lom-Pangar, travaux achevés en juin 2017 ; Communauté urbaine de Bertoua en 2008 | Lom-Pangar est aussi cité par le MINEE (minee.cm) : à recouper. Bertoua : phrase ambiguë, décret à trouver |
| Nord | Barrage de Lagdo cité | Localisation à confirmer |
| Nord-Ouest | Assemblée régionale de 90 conseillers ; colonisation allemande 1884, condominium 1916, administration britannique dès 1919, Cameroun en 1961 | Recouper par la loi sur le statut spécial et des sources historiques |
| Sud-Ouest | Mont Cameroun « encore en activité » ; même chronologie 1884 / 1916 / 1961 | — |
| Plusieurs | Densités : Littoral 166, Ouest 123, Nord-Ouest 97, Extrême-Nord 91, Adamaoua 17, Sud 20, Nord 26, Est 8,3 hab./km² | Sans année : recouper par l'INS ou le BUCREP |

À ne pas utiliser (**X**) : toutes les superficies et populations contradictoires, le nombre de départements affiché pour le Nord et l'Adamaoua, la ligne Mayo-Kani de la page du Nord.

## 4. Méthode pour l'auteur humain

1. **Choisir des faits C2**, ou des faits M après les avoir recoupés soi-même avec une seconde source ajoutée au registre.
2. **Écrire seul l'énoncé, les 4 options, l'explication et le fait complémentaire**, en français et en anglais, sans partir du texte du lot pilote IA. Ne copier ni reformuler une question du pilote : la fiche ne donne volontairement que les faits.
3. **Créer un nouveau lot** dans `content/questions/humain/brouillons/`, avec :
   - une clé de lot nouvelle (par exemple `organisation-territoriale-<auteur>-<date>`) et des clés d'items nouvelles, jamais `pilote-*` ;
   - `"origin": "human"` **dès la création** ;
   - dans `notes`, le nom de l'auteur, la mention « rédigé à partir de la fiche de faits vérifiés » et l'attestation « Textes rédigés sans IA. »

   Une question écrite ou reformulée par l'IA garde l'origine `ai_generated`. La déclarer `human` contournerait la règle de publication : c'est interdit.
4. **Citer pour chaque question** la clé de registre et l'emplacement précis : article du décret, ou tableau de la page MINAT.
5. **Lancer les contrôles existants** : `validateLibrary`, puis l'aperçu de `admin_import_questions`.
6. **Faire relire par une autre personne** (vérification, puis validation), selon le circuit du back-office : vérification, avis du modérateur, validation, publication.
