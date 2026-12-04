# Décision technique — Gestion des destinations dans le back-office

- **Date :** 4 décembre 2026
- **Statut :** implémenté et testé localement (PostgreSQL PGlite + interface en mode simulé) ; **non appliqué** à un projet Supabase ; **aucune destination, coordonnée ou donnée culturelle réelle** saisie
- **Référence :** cahier des charges §15 (back-office), §19.6 (destinations) ; feuille de route, phase 10 ; décision `2026-12-04-modele-geographique.md` (S6)
- **Migration :** `supabase/migrations/20261204000900_destinations_admin.sql` — **lecture seule** : aucune table, colonne ou contrainte ajoutée ; les migrations 0001 à 0008 sont inchangées
- **Sauvegarde préalable :** `Documents\Sauvegardes-jeu-cameroun\jeu-cameroun-2026-12-04-5f80969.bundle` (S9 commité ; restauration d'essai réussie)

## 1. Ce qui est réutilisé (S6) et ce qui est ajouté

Les **écritures** restent celles de S6 : droits RLS (administrateur et plus), contraintes, déclencheur de publication, journal `_audit_content_change`, module `apps/admin/src/geography/`. Rien n'a été reconstruit.

| Besoin | Réponse |
|---|---|
| Recherche et filtres côté serveur | `admin_search_destinations` : nom FR/EN ou identifiant ; région, département, arrondissement, localité, catégorie, statut, étape (`none`, `any` ou numéro) ; total exact ; pages de 1 à 100 ; compte des sources, photos et photos aux droits non vérifiés |
| Impact d'une modification | `admin_destination_usage` : questions liées (dont publiées), joueurs ayant découvert / terminé la destination, tentatives |
| Parcours principal | `admin_main_path_overview` : destinations ayant une étape, triées ; contrôles de cohérence dans `packages/shared` (`mainPathIssues`) |
| Photos : publiable ou non | `photoPublicationIssues` (droits vérifiés, textes alternatifs FR et EN, crédit, licence) — même règle que la contrainte `destination_photos_publishable` |

Les trois fonctions : `security definer`, `search_path` vide, modérateur et plus (`_require_role`), non exécutables par un visiteur.

## 2. Permissions (le serveur décide)

| Rôle | Peut |
|---|---|
| Joueur, visiteur, administrateur suspendu | Rien (`forbidden` ; aucune ligne via RLS) |
| Modérateur | Consulter la liste, les fiches, le parcours ; aucune écriture (l'écran est en lecture seule et le serveur ignore ses écritures) |
| Administrateur, super administrateur | Créer, modifier, publier, dépublier, supprimer un brouillon, gérer sources, photos et parcours |

Aucun nouveau système de permissions. Toute écriture est journalisée par S6 (`audit_logs` : champs modifiés, ancien et nouveau statut).

## 3. Règles métier appliquées (celles de S6)

- Création en **brouillon** ; un brouillon seul peut être supprimé ; une destination publiée ne revient **jamais** au brouillon (elle se dépublie).
- Publication : nom et résumé **en français et en anglais**, **au moins une source** liée, et si des coordonnées sont saisies elles doivent être **sourcées et vérifiées** par une personne. Une destination publiée garde au moins une source.
- Coordonnées : paire complète, dans l'emprise du Cameroun, source obligatoire.
- Localité : doit appartenir à la région choisie (`geo_hierarchy_mismatch`).
- Photos : une photo téléversée est un **brouillon aux droits non vérifiés** ; publiable seulement avec droits vérifiés, textes alternatifs FR/EN, crédit et licence ; une seule photo de couverture.
- Parcours : plusieurs destinations par étape sont **normales** (choix libre du joueur) ; les alertes (étape manquante, étape sans destination publiée, ordre en double) **ne bloquent pas**.

L'interface pré-contrôle ces règles (messages clairs) mais c'est le serveur qui décide.

## 4. Correspondance des rubriques demandées avec le modèle

> **Remplacé le 4 décembre 2026** : les douze rubriques ont désormais chacune leurs colonnes (migration 0010). Voir `2026-12-04-rubriques-destinations.md`. Le texte ci-dessous décrit l'état antérieur.

Le modèle S6 a quatre sections de texte. Pour ne pas modifier le schéma, les rubriques demandées sont regroupées :

| Rubrique demandée | Colonnes S6 |
|---|---|
| Histoire | `history_fr/en` |
| Culture et patrimoine ; langues et traditions | `culture_fr/en` |
| Tourisme et lieux remarquables | `tourism_fr/en` |
| Géographie, relief et climat ; nature et environnement | `environment_fr/en` |

Les libellés de l'écran l'indiquent. **À décider** : faut-il des colonnes séparées (nouvelle migration) ?

## 5. Mode simulé

`MockDestinationAdmin` imite les refus du serveur. Ses données sont explicitement **fictives** (« Destination fictive du mode simulé », « Localité fictive ») et le contrôle `scripts/verify-prod-bundle.mjs` vérifie qu'elles n'apparaissent pas dans les builds de production.

## 6. Limites connues

- **Storage non testable localement** (B2) : le téléversement réel vers le compartiment `destinations` n'est pas vérifié ; le mode simulé garde les images en mémoire.
- La suppression d'une photo **publiée** est bloquée par l'interface et le module d'accès, **pas** par une règle serveur (RLS S6 : administrateur).
- Pas de création de département, arrondissement ou localité depuis l'écran (on choisit parmi ceux qui existent ; la table est vide tant que les données officielles ne sont pas fournies).
- Les coordonnées ne sont pas obligatoires pour publier (règle S6) ; si elles doivent le devenir, c'est une décision à prendre.
- Pas de carte interactive (hors périmètre demandé).
- Non vérifié contre un vrai projet Supabase.

## 7. Tests

- SQL (`supabase/tests/destinations_admin.test.ts`) : 14 tests — recherche, filtres, pagination, sections bilingues, publication, coordonnées, photos, suppression, parcours, usage, permissions, journal.
- Partagés (`packages/shared/src/destinationAdmin.test.ts`) : 5 tests.
- Interface et mode simulé (`apps/admin/src/destinations/destinations.test.tsx`) : 15 tests.
- Les 44 tests SQL de S6 passent sans modification.
