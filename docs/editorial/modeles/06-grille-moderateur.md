# Modèle 6 — Grille de validation du modérateur

**Contexte :** ce modèle s'applique dans le circuit existant du back-office : brouillon, puis en vérification, puis validée, puis publiée. Le modérateur donne un avis ; l'administrateur valide et publie.

**Règle d'indépendance :** le modérateur n'est **jamais** l'auteur ni le traducteur de la question.

**Mode solo (bêta fermée, questions `ai_generated` seulement) :** la même personne peut remplir cette grille puis valider, au moins 24 heures après son dernier avis. Le back-office marque alors la question jusqu'à la seconde relecture d'un autre administrateur (bouton « Confirmer après seconde relecture »).

## Grille (une par question)

| # | Critère | Bloquant | OK / KO |
|---|---|---|---|
| 1 | Origine déclarée et vraie. Si `ai_generated` : chaque fait, la bonne réponse et les distracteurs sont contrôlés **sur la source elle-même**, jamais sur le résumé de l'IA (règle du 10/12/2026) | Oui | |
| 2 | Au moins une source au registre, avec un emplacement précis | Oui | |
| 3 | Vérification factuelle favorable (modèle 3), faite par une autre personne | Oui | |
| 4 | Une seule bonne réponse ; distracteurs sans ambiguïté | Oui | |
| 5 | FR et EN complets : énoncé, options, explication, fait | Oui | |
| 6 | Traduction relue (modèle 5) | Oui | |
| 7 | Explication pédagogique et fidèle à la source | Oui | |
| 8 | Fait complémentaire sourcé et distinct de la réponse | Oui | |
| 9 | Catégorie et zone correctes ; destination seulement si sa fiche existe | Oui | |
| 10 | `validAsOf` présent si l'information peut changer | Oui | |
| 11 | Aucun doublon : aperçu d'import sans « duplicate », similarités examinées | Oui | |
| 12 | Neutralité : pas de jugement sur un peuple, une religion ou un parti, pas de vie privée | Oui | |
| 13 | Difficulté cohérente avec la question | Non | |
| 14 | Style clair, sans faute, longueur raisonnable | Non | |

## Décision

- **Tous les critères bloquants sont OK :** avis « approve », puis transmission à l'administrateur pour validation et publication.
- **Un critère bloquant est KO :** avis « request_changes » avec un commentaire, et retour à l'auteur.
- **Critères non bloquants KO :** avis « comment », avec correction possible avant validation.

Toute correction d'une question validée ou publiée la renvoie automatiquement en vérification.

## Mesure du temps

Noter le temps passé par question (minutes) dans la feuille de temps du lot.
