# Décision technique — Gestion de la banque de questions dans le back-office (bloc S9)

- **Date :** 4 décembre 2026
- **Statut :** implémenté et testé localement (PostgreSQL PGlite + interface en mode simulé) ; **non appliqué** à un projet Supabase ; aucune question réelle
- **Référence :** cahier des charges §6 (questions), §6.4 (statut éditorial), §6.7 (IA), §15 (back-office) ; feuille de route, phase 10
- **Migration :** `supabase/migrations/20261204000800_question_bank_admin.sql` (les migrations 0001 à 0007 sont inchangées)
- **Sauvegarde préalable :** `Documents\Sauvegardes-jeu-cameroun\jeu-cameroun-2026-12-04-e3f301e.bundle` (S8 commité ; copie vérifiée par restauration d'essai)
- **Numérotation :** dans l'annexe E de la feuille de route, « S9 » désignait les vies (livrées avec S8). Ce document reprend le nom du bloc tel qu'il a été demandé : « S9 — gestion de la banque de questions ».

## 1. Ce qui existait (S8) et ce qui a été ajouté

S8 fournissait le modèle (questions, propositions, sources, révisions), le statut éditorial, le refus des questions d'origine IA et les contrôles de publication. Rien n'a été reconstruit. La migration 0008 comble les écarts avec la demande :

| Besoin | Réponse |
|---|---|
| Identifiant stable | `questions.ref` = `Q` + 6 chiffres, attribué par le serveur, **définitif** (`question_ref_immutable`) |
| Légendes bilingues, références précises des sources | `media_caption_fr/en` ; `question_sources.locator` (page, chapitre…) |
| Enregistrer sans versions parasites | `admin_save_question` : question + propositions + sources en **une** opération, **une** nouvelle version au plus ; rien si rien n'a changé |
| Modifications simultanées | Version attendue obligatoire : `question_version_conflict`, rien n'est écrasé |
| Corriger sans casser les parties | Les parties lisent le contenu de la **version choisie au départ** (instantané). Une proposition déjà présentée ne peut pas disparaître (`question_in_use`) |
| Recherche sur de grandes banques | `admin_search_questions` : texte FR/EN ou référence, 9 filtres, total exact, pages de 1 à 100 |
| Historique lisible | `admin_question_history` : chaque version et chaque changement de statut, avec auteur (e-mail) et date ; instantané complet (propositions et sources comprises) |
| Participation des modérateurs | `question_reviews` + `admin_add_question_review` : avis favorable, corrections demandées ou remarque, rattaché à la version, journalisé |
| Catégorie valide | La validation exige une catégorie (et sous-catégorie) **active** (`question_invalid_category`) |

## 2. Permissions (le serveur décide)

| Rôle | Peut |
|---|---|
| Joueur, visiteur, administrateur suspendu | Rien (`forbidden` ; visiteur : fonctions non exécutables) |
| Modérateur | Rechercher, consulter, voir l'historique, **donner un avis** |
| Administrateur et super administrateur | En plus : créer, modifier, changer le statut, supprimer un brouillon jamais joué |

Toutes les fonctions sont `security definer`, `search_path` vide, fermées à `anon`. Les fonctions internes (`_require_role`, `_question_snapshot_of`, `_question_version_snapshot`) ne sont pas exécutables par un client. Aucune clé privilégiée dans le navigateur.

## 3. Circuit de validation

`brouillon → en vérification → validée → publiée → archivée` (transitions de S8, inchangées).

- Pas de publication directe : une question doit être validée d'abord.
- **Valider ou publier** exige : textes, explication et fait en FR **et** EN ; propositions au nombre prévu par le format, bilingues, **une seule** bonne réponse ; image complète (textes alternatifs, crédit, licence, droits vérifiés ; obligatoire pour l'identification photo) ; au moins une source ; catégorie active.
- **Question d'origine IA : jamais validée ni publiée.** L'origine est définitive (`question_origin_immutable`), y compris par l'enregistrement du back-office. Protection de S8 conservée et retestée.
- Toute correction d'une question validée ou publiée la **renvoie en vérification** ; elle n'est plus proposée aux joueurs tant qu'elle n'est pas revalidée. La version publiée reste dans l'historique.
- Suppression : **brouillon jamais joué uniquement**. Une question publiée s'archive.
- Journal : chaque création, modification et changement de statut (`audit_logs`, déclencheurs de S8) et chaque avis (`question.review`).

## 4. Interface (`apps/admin/src/questions/`)

- **Banque de questions** (`/questions`, modérateur et plus) : liste paginée (25/50/100), recherche, filtres (catégorie, région, destination, difficulté, format, statut, langue, origine), référence, statut, version, dates de création et de modification. Page chargée à la demande.
- **Fiche** : classement, textes FR/EN, propositions selon le format (choix de la bonne réponse), explication, fait, indice, image (envoi avec nom de fichier neutre), légendes, textes alternatifs, crédit, licence, source de l'image, droits vérifiés, sources avec référence précise, création d'une source, date de validité, notes internes.
- Pré-contrôles affichés en continu (mêmes règles que le serveur) ; boutons de statut selon le rôle et la question ; enregistrement obligatoire avant un changement de statut.
- Effet d'une correction : nombre de parties (dont en cours) qui utilisent déjà la question.
- Avis des modérateurs ; historique des versions avec **comparaison** champ par champ.
- Contrat partagé : `packages/shared/src/questionBank.ts` (types, formulaire, comparaison, codes d'erreur).
- Mode simulé : `MockQuestionBank` (mêmes refus que le serveur, exemples fictifs) ; absent des builds de production (contrôle automatique).

## 5. Tests

- SQL (`supabase/tests/question_bank_admin.test.ts`, 35 tests) : création, modification (une version), versions conservées, conflit, référence définitive, trois formats, circuit complet, contrôles de qualité (9 cas), catégorie désactivée, refus IA et origine définitive, correction d'une question publiée, suppression, avis journalisés, données invalides (12 cas), recherche, filtres, pagination, permissions (modérateur, joueur, suspendu, visiteur), fonctions internes fermées, **partie en cours qui garde la version jouée** après correction, proposition déjà jouée protégée.
- Partagé (9 tests) et interface (16 tests) : formulaire, pré-contrôles, comparaison, banque simulée, page (liste, filtres, pagination, création complète jusqu'à la publication, modérateur, IA, historique, refus serveur, suppression).
- `npm run check` : **513 tests**, builds, contrôle anti-simulation.

## 6. Limites

- **Aucune question réelle** (blocage B3) : rien n'a été inventé.
- **Non appliqué à Supabase** (B2) : Storage (envoi d'images) et comportement sous vraie concurrence non testés ; PGlite exécute les requêtes une par une.
- Les images envoyées puis non enregistrées restent dans le stockage (pas de nettoyage automatique).
- Sous-catégories : utilisables, mais aucun écran pour les créer (SQL ou bloc ultérieur).
- Recherche par sous-chaîne (sans index plein texte) : suffisante pour quelques milliers de questions ; un index trigramme sera à ajouter si la banque grossit fortement.
- Pas encore d'import en masse ni de gestion des traductions séparée.
- Le paquet principal du back-office dépasse 500 Ko (avertissement antérieur à S9, dû aux bibliothèques) ; la banque de questions est chargée à part.
