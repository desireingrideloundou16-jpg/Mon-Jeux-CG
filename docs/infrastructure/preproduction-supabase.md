# Mise en service du projet Supabase de PRÉPRODUCTION — procédure pas à pas

> Procédure à dérouler **par le porteur du projet** (ou avec son accord, étape par étape). Rien n'a été
> exécuté sur un projet distant. Aucune valeur secrète ici. Détails de référence :
> [mise-en-production.md](mise-en-production.md), [authentification.md](authentification.md),
> [sauvegardes.md](sauvegardes.md), [publication-jouable.md](publication-jouable.md),
> [decisions-blocages.md](../lancement/decisions-blocages.md).

## 0. Décisions à prendre avant de commencer

| # | Décision | Effet |
|---|---|---|
| D1 | Offre Supabase et région d'hébergement | Création du projet (Postgres **17**, comme `config.toml`) |
| D2 | Voie d'application des migrations : CLI Supabase (à installer) **ou** éditeur SQL | Étape 3 |
| D3 | Adresse du jeu sur Jouable (`https://<nom>.jouable.app`) | Site URL, redirections, Google |
| D4 | Hébergement du back-office (gratuit : local ou Cloudflare Pages, voir [architecture-gratuite.md](architecture-gratuite.md)) | Redirections ; accès restreint |
| D5 | Fournisseur SMTP et adresse d'expédition (gratuit : Brevo, voir [architecture-gratuite.md](architecture-gratuite.md)) | E-mails réels (inscription, mot de passe) |
| D6 | Google OAuth pour la bêta : oui / plus tard | Étape 5 |
| D7 | Date officielle de lancement de la bêta | Script des 18 paramètres (saison 1) |

## 1. Valeurs à récupérer dans Supabase (Project Settings → API / Data API)

| Valeur | Où la mettre | Publique ? |
|---|---|---|
| Project URL `https://<ref>.supabase.co` | `VITE_SUPABASE_URL` | Oui |
| Clé **publishable** (`sb_publishable_…`, ou « anon » héritée) | `VITE_SUPABASE_PUBLISHABLE_KEY` | Oui |
| Référence du projet `<ref>` | CLI (`supabase link`) et URI de rappel Google | Oui |
| Clé **secret / service_role**, mot de passe de la base | **Nulle part dans le dépôt** ni dans un fichier `VITE_*` | **Non** |

## 2. Variables à renseigner (fichiers jamais versionnés)

| Fichier | Contenu |
|---|---|
| `apps/game/.env.staging` | `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` (fichier déjà créé, vide) |
| `apps/admin/.env.staging` | les **mêmes** valeurs que le jeu |
| `apps/landing/.env.staging` | `VITE_GAME_URL` = adresse Jouable (D3), seulement quand le jeu est ouvert |
| `supabase/.env` (voie CLI uniquement) | `SUPABASE_AUTH_SITE_URL` et `SUPABASE_AUTH_GAME_URL` = adresse Jouable ; `SUPABASE_AUTH_ADMIN_URL` ; identifiants Google si D6 |

Contrôles automatiques : la garde de build refuse une clé secrète, le backend local, une configuration
incomplète ou identique à la production ; `npm run check:secrets` contrôle le dépôt et les bundles.

## 3. Migrations (32 fichiers, dans l'ordre des noms)

Ordre = ordre alphabétique des fichiers `supabase/migrations/20261204000100_profiles.sql` …
`20261204003200_ai_reviewed_publication.sql`. Chaque fichier dépend des précédents ; ne jamais en sauter ni en
modifier un. Les données de développement (`supabase/seed`) ne sont **jamais** appliquées.

- **Voie CLI** : `supabase link --project-ref <ref>` puis `supabase db push` (sans `--include-seed`).
- **Voie éditeur SQL** : coller et exécuter chaque fichier, un par un, dans l'ordre ; s'arrêter à la
  première erreur.

Puis exécuter **[verification-preproduction.sql](verification-preproduction.sql)** (lecture seule) :
toutes les lignes « bloquant » doivent être `ok = true` (RLS sur toutes les tables, 3 fonctions
publiques seulement, `bootstrap_super_admin` fermé, compartiments `destinations`, `questions` et
`collections` **privés**, `avatars` public, 11 politiques Storage, aucune donnée « DÉMO »).

## 4. Authentification (Authentication → Sign In / Providers, URL Configuration, Rate limits)

- **URL Configuration**
  - Site URL : adresse Jouable (D3).
  - Redirect URLs : adresse Jouable ; domaine personnel s'il y en a un ; back-office (D4) ; plus tard,
    l'application Android : `<applicationId>://auth` (actuellement `cm.jeuculture.provisoire://auth`,
    et `cm.jeuculture.provisoire.dev://auth` pour l'APK de test). Jamais `localhost`.
- **E-mail** : inscription activée, **Confirm email** activé, double confirmation des changements
  d'adresse, changement de mot de passe sécurisé, mot de passe ≥ 8 caractères, OTP 3 600 s.
- **Sessions** : JWT 3 600 s, rotation des jetons de renouvellement (intervalle 10 s).
- **Limites** (comme `config.toml`) : e-mails 2/h sans SMTP (à relever avec SMTP), connexions /
  inscriptions 30, vérifications 30, renouvellements 150 ; inscriptions anonymes et SMS désactivées ;
  association manuelle d'identités désactivée.

## 5. Google OAuth (si D6) — détail dans [authentification.md](authentification.md)

Google Cloud : client « Application Web » ; origine JavaScript autorisée = adresse Jouable (et
domaine personnel) ; URI de redirection = `https://<ref>.supabase.co/auth/v1/callback`. Supabase :
fournisseur Google activé, ID et secret client saisis **dans le tableau de bord uniquement**.

## 6. E-mails (D5)

SMTP personnalisé (Authentication → Emails → SMTP Settings) avant d'inviter des testeurs ; adresse
d'expédition du domaine choisi ; modèles « Confirm signup » et « Reset password » rédigés en
français et en anglais. Les liens renvoient vers l'origine qui a fait la demande (jeu ou back-office).

## 7. Storage

Rien à créer à la main : les migrations créent les compartiments et leurs politiques (contrôle de
l'étape 3). Médias privés servis par liens signés temporaires. Ne jamais rendre un compartiment
public depuis le tableau de bord.

## 8. Mise en service, dans l'ordre

1. Projet créé (D1) → étape 3 → contrôle SQL.
2. Auth (étapes 4 à 6).
3. Premier administrateur : inscription dans le jeu, e-mail confirmé (à la main si pas encore de
   SMTP), puis `select public.bootstrap_super_admin('<adresse>');` dans l'éditeur SQL.
4. Paramètres : relire puis exécuter [parametres-preproduction.sql](parametres-preproduction.sql)
   avec la date D7 ; relancer le contrôle SQL (lignes « information » à `true`).
5. Sauvegarde de référence (section 9), puis contenu (Yaoundé, decisions-blocages §3).
6. `npm run build:jouable:staging` → import manuel sur Jouable ; `npm run build:staging` pour le
   back-office (hébergement à accès restreint).
7. Recette (section 10).

## 9. Sauvegarde et restauration (préproduction)

- Sauvegardes automatiques Supabase : selon l'offre choisie (D1) ; à vérifier dans Database → Backups.
- Avant l'étape 4 de la section 8, puis avant toute nouvelle migration : export des données
  (`supabase db dump --data-only` avec la CLI, ou `pg_dump`, outils à installer avec accord) avec la
  chaîne de connexion saisie par le porteur du projet, jamais stockée dans le dépôt ; copie des
  compartiments médias. L'outil du dépôt `scripts/backup/logical-backup.mjs` ne se connecte pas seul à
  un projet distant : il sert aux restaurations d'essai et aux contrôles d'empreintes.
- Restauration d'essai dans un projet **jetable**, comparaison des comptages et empreintes (procédure
  de [sauvegardes.md](sauvegardes.md)). **Jamais** de restauration d'une sauvegarde du backend local.

## 10. Recette de préproduction — deux comptes joueurs A et B (+ un administrateur)

☐ = à faire. Appareils : un ordinateur et au moins un téléphone. Les tests manuels détaillés
(Android, tournoi, publicité, exploitation) restent ceux de decisions-blocages §5.

**Comptes**
- ☐ A s'inscrit par e-mail : e-mail reçu, lien de confirmation, retour sur l'adresse Jouable.
- ☐ A crée son profil (pseudonyme, région, personnage) ; pseudonyme déjà pris refusé pour B.
- ☐ Connexion, déconnexion, session expirée puis reconnexion.
- ☐ Mot de passe oublié de bout en bout ; lien réutilisé ou expiré → message clair.
- ☐ B se connecte avec Google (si D6) : création du profil, reconnexion, annulation.

**Cloisonnement (RLS) entre A et B**
- ☐ A ne voit ni l'adresse e-mail, ni l'inventaire, ni les parties, ni les notifications de B.
- ☐ A ne peut modifier ni le profil ni le solde de B (console du navigateur : requête refusée).
- ☐ A (joueur) n'accède à aucune fonction du back-office : accès refusé.
- ☐ Visiteur non connecté : seuls les catalogues publics (régions, destinations publiées), les
  règles du quiz et les photos publiées sont lisibles.

**Jeu**
- ☐ Quiz d'aventure : bonne et mauvaise réponse ; XP et Quiz Coins versés une seule fois.
- ☐ Vies : perte sur erreur, régénération, achat d'une vie (100), solde insuffisant.
- ☐ Aides : 50/50 (50) et indice (30) ; récompense quotidienne deux jours de suite.
- ☐ Niveau franchi et récompense de niveau ; série quotidienne.
- ☐ Défi du jour : A et B, mêmes questions, classement (si 5 questions publiées).
- ☐ Classements national et régional (3 joueurs minimum dans une région).
- ☐ Duel différé : A défie B, les deux jouent, même résultat des deux côtés, récompense unique.
- ☐ Duel en direct sur deux appareils : invitation, compte à rebours, partie, égalité, abandon.
- ☐ Compétition / tournoi (4 comptes de l'équipe) ; collections et mini-jeux.

**Back-office et médias**
- ☐ Administrateur : connexion, invitation d'un modérateur, droits limités du modérateur.
- ☐ Photo en brouillon invisible pour A et pour un lien copié ; photo publiée visible, lien renouvelé.
- ☐ Statistiques alimentées ; aucune publicité affichée (aucune régie).

**Sécurité**
- ☐ Contrôle SQL de l'étape 3 relancé en fin de recette : toutes les lignes `ok`.
- ☐ `npm run check:jouable` sur le fichier importé ; console du navigateur sans erreur.
