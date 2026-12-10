# Proposition — Questions IA « non relues » pendant la bêta fermée

- **Date :** 10 décembre 2026
- **Rédigée par :** Claude (chef de projet IA), à la demande du porteur du projet
- **Décideur :** porteur du projet
- **Statut :** **ADOPTÉE le 10/12/2026** (« J'adopte tout » : règle, garde-fou automatique, texte de la mention, mise en œuvre locale). Mise en œuvre locale et testée (§ 6) ; **non appliquée** à la préproduction en ligne.
- **Complète :** la [décision du 10/12/2026 sur les questions IA](2026-12-10-proposition-regle-ia.md) (option B, mode solo). Elle ne la remplace pas.

## 1. Pourquoi

- La décision option B demande, pour chaque question IA, un avis factuel et un avis bilingue donnés **par un humain**, puis une validation.
- Le 10/12/2026, après trois questions relues, le porteur du projet a indiqué qu'il **ne souhaite plus faire ces relectures lui-même**. Il a demandé que Claude valide les questions à sa place.
- Claude a refusé : un avis « Favorable » ou une validation enregistrés sous le compte du porteur affirmeraient un contrôle humain qui n'a pas eu lieu.
- Le porteur a choisi de **changer la règle ouvertement** : les questions peuvent être jouées pendant la bêta fermée **sans relecture humaine**, à condition que cela soit dit, enregistré et réversible.

## 2. Règle proposée

### 2.1 Ce qui ne change pas

- L'origine `ai_generated` reste vraie et définitive.
- Une IA n'est jamais une source, et un contrôle de Claude n'est **jamais** enregistré comme un avis humain.
- Le circuit normal (avis humains → validation → publication) reste disponible et reste **le seul** valable pour la version publique.
- Les questions déjà relues (questions 1 à 3 du lot pilote) suivent le circuit normal.

### 2.2 Ce qui change

Un nouvel état de diffusion : **« Jouable en bêta, non relue »**.

| # | Règle |
|---|---|
| 1 | Seule une question `ai_generated` peut recevoir cet état. |
| 2 | La base l'enregistre à part (marquage dédié, horodatage, auteur du déclenchement). **Aucun avis n'est créé**, ni humain ni « Favorable ». |
| 3 | Le porteur déclenche lui-même la mise en bêta, question par question ou par lot, avec un bouton du back-office « Rendre jouable en bêta sans relecture ». Ce bouton est réservé au super-administrateur. |
| 4 | Ces questions ne sont servies que si le **mode bêta non relue** est actif (réglage `editorial_rules`). Il est désactivé par défaut. |
| 5 | Dans le jeu, chaque question non relue porte une mention visible : « Question rédigée par une IA, pas encore relue par une personne ». |
| 6 | Un signalement d'erreur par un joueur (`suggestion_create`) retire **immédiatement** la question du jeu, comme pour les questions solo non confirmées. |
| 7 | La désactivation du mode (obligatoire avant toute ouverture publique) retire du jeu toutes les questions non relues et les renvoie en brouillon ou en vérification. |
| 8 | Une question non relue peut à tout moment passer par le circuit normal ; une fois validée par des humains, la mention disparaît. |

### 2.3 Garde-fou automatique (proposé, à confirmer)

Avant qu'une question puisse devenir « jouable en bêta », un **contrôle automatique** vérifie que :

- chaque source citée répond (lien valide) ;
- la citation enregistrée (`evidence`) se retrouve bien sur la page de la source ;
- la question n'a aucun avertissement bloquant de la bibliothèque (doublon exact, option manquante, etc.).

Ce contrôle est enregistré comme **« contrôle automatique »**, avec sa date, et jamais comme un avis humain. Une question qui échoue reste en brouillon.

Limite : ce contrôle confirme que la citation existe, pas que la question l'interprète correctement ni que la traduction est fidèle.

## 3. Risques

- **Des erreurs atteindront les testeurs.** Le contrôle automatique ne détecte ni une mauvaise interprétation de la source, ni une traduction infidèle, ni un distracteur qui serait lui aussi vrai.
- **Confiance des testeurs.** La mention visible et le retrait au premier signalement limitent l'effet, sans le supprimer.
- **Glissement vers le public.** Le mode doit être désactivé avant l'ouverture publique. Il faut l'ajouter à la liste de lancement, comme pour le mode solo.
- **Contradiction avec les documents passés.** Le cahier des charges (§ 6.7) et la décision option B exigent une relecture humaine avant publication. Ils resteraient comme historique pour la version publique ; cette proposition ne vaudrait que pour la bêta fermée.

## 4. Travail à faire si la proposition est adoptée

| Zone | Changement |
|---|---|
| Base | Nouvelle migration : réglage `beta_unreviewed_mode` (désactivé par défaut), colonne de marquage et table de contrôles automatiques, fonction `admin_mark_beta_unreviewed` (super-administrateur), filtrage dans le tirage des questions, retrait au signalement, retrait général à la désactivation, journal d'audit |
| Back-office | Bouton (unitaire et par lot), affichage de l'état « non relue », état du mode et bascule |
| Jeu | Mention visible sur les questions non relues |
| Outils | Script de contrôle automatique des sources et des citations |
| Documents | Liste de lancement (désactivation obligatoire), grille du modérateur |
| Tests | Tests SQL : réservé à `ai_generated`, aucun avis créé, invisible si le mode est désactivé, retrait au signalement et à la désactivation, refus pour un non-super-administrateur |

Le travail serait fait en local et testé, puis présenté avant tout commit. L'application à la préproduction en ligne demanderait un accord séparé.

## 5. Pour adopter

Le porteur du projet répond, par écrit :

1. **J'adopte la règle du § 2.2** (oui / non / modifiée) ;
2. **Garde-fou automatique du § 2.3** (oui / non) ;
3. **Mention dans le jeu** : texte du § 2.2, règle 5, ou autre texte ;
4. **J'autorise la mise en œuvre locale** décrite au § 4 (oui / non).

## 6. Mise en œuvre (10/12/2026, locale)

| Zone | Ce qui a été fait |
|---|---|
| Base | Migration `20261204003300_beta_unreviewed.sql` (aucune migration existante réécrite) :<ul><li>réglage `editorial_rules.beta_unreviewed_mode`, **désactivé** ;</li><li>colonnes `questions.beta_unreviewed_at` / `_by`, posées uniquement par la mise en bêta, effacées dès que la question quitte l'état publié ou que son contenu change ;</li><li>table `question_auto_checks` (contrôle automatique, jamais un avis) ;</li><li>`admin_beta_unreviewed_publish(rapport, aperçu)` réservé au super-administrateur, question par question : origine IA, brouillon ou en vérification, contrôle réussi, énoncé identique à celui contrôlé, règles de publication habituelles ;</li><li>`admin_beta_unreviewed_status`, `admin_set_beta_unreviewed_mode` (la désactivation renvoie en vérification toutes les questions non relues) ;</li><li>champ `unreviewed` dans chaque question servie au jeu ; retrait immédiat au premier signalement d'erreur (`suggestion_create`)</li></ul> |
| Écart | La mise en bêta passe directement de « brouillon » ou « en vérification » à « publiée », sans passer par « validée » : l'état « validée » atteste des avis humains, il n'est donc jamais utilisé ici |
| Contrôle automatique | `npm run content:auto-check -- <lot>` (`scripts/content/auto-check.mjs`) : sources joignables et chaque fragment de la citation retrouvé dans le texte de la page. Un site qui refuse les accès automatisés n'est pas contourné ; le texte des PDF n'est pas lu. Rapport dans `exports/controles-auto/` (non versionné) |
| Back-office | Production de contenu → **Bêta : questions IA non relues** (état pour tous ; bascule, aperçu et mise en bêta pour le super-administrateur). Fiche d'une question : mention « jouable SANS relecture humaine » et dernier contrôle automatique |
| Jeu | Mention sous l'énoncé : « Question rédigée par une IA, pas encore relue par une personne. Une erreur ? Signale-la avec « Signaler une erreur » à la fin de la partie. » |
| Documents | Préproduction en ligne : étape 12 et point d'attention (désactivation avant l'ouverture publique) |
| Tests | `beta_unreviewed.test.ts` (16), `content_auto_check.test.ts` (6), test d'interface du jeu (mention) ; test de la fiche éditoriale adapté |

**Premier passage réel du contrôle automatique (10/12/2026)** sur les 42 questions importées en préproduction : **13 réussissent** (10 du lot pilote, 2 Constitution, 1 UNESCO). Les autres échouent, pour deux raisons :

- les sites UNESCO (`whc.unesco.org`, `ich.unesco.org`) et Ramsar refusent les accès automatisés ;
- la citation enregistrée est un **résumé** (ex. « Dja Faunal Reserve (1987, natural) ») et non une phrase exacte de la page.

Ces questions restent en brouillon. Pour les rendre jouables en bêta, il faudrait remplacer leurs citations par des phrases exactes, ou les relire selon le circuit normal.

**Non fait, volontairement :** rien n'est appliqué à la préproduction en ligne ; le mode reste désactivé ; aucune question n'a changé de statut.
