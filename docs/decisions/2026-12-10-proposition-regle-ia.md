# Décision — Publication de questions rédigées par IA après contrôle humain

- **Date :** 10 décembre 2026
- **Rédigée par :** Claude (chef de projet IA), à la demande du porteur du projet
- **Décideur :** porteur du projet
- **Statut :** **ADOPTÉE le 10/12/2026, option B** (mode solo pendant la bêta fermée). Mise en œuvre locale et testée (§ 7) ; **non appliquée** à un projet Supabase distant.
- **Remplace :** le § « Origine » du [modèle 2](../editorial/modeles/02-redaction-question.md) et le critère 1 de la [grille du modérateur](../editorial/modeles/06-grille-moderateur.md) (cahier des charges § 6.7)

## 1. Pourquoi changer

**Règle actuelle.** Un texte écrit, reformulé, traduit ou corrigé par une IA reçoit l'origine `ai_generated`. Une question de cette origine n'est **jamais** validée ni publiée. Cette règle est appliquée à la fois dans les documents et dans la base de données.

**Situation au 10/12/2026.**

- Le projet n'a pas d'auteur humain. ChatGPT n'intervient plus, et Claude est le seul rédacteur disponible.
- **Les 147 questions existantes sont toutes d'origine `ai_generated`** :
  - 100 dans le pilote MINAT ;
  - 18 dans le lot UNESCO ;
  - 3 dans le lot Constitution ;
  - 5 dans Yaoundé ;
  - 21 dans les brouillons du lot pilote.
- Avec la règle actuelle, le jeu ne peut publier **aucune** question tant qu'une personne n'écrit pas tout à la main.

**Ce qui fait la qualité.** Le risque réel n'est pas l'outil qui écrit, mais un fait faux, une source inventée ou une traduction infidèle. Ces trois risques sont couverts par une vérification humaine contre la source, quelle que soit la façon dont le texte a été produit.

## 2. Règle proposée

### 2.1 Ce qui ne change pas

- **L'origine reste vraie et définitive.** Une question écrite par une IA garde l'origine `ai_generated`. La déclarer `human` reste interdit.
- **Une IA n'est jamais une source.** Chaque fait doit être retrouvé dans une source officielle ou fiable, avec un emplacement précis.
- **Une IA ne vaut jamais contrôle.** Les vérifications de Claude ne remplacent aucun avis humain. Claude ne peut ni relire, ni vérifier, ni valider, ni publier dans le back-office.
- **Le circuit reste le même :** brouillon → en vérification → validée → publiée.
- **Les avis obligatoires restent les mêmes :** un avis factuel et un avis bilingue favorables, sur la version courante.

### 2.2 Ce qui change

Une question `ai_generated` peut être validée puis publiée si **toutes** les conditions suivantes sont réunies.

| # | Condition | Qui |
|---|---|---|
| 1 | Avis **factuel** favorable : bonne réponse, distracteurs, explication et fait complémentaire contrôlés **sur la source elle-même**, pas sur le résumé de l'IA | Un humain membre du back-office |
| 2 | Avis **bilingue** favorable : l'anglais est fidèle au français | Un humain (peut être le même que pour le 1) |
| 3 | Si l'humain modifie le texte, la question garde l'origine `ai_generated` et une nouvelle version est créée ; les avis portent sur cette nouvelle version | — |
| 4 | Validation par un administrateur actif | Un humain |
| 5 | Mention publique : la page « À propos » du jeu indique que des questions sont rédigées avec l'aide d'une IA et vérifiées par des humains | — |

**Règle de séparation pour une question IA.** L'auteur est l'IA : aucun humain n'est donc auteur. La règle « le validateur n'est ni l'auteur, ni l'auteur d'un avis obligatoire » reste en vigueur, avec deux options (voir § 3).

## 3. Décision à prendre : combien de personnes ?

| Option | Qui fait quoi | Garantie | Faisable aujourd'hui ? |
|---|---|---|---|
| **A. Deux personnes** (recommandée dès que possible) | Personne 1 : avis factuel et bilingue · Personne 2 : validation | Deux regards humains indépendants, comme la règle actuelle pour les avis | Non : il faut une deuxième personne |
| **B. Mode solo, bêta fermée seulement** | Le porteur du projet fait les avis **et** la validation | Un seul regard humain, compensé par les garde-fous ci-dessous | **Oui** |

**Garde-fous du mode solo (option B) :**

- autorisé **uniquement pendant la bêta fermée**, jamais pour la version publique ;
- délai d'au moins **24 heures** entre l'avis factuel et la validation, pour une relecture à froid ;
- chaque question validée en mode solo est **marquée** comme telle dans la base, pour une seconde relecture dès qu'une deuxième personne rejoint le projet ;
- bouton **« Signaler une erreur »** actif pour les joueurs, chaque signalement retirant la question du jeu en attendant correction ;
- retour automatique à l'option A à l'ouverture publique : les questions marquées « solo » doivent alors recevoir un second avis, sinon elles sont dépubliées.

**Ma recommandation :** adopter **l'option B pour la bêta fermée**, qui débloque le jeu tout de suite, avec passage obligatoire à l'option A avant toute ouverture publique.

## 4. Ce qu'il faudrait modifier si la proposition est adoptée

Rien de ceci n'est fait. C'est l'estimation du travail.

| Zone | Changement |
|---|---|
| Base (nouvelle migration, les migrations existantes ne sont pas réécrites) | <ul><li>Retirer le blocage `question_ai_not_allowed` dans `_question_publishable`, `_question_validation_blockers` et la fonction d'avis éditorial</li><li>Pour `ai_generated` : pas d'auteur humain exigé</li><li>Si l'option B est retenue : un réglage « mode solo » (bêta seulement), une colonne de marquage et le contrôle du délai de 24 heures</li></ul> |
| Code partagé et back-office | Commentaire de `QUESTION_ORIGINS`, messages d'erreur, affichage de l'origine et du marquage « solo » |
| Documents éditoriaux | Modèle 2 (§ Origine et § Usage de l'IA), grille du modérateur (critère 1), décision banque de questions (§ IA) |
| Tests (11 fichiers citent aujourd'hui l'origine IA ou le refus `question_ai_not_allowed`) | Remplacer les tests qui vérifient le refus des questions IA par des tests du nouveau circuit : avis obligatoires, séparation, délai, marquage, aucun passage `ai_generated` → `human` |
| Jeu et signalements | <ul><li>Page « À propos » : mention de l'IA</li><li>**Le signalement d'une question n'existe pas encore.** `report_create` ne couvre que les joueurs et les commentaires de questions. Il faudrait ajouter le type « question » et, pour une question marquée « solo », la retirer du jeu dès le premier signalement</li></ul> |
| Mise à jour du contenu | Aucune question n'est réécrite ; les 147 questions entrent dans le circuit normal, à partir de l'état « brouillon » |

Le travail serait fait en local, testé, puis présenté avant tout commit. Rien ne serait appliqué à un projet Supabase distant sans accord séparé.

## 5. Risques et limites

- **Un seul relecteur peut se tromper.** Le délai, le marquage, le signalement par les joueurs et le passage obligatoire à l'option A réduisent ce risque sans le supprimer.
- **Charge de travail.** Vérifier 147 questions sur leurs sources représente plusieurs heures. Je peux préparer, pour chaque question, la citation exacte et le lien direct pour accélérer le contrôle, mais je ne peux pas le faire à votre place.
- **Contradiction avec les documents passés.** Plusieurs rapports et le cahier des charges (§ 6.7) affirment qu'aucune question IA ne sera publiée. Ils resteraient comme historique ; cette décision, une fois adoptée, ferait foi.

## 6. Pour adopter

Le porteur du projet répond, par écrit :

1. **J'adopte la règle** du § 2 (oui / non / modifiée) ;
2. **Option retenue :** A, ou B avec ses garde-fous (ou garde-fous modifiés) ;
3. **J'autorise la mise en œuvre locale** décrite au § 4 (oui / non).

## 7. Mise en œuvre (10/12/2026, locale)

Le porteur du projet a répondu « Adopt option B ». Les § 1 à 6 restent la proposition d'origine ; ce qui suit décrit ce qui a réellement été fait et les écarts avec la proposition.

| Zone | Ce qui a été fait |
|---|---|
| Base | Nouvelle migration `20261204003200_ai_reviewed_publication.sql` (aucune migration existante réécrite) :<ul><li>refus `question_ai_not_allowed` retiré de la publication, des motifs de validation et des avis obligatoires ;</li><li>réglage `editorial_rules` (`ai_solo_mode` : actif, `solo_min_delay_hours` : 24) ;</li><li>colonne `questions.solo_validated_at`, posée par le déclencheur à la validation, jamais modifiable directement ;</li><li>table `question_solo_confirmations` et fonction `admin_confirm_solo_question` (administrateur distinct du validateur et des auteurs des avis) ;</li><li>`admin_editorial_solo_status` (état, nombre de questions en attente) et `admin_set_ai_solo_mode` (super-administrateur ; la désactivation renvoie en vérification les questions solo non confirmées)</li></ul> |
| Signalement | **Écart :** au lieu d'un nouveau type de signalement, la fonction existante de suggestion de correction (`suggestion_create`, bouton « Signaler une erreur / suggérer une correction » déjà présent dans le jeu) retire du jeu une question publiée en solo et non confirmée |
| Délai | **Précision :** 24 heures comptées depuis le **dernier** avis obligatoire du validateur sur la version courante |
| Back-office | Avertissement IA réécrit, contrôles obligatoires affichés aussi pour les questions IA, explication du mode solo, état « seconde relecture à faire » et bouton « Confirmer après seconde relecture », nouveaux messages d'erreur |
| Jeu | **Écart :** le jeu n'a pas de page « À propos » ; la mention de l'IA est ajoutée dans le panneau des réglages |
| Documents | Modèle 2 (§ Origine) et grille du modérateur (critère 1, mode solo) |
| Tests | Nouveau fichier `supabase/tests/ai_reviewed_publication.test.ts` (17 tests) ; tests existants qui vérifiaient l'ancien refus adaptés à la nouvelle règle |

**Non fait, volontairement :** aucune question n'a changé de statut ; rien n'est appliqué à Supabase en ligne ; les 21 brouillons ne sont pas importés.
