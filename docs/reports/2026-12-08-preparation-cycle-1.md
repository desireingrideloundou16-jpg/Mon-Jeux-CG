# Préparation opérationnelle du cycle 1 (1 000 questions) — 8 décembre 2026

## Ce qui n'a pas été fait

- Aucune modification de `content_targets` ni du périmètre V1.0.
- Aucune migration.
- Aucun import, publication ou suppression.
- Aucune question générée ni déclarée humaine.
- La Constitution n'a pas été téléchargée.
- Aucun commit.

## Fichiers créés

| Fichier | Contenu |
|---|---|
| `docs/editorial/cycle-1/tableau-couverture-cycle-1.xlsx` | Tableau croisé des 13 catégories avec les zones (national et 10 régions). Cinq blocs : objectif, rédigées, vérifiées, validées, publiées. Totaux et contrôles calculés automatiquement (voir ci-dessous) |
| `docs/editorial/cycle-1/compter-couverture.sql` | Requête en **lecture seule** qui compte les questions d'origine `human` d'un cycle par catégorie, zone et étape. Les brouillons IA sont exclus |
| `docs/editorial/cycle-1/dossiers-documentaires.md` | Un dossier par catégorie (13) et par région (10), plus un dossier national. Chacun donne les sources disponibles, les sujets prioritaires, les faits vérifiés avec leur statut (V, V2, L, X), les lacunes et les sujets à éviter |
| `docs/editorial/modeles/01-fiche-de-recherche.md` | Modèle de fiche de recherche, une par source lue |
| `docs/editorial/modeles/02-redaction-question.md` et `modele-lot.json` | Modèle de rédaction et modèle de lot. L'origine est déclarée dès la création ; en cas de doute, elle est `ai_generated` |
| `docs/editorial/modeles/03-verification-reponses.md` | Vérification des réponses par une personne autre que l'auteur |
| `docs/editorial/modeles/04-controle-des-sources.md` | Contrôle d'une source avant son entrée au registre |
| `docs/editorial/modeles/05-guide-traduction-fr-en.md` | Guide de traduction : terminologie administrative (Division, Subdivision…), noms de lieux, nombres et dates |
| `docs/editorial/modeles/06-grille-moderateur.md` | Grille de validation du modérateur, avec 12 critères bloquants |
| `docs/editorial/cycle-1/lot-01-dossier-auteur.md` | Dossier du premier lot humain (organisation territoriale et patrimoine mondial). Il contient les faits autorisés, leurs sources, les interdits et les consignes, mais **aucune question** |
| `docs/editorial/cycle-1/lot-01-feuille-de-temps.csv` | Feuille de temps par étape et par personne, pour mesurer le temps réel |

### Le tableau de couverture

**Contrôles automatiques :**

- chaque ligne doit égaler le quota de sa catégorie ;
- chaque colonne doit égaler le quota de sa zone (300 nationales, 70 par région) ;
- chaque étape doit rester inférieure ou égale à l'étape précédente, case par case ;
- « CONTRÔLE GÉNÉRAL » résume le tout.

**Répartition national / régions :** elle est **proposée** et modifiable dans les cellules jaunes. Les quotas eux-mêmes ne bougent pas.

- **Parts nationales plus fortes :** politique (36), sciences (40), histoire (33).
- **Parts nationales plus faibles :** tourisme (9) et géographie (19).

**Essai dans Excel**, sur une copie jetable :

- **Valeurs de départ :** totaux de 1 000, 300 et 70 ; tous les contrôles à « OK ».
- **Écarts introduits volontairement :** ils sont bien signalés (« ÉCART », « DÉPASSEMENT », « INCOHÉRENT », « À CORRIGER »).

### Vérifications faites

- **Requête de comptage :** exécutée sur une base de test jetable. Elle compte 0 question humaine, et les 26 brouillons IA en sont bien exclus.
- **Modèle de lot :** il passe `validateLibrary` et l'aperçu d'import sans erreur.

## Premières tâches de l'équipe éditoriale

1. **Valider la répartition national / régions** du tableau, ou l'ajuster dans les cellules jaunes.
2. **Nommer l'auteur, le vérificateur, le relecteur bilingue et le modérateur du lot 01**, et créer leurs comptes dans le back-office.
3. **Lancer le lot 01** avec le dossier de l'auteur et remplir la feuille de temps dès la première séance.
4. **Recouper les faits « MINAT seul »** utilisés : chefs-lieux de département, Assemblée régionale du Nord-Ouest.
5. **Confier à un documentaliste** l'identification de sources pour la musique, le cinéma, la culture et les arts : aucune source accessible au 08/12/2026.
6. **Obtenir le texte qui fixe le chef-lieu du Faro-et-Déo** et vérifier Menchum dans le Journal officiel.
7. **Décider de la récupération de la Constitution** (PDF de 23,46 Mo sur prc.cm), nécessaire pour les symboles de l'État et les institutions.
8. **À la clôture du lot 01 :** recalculer le calendrier avec les temps mesurés et préparer le lot 02 sur des catégories encore vides.

## Mise à jour du 09/12/2026 (corrections autorisées par le propriétaire)

- **Noms des catégories :** les documents éditoriaux et le tableau de couverture emploient les 13 noms officiels (Géographie, Histoire, Culture, Tourisme, Environnement, Sciences, Musique, Sport, Personnalités, Politique, Arts, Religion, Cinéma). Les libellés de la base, les clés techniques et les quotas ne changent pas ; la correspondance figure dans les dossiers documentaires.
- **Répartition national / régions (300 / 700) :** toujours une **proposition de travail**, non validée définitivement.
- **Lot 01 :** il ne vise plus « environ 100 questions ». L'estimation est **conditionnelle : 80 à 93 questions potentielles**, selon les vérifications documentaires et les décisions éditoriales. Le potentiel vérifié aujourd'hui est de 78 ou 79, avec les faits confirmés par deux sources ou tirés d'une source officielle primaire (décret 2008/376, page UNESCO), sans aucun fait venant du MINAT seul ; la borne de 80 est elle-même conditionnelle (deux faits MINAT à recouper). Les chefs-lieux de département, Menchum et les nombres d'arrondissements (MINAT seul) sont des pistes documentaires, non utilisables avant recoupement.
- **Origine `human` :** conditionnée à une rédaction et une traduction entièrement humaines, avec attestation « Textes rédigés sans IA. » dans le lot ; règles d'usage de l'IA ajoutées au dossier de l'auteur.
- **Dossiers de contenu :**
  - lots humains : `content/questions/humain/brouillons/`, puis `humain/en-relecture/`, puis `humain/relus/` ;
  - pilote IA : `content/questions/ia/pilotes/pilote-minat-regions-2026-12.json` (anciennement `content/questions/pilots/`) ;
  - fiche de faits : `content/questions/faits/faits-verifies-minat-regions-2026-12.md` (anciennement `content/questions/pilots/`) ;
  - inchangés : `content/questions/batches/` (deux lots IA) et `content/questions/yaounde.json`.
