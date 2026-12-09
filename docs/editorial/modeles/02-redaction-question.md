# Modèle 2 — Rédaction d'une question

Pour un lot, utiliser le modèle de fichier [`modele-lot.json`](modele-lot.json). Il reprend le format d'import existant (`admin_import_questions`).

## Origine : à déclarer dès la création

| Situation | Origine | Conséquence |
|---|---|---|
| Énoncé, options, explication et fait écrits par une personne, à partir de sources qu'elle a lues | `human` | Peut être vérifiée, validée puis publiée |
| Un texte quelconque (énoncé, option, explication, fait, traduction) produit, reformulé, traduit ou corrigé par une IA | `ai_generated` | **Ne sera jamais validé ni publié.** L'origine est définitive |

- Un lot ne mélange jamais les deux origines.
- En cas de doute, l'origine est `ai_generated`.
- Déclarer `human` une question écrite ou reformulée par une IA est interdit : ce serait contourner la règle de publication. Il est tout aussi interdit de modifier l'origine après coup pour permettre une validation.
- Pour reprendre un sujet déjà traité par une IA, une nouvelle question humaine est rédigée indépendamment, avec une nouvelle clé, sans reprendre le texte IA.
- L'auteur atteste dans le champ `notes` du lot : « Textes rédigés sans IA. »

## Usage de l'IA (cycle 1)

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
