# Étape 7 — Préparation de l'infrastructure réelle

Tout a été vérifié localement : aucun service distant n'a été touché, rien n'a été déployé ni poussé.

**Procédures détaillées :**
- [mise-en-production.md](../infrastructure/mise-en-production.md)
- [authentification.md](../infrastructure/authentification.md)
- [sauvegardes.md](../infrastructure/sauvegardes.md)

## Migrations (0001 à 0026)
Les migrations ont été reconstruites dans l'ordre sur une base **neuve**, avec un schéma Storage émulé (`supabase/tests/migrations_rebuild.test.ts`).

**Inventaire :**

| Élément | Nombre |
|---|---|
| Tables | 70 |
| Fonctions | 282 et plus |
| Politiques RLS | 86 |
| Politiques Storage | 9 |
| Déclencheurs | 81 |
| Index | 132 |

**Invariants vérifiés :**
- numérotation sans trou ;
- clés étrangères validées ;
- `search_path` fixé sur toutes les fonctions `SECURITY DEFINER` ;
- aucune écriture anonyme ;
- aucune vue publique ;
- vérification du rôle dans chaque fonction `admin_*` ;
- fonctions anonymes limitées à `featured_photos` et `quiz_rules` ;
- `bootstrap_super_admin` interdit à `service_role`.

**État par migration :**

| État | Migrations |
|---|---|
| Prêtes | 0001–0004, 0006–0022, 0024 |
| Corrigée par une migration complémentaire | 0023 : droits anonymes sur trois fonctions d'administration, corrigés par 0025 |
| À surveiller | 0005 : le compartiment `avatars` d'une fonction retirée reste en place, sans aucun envoi possible (test) |
| Nouvelle | 0026 : cadre publicitaire |
| À vérifier sur un vrai projet | Création des compartiments et politiques Storage par `db push`. Elles sont ignorées sans erreur si le schéma Storage est absent. |

## Corrections et ajouts
- **Google annulé ou refusé :** le jeu ouvrait l'écran « mot de passe oublié ». Il revient désormais à la connexion avec un message clair.
- **Storage :**
  - les politiques n'avaient jamais été exécutées en test ; c'est désormais le cas (émulation du schéma) ;
  - un joueur ou un modérateur ne peut rien envoyer, modifier ou supprimer ;
  - un administrateur ne peut envoyer que sous le préfixe prévu ;
  - une photo publiée ne peut être ni remplacée ni supprimée ;
  - aucune liste des fichiers n'est possible.
- **Secrets :**
  - garde de build (`scripts/vite-build-guard.mjs`) : refuse le backend local, les valeurs secrètes, une configuration incomplète en déploiement ;
  - `scripts/check-secrets.mjs` : fichiers du dépôt et bundles ;
  - fichiers `.env.example` par environnement.
- **Publicités (migration 0026) :**
  - séances serveur, rappel de régie exécutable par `service_role` seulement, idempotence, plafonds, intervalle des interstitielles ;
  - récompenses : vie, Quiz Coins ou aide ;
  - fonction Edge sans régie (réponse 503) et interface client `NO_AD_PROVIDER` ;
  - tout est désactivé par défaut.
- **Sauvegardes :**
  - sauvegarde logique avec empreintes et restauration d'essai dans une base neuve ;
  - test reproductible, plus un essai réel sur le backend local : 72 tables, 1 422 lignes, empreintes identiques.
- **Observabilité :** les plantages du jeu sont comptés (code seulement) dans les statistiques existantes.
- **Configuration :** `supabase/config.toml` et en-têtes de sécurité (CSP, HSTS…). Le back-office n'est pas indexé.
- **Landing (`apps/landing`, créée) :**
  - pages statiques en français et en anglais : présentation, fonctionnement, modes, dix régions, FAQ ;
  - pages légales **en projet** ;
  - aucune date ni capture inventée.

## Vérifications

| Vérification | Résultat |
|---|---|
| TypeScript | OK (4 espaces de travail) |
| Tests | 73 fichiers, 751 tests, tous réussis |
| Builds de production (jeu, back-office, landing) | OK, exécutés l'un après l'autre |
| Contrôle des bundles | OK |
| Contrôle des secrets | OK |
| Build de déploiement sans configuration | Refusé, comme prévu |

## Reste à fournir ou à décider
- Projets Supabase de préproduction et de production, et leur plan de facturation.
- Identifiants Google OAuth.
- Fournisseur SMTP.
- Domaines et hébergeur, avec un contrôle d'accès pour le back-office.
- Régie publicitaire.
- Stockage des sauvegardes hors de Supabase.
- Textes légaux validés par un juriste ; contact.
- Nom définitif du jeu.
- Captures d'écran avec droits.
- **Décision Storage :** les compartiments sont publics, donc une photo en brouillon est lisible par quiconque connaît son adresse exacte (non listable). Deux options : un compartiment privé pour les brouillons, avec copie à la publication, ou accepter ce risque.
