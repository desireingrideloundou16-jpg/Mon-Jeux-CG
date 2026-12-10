# Modèle 2 — Rédaction d'une question

Pour un lot, utiliser le modèle de fichier [`modele-lot.json`](modele-lot.json). Il reprend le format d'import existant (`admin_import_questions`).

## Origine : à déclarer dès la création

| Situation | Origine | Conséquence |
|---|---|---|
| Énoncé, options, explication et fait écrits par une personne, à partir de sources qu'elle a lues | `human` | Peut être vérifiée, validée puis publiée |
| Un texte quelconque (énoncé, option, explication, fait, traduction) produit, reformulé, traduit ou corrigé par une IA | `ai_generated` | Aucun auteur humain. Publiable seulement après les avis humains obligatoires (factuel sur la source, bilingue) et la validation par un administrateur. L'origine est définitive |

> **Règle en vigueur depuis le 10/12/2026** ([décision](../../decisions/2026-12-10-proposition-regle-ia.md), migration `20261204003200_ai_reviewed_publication.sql`). Avant cette date, une question `ai_generated` n'était jamais publiable : les documents plus anciens qui l'affirment sont de l'historique.

- Un lot ne mélange jamais les deux origines.
- En cas de doute, l'origine est `ai_generated`.
- Déclarer `human` une question écrite ou reformulée par une IA reste interdit : l'origine dit toujours la vérité. Modifier l'origine après coup est impossible.
- Une IA n'est jamais une source, et l'avis d'une IA ne remplace jamais un avis humain : seuls des membres du back-office produisent les avis obligatoires et la validation.
- **Mode solo (bêta fermée seulement)** : pour une question `ai_generated`, la personne qui a produit les avis peut aussi valider, au moins 24 heures après son dernier avis sur la version. La question est marquée jusqu'à la seconde relecture d'un autre administrateur ; un signalement d'erreur d'un joueur la retire du jeu. Le mode solo est désactivé avant toute ouverture publique : les questions non confirmées repassent alors en vérification.
- Pour une question `human`, l'auteur atteste dans le champ `notes` du lot : « Textes rédigés sans IA. »

## Usage de l'IA pour une question `human` (cycle 1)

Ces règles ne s'appliquent qu'aux questions déclarées `human`. Une question rédigée par IA est déclarée `ai_generated` et suit le circuit ci-dessus.

| Activité | Règle |
|---|---|
| Recherche de pistes de sources avec une IA | Autorisée. Une IA n'est jamais une source : chaque fait est retrouvé dans la source originale |
| Lecture et vérification des sources originales | Humaine obligatoire |
| Rédaction de l'énoncé | Humaine uniquement |
| Rédaction des quatre options | Humaine uniquement |
| Explication et fait complémentaire | Humains uniquement |
| Traduction français-anglais | Humaine uniquement (voir le [modèle 5](05-guide-traduction-fr-en.md)) |
| Reformulation rédactionnelle par IA | Interdite |
| Correction par IA proposant un texte de remplacement | Interdite |
| IA signalant des erreurs, même sans proposer de texte | Interdite pour le cycle 1 |
| Correcteur orthographique classique, sans reformulation | Autorisé |

Toute intervention d'une IA dans le texte d'une question (énoncé, options, explication, fait complémentaire ou traduction) entraîne l'origine `ai_generated`.

## Champs obligatoires d'une question

| Champ | Règle |
|---|---|
| `key` | Unique et définitive. Minuscules, chiffres et tirets ; 80 caractères au plus. Préfixe du lot : `c01-l01-…` |
| `format` | `mcq` (4 options) ou `true_false` (2 options) |
| `difficulty` | `easy` / `medium` / `hard`. Repère par lot : environ 30 / 45 / 25 % |
| `category` | Une des 13 clés |
| `region` | Code de région, ou absent pour une question nationale |
| `destination` | Seulement si la fiche de la destination existe |
| `promptFr` / `promptEn` | Question claire, une seule idée, 500 caractères au plus. Pas de double négation, pas de piège de formulation |
| `options` | 4 options bilingues. **Une seule** est `"correct": true`. Distracteurs plausibles, de même nature (4 villes, 4 dates…), sans ambiguïté. Pas de « toutes les réponses » |
| `explanationFr` / `explanationEn` | Pourquoi la réponse est juste, en citant ce que dit la source (1 000 caractères au plus) |
| `factFr` / `factEn` | Fait complémentaire **sourcé** qui apprend autre chose que la réponse |
| `sources` | `[{ "key": "<clé du registre>", "locator": "<article, tableau, page>" }]` |
| `evidence` | Citation exacte de la source qui prouve la réponse |
| `validAsOf` | Obligatoire pour tout chiffre ou toute fonction susceptible de changer |
| `reviewNote` | Ce que le vérificateur doit regarder en priorité |

## Bonnes pratiques

- Écrire d'abord la phrase-fait (issue de la fiche de recherche), puis la question qui la vérifie.
- Varier les formes : « Quel… », « Dans quelle région… », « En quelle année… », vrai ou faux.
- Ne pas faire dépendre la réponse d'une autre question.
- Éviter les superlatifs (« le plus grand ») sans source explicite.
- Respecter les noms officiels et leur graphie dans la source.
