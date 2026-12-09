# Modèle 3 — Vérification des réponses

**Qui :** le vérificateur, qui n'est jamais l'auteur de la question.

**Comment :** une ligne par question. Le vérificateur ouvre la source lui-même, sans se fier à la citation de l'auteur.

| Clé de la question | Source ouverte (adresse) | La bonne réponse est-elle prouvée par la source ? | Un distracteur pourrait-il aussi être juste ? | Date de validité correcte ? | Explication fidèle à la source ? | Fait complémentaire sourcé et exact ? | Verdict | Commentaire | Temps passé (min) |
|---|---|---|---|---|---|---|---|---|---|
| c01-l01-… | | Oui / Non | Non / Oui (lequel) | Oui / Sans objet / Non | Oui / Non | Oui / Non | Favorable / Corrections / Rejet | | |

## Verdicts

- **Favorable :** saisir l'avis « approve » sur la version courante, dans le back-office.
- **Corrections :** saisir l'avis « request_changes » avec un commentaire précis. La question repart chez l'auteur.
- **Rejet :** source introuvable, fait faux ou contradiction (statut X). La question n'est pas validée ; l'archiver ou la corriger.

## Points de vigilance

- Une réponse « vraie aujourd'hui » (fonction, record, chiffre) doit avoir un `validAsOf`.
- Une seule source pour un fait isolé : favorable seulement si c'est une source officielle ou primaire. Sinon, demander une seconde source.
- Les incohérences connues (fiche de faits, statut X) ne sont jamais acceptées.
