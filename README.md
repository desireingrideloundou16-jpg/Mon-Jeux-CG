# Jeu de culture générale camerounais — monorepo

> Nom, logo et mascotte à définir. Référence fonctionnelle : cahier des charges V1.0 (mise à jour du 4/12/2026).
> Feuille de route officielle, état d'avancement et plan d'exécution : [DEVELOPMENT_ROADMAP.md](DEVELOPMENT_ROADMAP.md).

## Prérequis

| Outil | Version testée |
|---|---|
| Node.js | 26.14.0 (LTS) |
| npm | 11.21.3 |
| Git | 2.56.1 |

Aucun projet Supabase n'est nécessaire pour développer : les tests SQL tournent dans un PostgreSQL embarqué (PGlite).

## Installation et commandes

```powershell
npm install          # installe tout le monorepo
npm run dev:game     # jeu      → http://localhost:5173 (mode simulé sans Supabase : compte seulement)
npm run local:backend   # BACKEND LOCAL partagé → http://127.0.0.1:54329 (à lancer d'abord)
npm run dev:game:local  # jeu sur le backend local → http://localhost:5173
npm run dev:admin:local # back-office sur le backend local → http://localhost:5174
npm run local:reset     # efface la base locale (.localdb/) ; recréée au prochain démarrage
npm run dev:admin    # back-office → http://localhost:5174
npm test             # tous les tests (TS + SQL/RLS)
npm run typecheck    # vérification TypeScript des 3 paquets
npm run build        # builds de production du jeu et du back-office
                     # (échoue si du code du mode simulé s'y trouve : scripts/verify-prod-bundle.mjs)
npm run check        # typecheck + tests + builds
```

### Jouer une partie en local (sans Docker ni Supabase)

`npm run local:backend` démarre **une seule base** pour le jeu ET le back-office : un serveur Node (`scripts/local-backend/`) qui parle le protocole Supabase (auth, tables, fonctions, stockage) au-dessus d'un PostgreSQL PGlite enregistré sur disque (`.localdb/`, non versionné). Il applique les vraies migrations du dépôt (les nouvelles au démarrage suivant), les données de développement, la fiche Yaoundé (brouillon), des comptes de test (`scripts/local-backend/dev-accounts.json` : super-admin, admin, modérateur, joueur) et une **destination de démonstration explicitement fictive** (`demo-seed.mjs`). Les deux applications utilisent leurs adaptateurs Supabase habituels : une modification du back-office est visible dans le jeu après actualisation. Les droits (RLS), déclencheurs et récompenses s'exécutent dans la base, sous le rôle du client.

- Barèmes **validés le 08/12/2026** (18 paramètres, [décisions](docs/lancement/decisions-blocages.md)) : appliqués au backend local (`local-settings.json`) et préparés pour la préproduction dans [`parametres-preproduction.sql`](docs/infrastructure/parametres-preproduction.sql) (testé localement, non exécuté). Dans les migrations (donc sur une base neuve), ils restent **en attente** jusqu'à l'exécution autorisée de ce script.
- Données de démonstration : préfixes **réservés** (identifiant `demo-locale-…`, source « DÉMONSTRATION… », question « [DÉMO] … », notes « DÉMO LOCALE… »). La migration 0011 les **refuse** dans toute base qui n'est pas le backend local, et `content-sql.mjs` les refuse avant import.
- Sécurité : écoute sur 127.0.0.1 uniquement, origines `localhost` seulement ; le mode « local » est refusé dans un build de production et hors de la machine locale ; `verify-prod-bundle.mjs` échoue si l'adresse ou la clé du backend local se trouve dans un build. Connexion Google indisponible en local (adresse e-mail et mot de passe uniquement).

## Structure

```text
apps/game/        Jeu : TypeScript + Three.js + Vite
apps/admin/       Back-office : React + TypeScript + Vite (application séparée)
apps/landing/     Site de présentation statique (contenus légaux en projet, non publié)
                  (technologie proposée : Astro, voir DEVELOPMENT_ROADMAP.md, annexe G)
packages/shared/  Contrats partagés : langues, rôles admin, pseudonymes, régions, personnages, géographie, quiz
content/          Contenu réel sourcé (fiches de destinations, contours géographiques)
scripts/          Outils (dont content-sql.mjs : fiche → SQL d'import local)
supabase/
  migrations/     SQL versionné (jamais appliqué à distance sans accord)
  seed/           Données de développement non sensibles
  tests/          Tests des migrations et des règles RLS (PGlite)
  functions/      (vide) futures Edge Functions
docs/
  reports/        Rapports d'audit (dont la sonde Jouable.app)
  decisions/      Décisions d'architecture
```

## Configuration Supabase (facultative en local)

Copier `apps/game/.env.example` et `apps/admin/.env.example` en `.env.local` (non versionnés) avec un projet **de développement**. Seule la clé **publique** est autorisée dans ces fichiers ; le back-office refuse de démarrer s'il détecte une clé secrète.

Premier super administrateur : après avoir appliqué les migrations sur un projet (avec accord), créer et vérifier le compte, puis exécuter une seule fois dans l'éditeur SQL Supabase :

```sql
select public.bootstrap_super_admin('adresse-du-proprietaire@exemple');
```

La fonction refuse de s'exécuter s'il existe déjà un super administrateur et n'est appelable par aucun client.

## État réel des fonctionnalités

| Élément | État |
|---|---|
| Monorepo, scripts, builds | ✅ fonctionnel |
| Backend local unique (jeu + back-office, base sur disque, migrations du dépôt) | ✅ vérifié dans le navigateur : destination créée et publiée dans le back-office → visible dans le jeu après actualisation, dépubliée → retirée ; modérateur en lecture seule ; sessions conservées au rechargement. Développement uniquement |
| Progression : XP, Quiz Coins (journal des récompenses), niveau | ✅ calculés par le serveur, idempotents, aucune écriture client (migration 0011 + tests) ; **barèmes validés le 08/12/2026** (appliqués en local ; script de préproduction prêt, non exécuté) ; **non appliquée** à Supabase |
| Jeu : scène Three.js légère, qualité automatique, pause en arrière-plan, repli sans WebGL | ✅ fonctionnel (décor de démonstration, pas les graphismes finaux) |
| Jeu : écran d'accueil | 🟡 **provisoire** — « Continuer mon aventure » / « Reprendre ma partie » et vies, niveau, XP et Quiz Coins lus sur le serveur (`get_my_progress`, migration 0011 ; « À définir » tant que les seuils de niveaux ne sont pas fixés) ; raccourcis encore désactivés |
| Jeu : carte (contours sourcés, repères), liste, aperçu des destinations (12 rubriques), partie de quiz (chronomètre serveur, corrections, vies, score, réussite, progression, abandon, reprise après rechargement) | ✅ vérifié de bout en bout avec le backend local et par tests d'interface ; **non testé sur un vrai projet Supabase** ; seule destination jouable : la démo fictive (aucune destination réelle publiée) |
| FR/EN (jeu et back-office), changement à tout moment | ✅ fonctionnel ; parité des clés testée |
| Back-office : routes protégées, rôles, écrans connexion / invitation / administrateurs | ✅ interface ; ⚠️ sans Supabase configuré = **MODE SIMULÉ sans aucune sécurité** (bandeau rouge), limité au développement sur localhost et absent des builds de production |
| Pseudonymes : règles V1.0 définitives (lettres latines et camerounaises, chiffres ASCII, sosies refusés, unicité insensible à la casse / aux accents, noms réservés exacts) | ✅ migration 0004 + tests ; **non appliquée** à un projet Supabase ([décision](docs/decisions/2026-12-04-regles-pseudonymes.md)) |
| SQL : régions, profils, pseudonymes (délai configurable), historique | ✅ migrations + RLS testées localement ; **non appliquées** à un projet Supabase |
| SQL : rôles admin, invitations (jeton haché, expiration, révocation), suspension, journal d'audit | ✅ migrations + RLS testées localement ; **non appliquées** |
| Pack de bienvenue | 🟡 seul le marqueur « attribué une fois » existe ; le contenu sera crédité avec le module inventaire |
| Jeu : connexion / inscription (e-mail + mot de passe, Google) | 🟡 code branché sur Supabase Auth ; **non testé sur un vrai projet**. En mode simulé : parcours vérifié, Google indisponible |
| Jeu : création de profil (pseudonyme + disponibilité, région, langue, personnage) | 🟡 branché sur `create_my_profile` ; vérifié en mode simulé uniquement |
| Jeu : réinitialisation du mot de passe (lien par e-mail, nouveau mot de passe, autres appareils déconnectés) | 🟡 code branché sur Supabase Auth ; vérifié en mode simulé et par tests ; **non testé sur un vrai projet** ([décision](docs/decisions/2026-12-04-reinitialisation-mot-de-passe.md)) |
| Liaison Google ↔ e-mail ; mot de passe oublié côté back-office | ❌ pas encore |
| Moteur de quiz serveur : banque de questions (QCM, vrai/faux, photo ; FR/EN ; statut éditorial, versions, sources ; IA jamais officielle), parties de 5 questions, chronomètres et score contrôlés par le serveur, 4/5 pour réussir, vies (3, +1/30 min, pause à zéro), reprise après coupure, historique, statistiques, récompenses idempotentes | ✅ migration 0007 + tests ; **aucune question réelle**, pas d'écran ; bonus et récompenses à 0 tant que les valeurs ne sont pas fixées ; **non appliqué** à Supabase ([décision](docs/decisions/2026-12-04-moteur-de-quiz.md)) |
| Modèle géographique : départements, arrondissements, localités, destinations bilingues (4 sections, coordonnées sourcées et vérifiées), photos, sources, publication/dépublication, progression du joueur ; module d'accès du back-office | ✅ migration 0006 + tests ; **aucune donnée réelle saisie**, pas d'écran ni de carte ; **non appliquée** à Supabase ([décision](docs/decisions/2026-12-04-modele-geographique.md)) |
| Destinations : section du back-office (recherche, filtres, pagination ; fiche bilingue en 12 rubriques avec navigation, localisation, coordonnées sourcées, obligatoires et contrôlées par le serveur pour la carte et le parcours ; photos avec droits vérifiés ou en attente ; sources ; publication/dépublication ; parcours principal et alertes de cohérence) | ✅ migrations 0009 + 0010 + tests ; vérifiée en mode simulé ; **aucune donnée réelle** ; **non appliquées** à Supabase ([décision](docs/decisions/2026-12-04-destinations-back-office.md), [rubriques et coordonnées](docs/decisions/2026-12-04-rubriques-destinations.md)) |
| Destination pilote Yaoundé : fiche FR/EN sourcée (12 rubriques, dont l'annuaire INS 2024), 5 questions proposées en brouillon, contour réel de la région du Centre (OCHA/INC, CC BY-IGO), SQL d'import idempotent | 🟡 **brouillon non jouable** : coordonnées à vérifier par une personne, photos et questions à valider par une personne ; importé seulement en base de test ([rapport](docs/reports/2026-12-04-yaounde-pilote.md), [finalisation](docs/reports/2026-12-04-yaounde-finalisation.md)) |
| Banque de questions : section du back-office (recherche, filtres, pagination ; formulaire bilingue, 3 formats, image, sources ; brouillon → vérification → validée → publiée → archivée ; avis des modérateurs ; versions et comparaison ; IA jamais validée) | ✅ migration 0008 + tests ; vérifiée en mode simulé ; **aucune question réelle** ; **non appliquée** à Supabase ([décision](docs/decisions/2026-12-04-banque-de-questions-back-office.md)) |
| Personnages de départ : section « Personnages » du back-office (brouillon / actif / inactif, portrait, ordre, aperçu, journal) et choix ou changement par le joueur | ✅ migration 0005 + tests ; vérifié en mode simulé ; **non appliqué** à Supabase ; catalogue réel vide tant que les visuels ne sont pas fournis ([décision](docs/decisions/2026-12-04-personnages-de-depart.md)) |

## Règles

- Ne jamais versionner de `.env` ni de secret ; jamais de clé `service_role` dans le code client.
- Aucune migration distante, aucun déploiement, aucun push sans accord du porteur du projet.
- Exclus de la V1.0 : clans/équipes, forum. En attente : groupes thématiques.
