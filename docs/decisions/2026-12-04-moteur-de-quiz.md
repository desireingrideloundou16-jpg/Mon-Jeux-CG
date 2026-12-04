# Décision technique — Banque de questions et moteur de quiz serveur (bloc S8)

- **Date :** 4 décembre 2026
- **Statut :** implémenté et testé localement (PostgreSQL PGlite) ; **non appliqué** à un projet Supabase ; aucun écran de quiz
- **Référence :** cahier des charges §5.5, §6, §7, §8.2, §15, §19, §21 ; feuille de route, phases 5 et 6 ; plan d'exécution, bloc S8
- **Migration :** `supabase/migrations/20261204000700_quiz_engine.sql` (les migrations 0001 à 0006 sont inchangées)
- **Sauvegarde préalable :** `Documents\Sauvegardes-jeu-cameroun\jeu-cameroun-2026-12-04-aa42c83.bundle` (S6 commité, arbre de travail identique, copie vérifiée)

## 1. Architecture

```text
Jeu (apps/game/src/quiz/quizApi.ts)            Back-office (écrans à venir)
  intentions seulement :                          écritures directes, RLS rôle admin
  démarrer · question suivante · répondre         questions · propositions · sources
          │  (RPC security definer)                        │
          ▼                                                ▼
  quiz_start_adventure ─► _quiz_select_questions    questions ─ question_options
  quiz_next_question   ─► chronomètre serveur          │      └ question_sources ─► content_sources
  quiz_submit_answer   ─► _quiz_record_answer           └ question_revisions (historique)
                             ├ _quiz_points (bonus paramétrables)
                             ├ _lives_lose / _lives_settle (heure serveur)
                             └ _quiz_finalize ─► player_destination_progress
                                                ─► player_quiz_stats
                                                ─► reward_ledger (idempotent)
  quiz_attempts ─ quiz_attempt_questions (réponses, temps, points, vie perdue)
```

| Élément | Choix |
|---|---|
| Autorité | Le serveur décide de tout. Les joueurs n'écrivent dans **aucune** table : tout passe par 7 fonctions `security definer` |
| Questions | Lisibles **uniquement** par le back-office (modérateur et plus). Les joueurs reçoivent une question par `quiz_next_question`, **sans** la bonne réponse, l'explication ni le fait. La correction n'arrive qu'après la réponse ou l'expiration du délai |
| Chronomètre | Il démarre quand le serveur envoie la question (`served_at`), c'est-à-dire à son affichage. L'échéance (`deadline_at`) est calculée par le serveur. Le client ne transmet **jamais** de temps |
| Reconnexion | La question en cours est renvoyée avec la **même** échéance : le chronomètre n'est jamais remis à zéro. Délai dépassé pendant la coupure : réponse incorrecte, puis question suivante |
| Idempotence | Démarrage : `request_id` unique par joueur. Réponse : une seconde soumission renvoie la même correction. Récompenses : clé d'idempotence unique |
| Concurrence | Verrou de ligne sur le profil (démarrage) et sur la partie (question, réponse, abandon). Une seule partie en cours par joueur (index unique partiel) |
| Vies | 3 au maximum, +1 toutes les 30 min, calculées à l'heure du serveur à chaque lecture. −1 par mauvaise réponse ou délai dépassé en aventure. À 0 : partie **en pause**, puis reprise exacte à la question suivante |
| Réussite | Au moins 4 bonnes réponses sur 5 : progression enregistrée (`completed_at`, meilleur score), statistiques, récompenses de première réussite. En dessous : échec, et la tentative suivante privilégie des questions jamais vues |
| Sélection | Questions publiées de la destination, complétées par celles de sa région. Ordre : jamais vues, puis vues le moins récemment, puis spécifiques à la destination, puis au hasard |

## 2. Décisions prises

| # | Décision |
|---|---|
| Q1 | **Formats** : QCM (4 propositions, 1 bonne), vrai/faux (2 propositions), identification photo (4 propositions + image obligatoire). Pour ajouter un format : une valeur dans la contrainte et sa règle dans `_question_publishable` |
| Q2 | **Statut éditorial** (§6.4) : brouillon → en vérification → validée → publiée → archivée. Pas de publication sans validation. Relecteur et dates fixés par la base |
| Q3 | **IA** : l'origine (`human` / `ai_generated`) est déclarée à la création et ne peut plus changer. Une question `ai_generated` ne peut **jamais** être validée ni publiée |
| Q4 | **Pour valider** : textes, explication et fait en FR et EN ; propositions complètes et bilingues ; au moins une source. Toute image exige textes alternatifs, crédit, licence et droits vérifiés |
| Q5 | **Corrections** : toute modification du contenu (propositions et sources comprises) crée une nouvelle version. Une question validée ou publiée repasse alors **en vérification** ; elle sort de la sélection jusqu'à sa revalidation. Chaque version et chaque changement de statut est conservé (`question_revisions`) ; le journal d'audit est aussi alimenté |
| Q6 | Seul un brouillon se supprime ; une question publiée s'archive. Une question déjà jouée ne peut pas être supprimée (historique des parties) |
| Q7 | **Bonus** (rapidité, série, perfection) : formules non définies par le cahier (§6.6, §21). Ils sont **paramétrables et valent 0** (`quiz_bonus_rules`). Les formes provisoires du calcul sont centralisées dans `_quiz_points` et testées avec des valeurs de test uniquement. Rapidité calculée en aventure ; le duel asynchrone l'exclura (§7.2) |
| Q8 | **Récompenses** : XP et coins de la première réussite d'une destination, à **0** par défaut (§21). Elles sont inscrites dans `reward_ledger` avec une clé unique (jamais de doublon). Ce journal servira de base au portefeuille de la phase 6 |
| Q9 | **Abandon** : la question affichée sans réponse compte comme une erreur (pas d'esquive d'une vie). **Expiration** après 24 h d'inactivité (valeur technique proposée), sans retirer de vie |
| Q10 | **Tolérance réseau** : 1,5 s après l'échéance (valeur technique proposée, paramétrable). La réponse reste acceptée et le temps compté est plafonné au délai |
| Q11 | La découverte d'une destination est enregistrée au départ du quiz ; l'accès suit la règle du parcours principal + choix libre (calculée par le serveur) |
| Q12 | Les 13 domaines du §6.1 sont créés comme catégories ; les sous-catégories (un seul niveau) se créent depuis le back-office |

## 3. Compatibilité future (prévue, non développée)

- **Modes** : la colonne `mode` accepte déjà `daily_challenge`, `category`, `duel`, `tournament` et `event`. Seul le démarrage d'aventure existe. Un nouveau mode ajoutera sa fonction de démarrage (sélection propre) et réutilisera la question suivante, la réponse, le score et les statistiques.
- **Duels** : mêmes questions et même temps pour les deux joueurs. Il suffira de créer deux parties à partir d'une même liste de questions, avec un futur lien de « match ». Le paramètre de rapidité de `_quiz_points` permet de l'exclure en asynchrone.
- **Classements** : `player_quiz_stats` (cumuls) et `quiz_attempts` (indexée par joueur et par destination) fournissent les données ; la région représentée est dans `profiles`.
- **Bonus 50/50 et Indice** (§8.4) : le champ `hint_fr/en` existe. L'utilisation sera enregistrée par partie avec l'inventaire (phase 6).
- **Mini-jeux** : formats distincts, à ajouter sans changer le modèle des parties.

## 4. Limites

- **Concurrence réelle** : les tests (PGlite) exécutent les requêtes une par une ; ils vérifient l'idempotence et les verrous logiques. Le comportement sous vraie charge parallèle sera à vérifier sur un projet Supabase (blocage B2).
- **Chronomètre** : le temps commence à l'envoi par le serveur. La latence réseau est absorbée par une tolérance fixe ; aucune mesure de la latence par joueur.
- **Compartiment Storage « questions »** : non couvert par les tests locaux. Les images de questions sont publiques ; leur nom de fichier ne doit pas révéler la réponse.
- **Pas d'écran** : ni quiz dans le jeu, ni gestion des questions dans le back-office.
- **Aucune question réelle** : la banque est vide (blocage B3).
- **Valeurs** : bonus, XP et coins attendent la décision du porteur du projet (blocage B4).
- **Vies** : le rechargement par publicité ou par Quiz Coins (§8.2) n'est pas fait. Il viendra avec l'économie (phase 6), sur la base de `_lives_settle`.
