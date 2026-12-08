# Mise en production : environnements, configuration et procédure

> Rien dans ce document ne s'exécute sans l'accord explicite du porteur du projet.
>
> Toute commande qui touche un projet distant est marquée **[AUTORISATION]**.
>
> Aucune valeur secrète ne figure ici.

## 1. Environnements

| Environnement | Données | Jeu / back-office | Variables |
|---|---|---|---|
| Développement local | Backend local du dépôt (PGlite, `npm run local:backend`) | `npm run dev:game:local`, `npm run dev:admin:local` | Aucune (injectées par `--mode localdb`, refusé en build) |
| Tests | Bases PGlite éphémères créées par `npm test` | — | Aucune |
| Préproduction | Projet Supabase **dédié** « préproduction » | `npm run build:staging` | `apps/*/.env.staging` |
| Production | Projet Supabase **dédié** « production » | `npm run build:deploy` | `apps/*/.env.production` |

Règles :

- **Un projet Supabase par environnement.** Le jeu et le back-office d'un même environnement utilisent le même projet, avec la même URL et la même clé publique. Il n'existe jamais de seconde base concurrente.
- **Côté navigateur, seule la clé publique** (`VITE_SUPABASE_PUBLISHABLE_KEY`) est utilisée. La clé `service_role` ne sort jamais du tableau de bord Supabase et des secrets des fonctions Edge.
- **Gardes de build :**
  - `scripts/vite-build-guard.mjs` refuse le backend local, le mode `localdb`, toute valeur secrète dans une variable `VITE_*`, et toute configuration incomplète pour `build:deploy` et `build:staging`.
  - `scripts/verify-prod-bundle.mjs` contrôle l'absence de code simulé et de configuration locale dans les bundles.
  - `scripts/check-secrets.mjs` contrôle les secrets dans les fichiers versionnés et dans les bundles.

## 2. Variables

| Fichier (jamais versionné) | Variables |
|---|---|
| `apps/game/.env.<mode>` | `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` |
| `apps/admin/.env.<mode>` | les mêmes valeurs que le jeu du même environnement |
| `apps/landing/.env.<mode>` | `VITE_GAME_URL` (vide tant que le jeu n'est pas ouvert) |
| `supabase/.env` (CLI) | `SUPABASE_AUTH_SITE_URL`, `SUPABASE_AUTH_GAME_URL`, `SUPABASE_AUTH_ADMIN_URL`, identifiants Google |
| Secrets des fonctions Edge | `AD_PROVIDER`, `AD_CALLBACK_SECRET` (avec `supabase secrets set`) **[AUTORISATION]** |

Les modèles sont les fichiers `.env.example` de chaque dossier.

## 3. Domaines et adresses de retour (à définir)

| Application | Domaine proposé | À reporter dans |
|---|---|---|
| Landing | `exemple.org` *(à choisir)* | hébergeur |
| Jeu (première publication : Jouable) | `https://<nom>.jouable.app` *(à choisir)*, domaine personnel facultatif | Supabase Auth : Site URL et Redirect URLs ; Google : origine JavaScript |
| Back-office | `admin.exemple.org` *(à choisir)* | Supabase Auth : Redirect URLs |
| Application Android | `<applicationId>://auth` (provisoire : `cm.jeuculture.provisoire://auth`, `.dev` pour l'APK de test) | Supabase Auth : Redirect URLs |

Procédure de préproduction pas à pas : [preproduction-supabase.md](preproduction-supabase.md).

Les applications renvoient les liens e-mail et Google vers leur propre origine (`location.origin`). Chaque origine doit donc figurer dans les Redirect URLs du projet Supabase, comme dans `supabase/config.toml` (`additional_redirect_urls`).

## 4. En-têtes de sécurité, CORS et médias

- **Fichiers d'en-têtes :** `apps/game/public/_headers`, `apps/admin/public/_headers` et `apps/landing/public/_headers`, au format Cloudflare Pages et Netlify. Avec un autre hébergeur, reprendre les mêmes valeurs.
- **En-têtes appliqués :** CSP stricte (aucun script externe), HSTS, `nosniff`, `frame-ancestors 'none'`, `Permissions-Policy`.
- **Vérification locale :** les bundles servis avec ces en-têtes s'exécutent sans violation de CSP, pour la landing et le jeu.
- **Back-office :**
  - en-tête `X-Robots-Tag: noindex` et `robots.txt` qui interdit tout ;
  - **à protéger en plus par un contrôle d'accès de l'hébergeur** (accès par identité ou liste d'adresses). Il ne doit pas être publié comme une application ouverte.
  - Les droits réels sont de toute façon vérifiés par la base, à chaque requête.
- **CORS :** l'API Supabase accepte toutes les origines. La sécurité repose sur la clé publique, la RLS et les fonctions. Le rappel publicitaire est un appel de serveur à serveur, donc sans CORS.
- **Médias (migration 0027) :** les compartiments `destinations`, `questions` et `collections` sont **privés**. Le jeu et le back-office demandent des liens signés temporaires (`/storage/v1/object/sign/...`, même hôte `https://<projet>.supabase.co`, déjà autorisé dans `img-src`). Un lien n'est signé que pour un média publié aux droits vérifiés, ou pour l'équipe éditoriale (modérateur et plus). Les fichiers existants ne sont ni déplacés ni supprimés.

## 5. Procédure de première mise en production [AUTORISATION à chaque étape]

1. Créer les projets Supabase de préproduction et de production : **aucune facturation sans accord**.
2. `supabase link --project-ref <préproduction>`.
3. `supabase db push` : applique les 30 migrations dans l'ordre. Les données de développement (`seed`) ne sont jamais poussées (ne jamais utiliser `--include-seed`), et la base refuse tout contenu marqué « DÉMO » hors du backend local. Après la migration, exécuter le contrôle en lecture seule `docs/infrastructure/verification-preproduction.sql` et vérifier que les compartiments `destinations`, `questions` et `collections` sont bien **privés** et portent les politiques `media_staff_read` et `media_published_read`.
4. Créer le premier super-administrateur avec `bootstrap_super_admin`. Cette fonction n'est exécutable que depuis l'éditeur SQL, ni par les clients ni par `service_role`.
   - Elle exige un compte dont l'e-mail est **confirmé** (`confirmed_user_not_found` sinon). La personne s'inscrit d'abord dans le jeu. Si l'envoi d'e-mails n'est pas encore configuré, confirmer ce compte à la main dans le tableau de bord (Authentication → Users), puis exécuter la fonction.
   - Une seule fois par projet : un second appel est refusé (`super_admin_already_exists`).
4 bis. Saisir les **paramètres de jeu validés** le 08/12/2026 (18 entrées de `app_settings`, voir `docs/lancement/decisions-blocages.md`, section 1) avec le script relu **`docs/infrastructure/parametres-preproduction.sql`**, exécuté dans l'éditeur SQL du projet de préproduction, après accord écrit du porteur du projet. Aucune interface ne modifie ces paramètres.
   - Avant l'exécution : renseigner `c_lancement_beta` (date officielle de lancement de la bêta). Le script en déduit le début de la saison 1 (le lundi de cette date, ou le lundi suivant, à 00:00 Douala) et **refuse** de s'exécuter sans date ou avec une date passée. `c_sans_saison = true` configure les 17 autres paramètres en laissant les saisons désactivées ; relancer ensuite avec la date.
   - Le script travaille en une seule transaction : il vérifie les 18 clés, les références (badges, trophée, objets) et les montants, active les trois badges de série de la migration 0029, écrit les valeurs, puis les contrôle avec les fonctions du serveur. À la moindre erreur, rien n'est modifié. Il refuse d'écraser une valeur qui n'est ni « en attente » ni la valeur validée.
   - Résultat attendu : une ligne par paramètre et par badge dans le compte rendu final ; aucune erreur `parametres_refuses`.
   - Ne jamais copier `scripts/local-backend/local-settings.json` : il ne sert qu'au backend local (sa date de saison est une date de test).
   - Tant qu'un paramètre reste « en attente » (null ou zéro), la fonction correspondante reste fermée ou sans récompense.
5. Configurer Auth (voir `authentification.md`), puis `supabase config push` ou le tableau de bord.
6. Contrôle de recette en préproduction :
   - inscription, confirmation, connexion, Google ;
   - parcours de jeu ;
   - back-office ;
   - restauration d'essai (voir `sauvegardes.md`).
7. Construire avec `npm run build:staging`, puis `npm run build:deploy` ; publier les dossiers `dist` chez l'hébergeur choisi.
   - Ces builds refusent : le backend local, une clé secrète dans une variable `VITE_*`, une configuration incomplète, une adresse ou une clé Supabase venue de `.env` / `.env.local` (communs à tous les modes) et une adresse ou une clé identique en préproduction et en production.
   - `supabase/config.toml` ne contient aucune adresse `localhost` : il peut être poussé tel quel, avec les variables de `supabase/.env.example` renseignées pour l'environnement visé (adresses https ; le modèle les laisse vides pour qu'aucune adresse `localhost` ne soit poussée).
   - Landing : `VITE_SITE_URL` (adresse définitive) active l'indexation, l'adresse canonique et le sitemap ; vide, les pages restent « noindex ».
8. Refaire les étapes 2 à 7 en production, après validation de la préproduction.

## 6. Observabilité (outils existants, sans service externe)

| Besoin | Où regarder |
|---|---|
| Disponibilité du backend | Tableau de bord Supabase (statut, requêtes). Sonde HTTP possible sur la fonction publique `quiz_rules` (aucune donnée de joueur). |
| Erreurs serveur, authentification, stockage | Journaux du projet Supabase (Logs : API, Auth, Storage, Edge Functions). |
| Erreurs vues par les joueurs, plantages du jeu | Back-office → Statistiques → « Erreurs affichées aux joueurs » (codes `js_error` et `js_unhandled` pour les plantages, codes métier pour le reste). Sans message, sans adresse IP, plafonné à 50 par joueur et par jour. |
| Échecs de transactions et resynchronisation | Codes d'erreur économie et quiz dans les statistiques. Grand livre `reward_ledger` avec clés d'idempotence. |
| Abandons et écrans de sortie | Back-office → Statistiques → « Qualité ». |
| Performance | Tableau de bord Supabase (temps de requête). Côté jeu : qualité graphique automatique. Aucune mesure de terrain collectée. |

Aucun outil payant ou externe (Sentry, Datadog…) n'est branché. Un tel branchement demanderait une autorisation et une mise à jour de la politique de confidentialité.
