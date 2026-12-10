# Cycle 1, lot 01 — dossier de travail de l'auteur

**Thème :** organisation territoriale et patrimoine mondial.

**Clé du lot :** `c01-l01-organisation-territoriale`.

**Origine :** `human`. Toutes les questions sont écrites par l'auteur.

Ce dossier ne contient **aucune question** : seulement des faits vérifiés, leurs sources et des consignes. Le lot pilote IA (`pilote-minat-regions-2026-12.json`) **ne doit pas être ouvert ni repris** par l'auteur.

## 1. Objectifs du lot

1. Produire environ 100 questions humaines, sourcées, bilingues, conformes aux modèles.
2. **Mesurer le temps réel** de chaque étape, de la recherche à la publication, avec la feuille de temps.
3. Éprouver le circuit complet du back-office : brouillon, vérification, validation, publication.

### Répartition demandée (compatible avec l'objectif du cycle)

| Catégorie | Zone | Questions | Objectif du cycle dans cette case | Faits disponibles |
|---|---|---|---|---|
| geography | Chacune des 10 régions | 6 par région, soit 60 | 9 ou 10 par région | Section 2.1 |
| politics | National | jusqu'à 15 | 36 | Section 2.2 |
| politics | Chacune des 10 régions | 1 par région, soit 10 | 2 ou 3 par région | Section 2.3 |
| tourism | National | 9 | 9 | Section 2.4 |
| environment | National | 6 | 18 | Section 2.4 |
| **Total** | | **≈ 100** | | |

**Faits en nombre insuffisant :** il ne faut pas compléter avec des faits non vérifiés. Le lot peut faire moins de 100 questions. Noter le manque dans la feuille de temps.

**Difficulté :** environ 30 faciles, 45 moyennes et 25 difficiles.

## 2. Faits vérifiés autorisés

Les sources sont au registre. L'auteur ouvre lui-même chaque source avant d'écrire.

### 2.1 Géographie régionale

Source : [fiche de faits vérifiés](../../../content/questions/pilots/faits-verifies-minat-regions-2026-12.md), sections 1 et 2.

- **Chefs-lieux de région :** les 10 sont V2 (`decret-2008-376`, art. 5 à 14, et `minat-*`).
- **Rattachement des départements à leur région :** V2, `decret-2008-376`. Exception : Menchum, V par le MINAT seul.
- **Chefs-lieux de département :** V par le MINAT seul (`minat-*`, tableau des départements).
  - Ils sont **utilisables avec prudence** : mettre `reviewNote` « chef-lieu à recouper ».
  - Ne retenir que les lignes où le chef-lieu est indiqué.
- **Faits régionaux particuliers :**
  - Ouest, plus petite région ;
  - Centre, deuxième par l'étendue et limitrophe de cinq régions ;
  - pays limitrophes de l'Adamaoua et du Sud ;
  - mont Cameroun « encore en activité » (Sud-Ouest).
- **Interdits :**
  - Faro-et-Déo (chef-lieu X) ;
  - Mayo-Kani rattaché au Nord ;
  - toute superficie ou population.

### 2.2 Politique nationale

Source : `decret-2008-376`, art. 1, 2, 4, 16, 20 et 21 ; `prc-constitution` (intitulé seulement).

- Trois niveaux de circonscriptions administratives : régions, départements, arrondissements (art. 1).
- Régions, départements et arrondissements sont créés par décret du Président de la République, qui en fixe la dénomination et les limites (art. 2).
- Le territoire national est subdivisé en dix régions (art. 4).
- Départements et arrondissements existants maintenus, avec leurs chefs-lieux (art. 16).
- Abrogation du décret n° 72/349 du 14 juillet 1972 portant organisation administrative de la République Unie du Cameroun (art. 20).
- Publication au Journal officiel en français et en anglais (art. 21).
- Date et lieu de signature : Yaoundé, 12 novembre 2008.
- Loi n° 96/06 du 18 janvier 1996 portant révision de la Constitution du 2 juin 1972 (`prc-constitution`).

**Attention aux doublons :** 3 brouillons IA existent déjà sur l'intitulé de la Constitution, et l'aperçu d'import bloque les doublons exacts. Écrire autrement, ou choisir un autre fait.

La copie du décret est une **reproduction** : mettre `reviewNote` « à confronter au Journal officiel ».

### 2.3 Politique régionale

Source : `minat-*`.

- Nombre d'arrondissements de chaque région : V, `validAsOf` 2026-12-08 obligatoire.
- Nord-Ouest : Assemblée régionale de 90 conseillers. V par le MINAT seul : à recouper par la loi sur le statut spécial avant validation, sinon ne pas l'utiliser.

### 2.4 Tourisme et environnement (national)

Source : `unesco-cm` (page État partie).

- Ratification de la Convention du patrimoine mondial : 7 décembre 1982.
- 3 biens inscrits : Réserve de faune du Dja (1987, naturel), Trinational de la Sangha (2012, naturel), Paysage culturel Diy-Gid-Biy des monts Mandara (2025, culturel).
- Liste indicative : 17 sites, 15 datés de 2018 et 2 de 2020 (Bimbia et ses sites associés ; Cross River-Korup-Takamanda).
- Intitulés des 17 sites : voir le registre et le rapport de stratégie, section 3.

**Interdits :**

- localiser un site indicatif dans une région ;
- décrire un site au-delà de son intitulé (fiches UNESCO non lues).

**Doublons :** 18 brouillons IA portent déjà sur ces faits. L'aperçu d'import signalera les similarités ; elles sont à examiner une par une.

## 3. Consignes de rédaction

1. **Recherche :** remplir une fiche de recherche ([modèle 1](../modeles/01-fiche-de-recherche.md)) par source ouverte.
2. **Rédaction :** suivre le [modèle 2](../modeles/02-redaction-question.md) et partir de [`modele-lot.json`](../modeles/modele-lot.json).
   - Enregistrer le lot dans `content/questions/pilots/c01-l01-organisation-territoriale.json`, et **pas** dans `batches/`.
   - Mettre `"origin": "human"` dès la création. Toute aide d'une IA sur le texte rend l'origine `ai_generated`.
3. **Traduction :** l'auteur écrit l'anglais selon le [guide de traduction (modèle 5)](../modeles/05-guide-traduction-fr-en.md). Un relecteur bilingue différent le relit.
4. **Contrôles automatiques :** `validateLibrary`, puis l'aperçu d'import (`admin_import_questions` en `dry_run`), sur une base locale ou de test.
5. **Vérification :** une autre personne remplit le [modèle 3](../modeles/03-verification-reponses.md) et le [modèle 4](../modeles/04-controle-des-sources.md).
6. **Import et validation :**
   - l'import en brouillon est décidé par l'administrateur ;
   - le modérateur applique la [grille (modèle 6)](../modeles/06-grille-moderateur.md) ;
   - l'administrateur valide et publie ;
   - **rien n'est importé ni publié automatiquement.**
7. **Suivi :** reporter les comptes dans [tableau-couverture-cycle-1.xlsx](tableau-couverture-cycle-1.xlsx), à l'aide de [compter-couverture.sql](compter-couverture.sql).

## 4. Mesure du temps

Remplir [lot-01-feuille-de-temps.csv](lot-01-feuille-de-temps.csv) : une ligne par séance de travail et par personne.

**Résultats attendus à la clôture :**

- minutes par question pour chaque étape ;
- taux de questions renvoyées en correction ;
- taux de rejet ;
- délai total entre la première recherche et la publication.

Ces chiffres remplaceront l'estimation actuelle (14 à 26 h par lot) dans le calendrier du plan de production.
