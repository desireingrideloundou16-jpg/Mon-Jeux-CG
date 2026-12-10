# Relire les questions en ligne : mise en service minimale de la préproduction

- **Date :** 10 décembre 2026
- **But :** que le porteur du projet puisse vérifier, valider et publier les questions dans un back-office relié à la base **en ligne** de préproduction. Les avis donnés sur la base locale ne se transfèrent pas.
- **Hors périmètre ici :** publication du jeu sur Jouable, e-mails (SMTP), Google, testeurs. Ils suivent la procédure complète : [preproduction-supabase.md](../infrastructure/preproduction-supabase.md).
- **Budget :** 0 FCFA ([architecture-gratuite.md](../infrastructure/architecture-gratuite.md)).

## État au 10 décembre 2026 : étapes 1 à 10 faites

- Projet `jeu-culture-preprod` (offre gratuite, Europe), adresse `https://syvadwxjpvagprewgjqi.supabase.co`. Options de création : Data API activée, accès API automatique aux nouvelles tables activé (comme l'environnement de test des migrations), RLS automatique non cochée (les migrations l'activent elles-mêmes).
- 32 migrations appliquées dans l'éditeur SQL, texte du commit `aef7798`, sans erreur. Pour les migrations 16 et 18, l'éditeur signale à tort des tables sans RLS (activée par une boucle `execute format(...)`) : exécutées telles quelles (« Run without RLS »).
- Contrôle [verification-preproduction.sql](../infrastructure/verification-preproduction.sql) : les 7 lignes « bloquant » à `true`.
- Compte administrateur créé par le porteur du projet, puis `bootstrap_super_admin` : super-administrateur actif.
- Redirection `http://localhost:5176` ajoutée. Back-office lancé en local (`admin-staging` dans `.claude/launch.json`).
- 42 questions importées en **brouillon**, origine IA : lot pilote (21), UNESCO (18, 7 avertissements « question proche »), Constitution (3). Aucune n'est validée ni publiée.
- Questions 1 à 3 du lot pilote : avis factuel et bilingue favorables donnés par le porteur du projet (validation possible 24 heures après le dernier avis).
- Migration 33 (`20261204003300_beta_unreviewed.sql`) appliquée le 10/12/2026, texte du fichier local vérifié par empreinte SHA-256 avant exécution, sans erreur. Contrôle : mode « bêta non relue » désactivé, 4 fonctions et 2 colonnes créées, RLS active sur `question_auto_checks`, aucune question publiée (38 brouillons, 4 en vérification). Back-office reconstruit (`npm run build -w apps/admin -- --mode staging`) : la section « Bêta : questions IA non relues » s'affiche.
- Étape 12 faite le 10/12/2026 : mode « bêta non relue » activé par le porteur du projet ; 11 questions rendues jouables sans relecture à partir du rapport combiné `exports/controles-auto/beta-2026-12-10.json` (8 du lot pilote, 2 Constitution, 1 UNESCO). Questions 1 et 2 du lot pilote exclues du rapport : relues par le porteur, elles suivent le circuit normal. Contrôle en base : 11 publiées, toutes d'origine IA et marquées « non relue », 0 avis sur ces questions, 11 contrôles automatiques enregistrés.
- Reste : validation des questions 1 à 3 (24 heures après le dernier avis), paramètres de la bêta, sauvegarde de référence, publication du jeu. **Désactiver le mode avant toute ouverture publique.**

## Qui fait quoi

- **Vous seul :** tout ce qui touche à un compte, à un mot de passe ou au tableau de bord Supabase. Claude ne crée aucun compte, ne saisit aucun mot de passe et ne se connecte pas à Supabase.
- **Claude, avec votre accord :** les commandes sur votre ordinateur (compilation, lancement du back-office, export des lots) et l'aide à chaque étape.
- **Ne jamais transmettre** le mot de passe de la base ni la clé **secret / service_role**, ni à Claude ni dans un fichier du dépôt. Seules l'adresse du projet et la clé **publishable** sont publiques.

## Étapes

| # | Étape | Qui | Détail |
|---|---|---|---|
| 1 | Créer un compte Supabase (offre gratuite) | Vous | https://supabase.com — inscription par e-mail ou GitHub |
| 2 | Créer le projet de préproduction | Vous | Nom proposé : `jeu-culture-preprod`. Région : la plus proche du Cameroun parmi celles proposées (Europe). Mot de passe de la base : le générer, le garder dans un gestionnaire de mots de passe |
| 3 | Appliquer les 32 migrations | Vous | Tableau de bord → **SQL Editor** : coller puis exécuter chaque fichier de `supabase/migrations/`, **un par un, dans l'ordre des noms**, de `20261204000100_profiles.sql` à `20261204003200_ai_reviewed_publication.sql`. S'arrêter à la première erreur et me la montrer. Ne jamais exécuter `supabase/seed` |
| 4 | Contrôler la base | Vous | Exécuter [verification-preproduction.sql](../infrastructure/verification-preproduction.sql) (lecture seule) : toutes les lignes « bloquant » doivent valoir `ok = true`. Me montrer le résultat |
| 5 | Créer votre compte administrateur | Vous | **Authentication → Users → Add user → Create new user** : votre adresse, un mot de passe, case **Auto Confirm User** cochée. Puis dans le SQL Editor : `select public.bootstrap_super_admin('<votre adresse>');` |
| 6 | Autoriser le back-office local | Vous | **Authentication → URL Configuration → Redirect URLs** : ajouter `http://localhost:5176` (préproduction uniquement) |
| 7 | Me donner les deux valeurs publiques | Vous | **Project Settings → API** : l'adresse du projet (`https://<ref>.supabase.co`) et la clé **publishable** (`sb_publishable_…`). Rien d'autre |
| 8 | Préparer et lancer le back-office | Claude | Écrire `apps/admin/.env.staging` (fichier jamais versionné), `npm run build -w apps/admin -- --mode staging`, puis `npm run preview -w apps/admin -- --port 5176 --strictPort` |
| 9 | Préparer les lots | Claude | `npm run content:export` : fichiers prêts à importer dans `exports/lots-import/` (21 questions du lot pilote, 18 UNESCO, 3 Constitution) |
| 10 | Importer les lots | Vous | Back-office → **Production de contenu** → **Importer un lot** : choisir le fichier, **Vérifier (aperçu)**, puis importer. Les questions arrivent en **brouillon** |
| 11 | Relire | Vous | Avec le [guide de relecture](../editorial/cycle-1/lot-pilote-ia/guide-relecture-21.md) : avis factuel et bilingue, 24 heures d'attente, validation, publication. Fait le 10/12/2026 pour les questions 1 à 3 du lot pilote |
| 12 | Bêta non relue (décision du 10/12/2026) | Claude puis vous | Appliquer `20261204003300_beta_unreviewed.sql` dans l'éditeur SQL (accord séparé). Claude lance `npm run content:auto-check -- <lot>` ; vous activez le mode, chargez le rapport dans **Production de contenu → Bêta : questions IA non relues**, vérifiez l'aperçu et confirmez. Seules les questions qui réussissent le contrôle automatique deviennent jouables, avec la mention « non relue » |

## Ce qui reste ensuite (procédure complète)

- Paramètres de la bêta et date de lancement : [parametres-preproduction.sql](../infrastructure/parametres-preproduction.sql).
- Sauvegarde de référence avant les paramètres ([preproduction-supabase.md](../infrastructure/preproduction-supabase.md), § 9).
- Publication du jeu sur Jouable, e-mails (Brevo), recette à deux comptes joueurs.
- Facultatif : maintien en activité par GitHub Actions (un projet gratuit inactif une semaine est mis en pause) ; créer les deux secrets du dépôt GitHub `SUPABASE_PREPROD_URL` et `SUPABASE_PREPROD_PUBLISHABLE_KEY` (valeurs publiques de l'étape 7).

## Points d'attention

- Les questions publiées ne sont **jouables** qu'une fois le jeu publié et relié à cette base.
- Le mode solo est actif dans la base dès la migration 32 ; il devra être désactivé avant l'ouverture publique (`admin_set_ai_solo_mode(false)`).
- Le mode « bêta non relue » (migration 33) est désactivé par défaut. S'il est activé, il **doit être désactivé avant l'ouverture publique** (bouton du back-office ou `admin_set_beta_unreviewed_mode(false)`) : toutes les questions non relues quittent alors le jeu.
- Le lot MINAT de 100 questions (`content/questions/ia/pilotes/`) et les 5 questions de Yaoundé ne font pas partie des lots exportés : ils ont leurs propres circuits (décisions séparées).
