# Modèle 4 — Contrôle des sources

À faire une fois par source, **avant** de l'ajouter au registre `content/sources/registry.json`.

| Critère | Oui / Non | Remarque |
|---|---|---|
| La page a été réellement ouverte et lue à l'adresse indiquée (date notée) | | |
| L'adresse est en https et pointe vers la page précise, pas vers l'accueil | | |
| L'auteur ou l'institution est identifiable | | |
| Type : administration camerounaise, ministère, institution nationale, université ou revue scientifique, organisme international, archive fiable | | |
| Si c'est une reproduction (copie hébergée ailleurs), l'original est identifié | | |
| La date de publication ou de mise à jour est connue | | |
| La source n'a pas de contradiction interne sur le fait utilisé | | |
| Le fait utilisé est daté si nécessaire | | |
| La licence ou les droits permettent de citer (pour les images : droits vérifiés) | | |

## Entrée du registre

```json
"<clé>": {
  "kind": "official | article | website | other",
  "title": "<titre exact>",
  "author": "<auteur ou institution>",
  "publisher": "<éditeur>",
  "url": "https://<page exacte>",
  "publishedOn": "<si connue>",
  "accessedOn": "AAAA-MM-JJ",
  "notes": "<limites, incohérences, reproduction>"
}
```

## Règles

- **Jamais de source non consultée.** Aucune référence, date ou citation n'est inventée.
- **Lancer `validateLibrary`** (chargé par les tests de la bibliothèque de contenu) après l'ajout d'une source.
- **Ordre de préférence :**
  1. textes officiels et administrations ;
  2. institutions nationales et organismes internationaux ;
  3. publications académiques ;
  4. presse de référence ;
  5. autre, uniquement en complément.
