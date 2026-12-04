# Rapport — Revue technique : compte et création de profil

**Date :** 4 décembre 2026 · **Objet :** [compte et profil joueur](2026-12-04-compte-et-profil-joueur.md)
**Méthode :** chaque point a été vérifié par une tentative réelle (base PostgreSQL de test, builds Vite, navigateur). Seuls les défauts reproduits ont été corrigés. Aucun projet Supabase n'a été créé, aucune migration distante lancée, rien n'a été déployé.

## 1. Synthèse

| # | Point vérifié | Verdict avant revue | Après correction |
|---|---|---|---|
| 1 | Mode simulé jamais en production | ❌ **Défaut** | ✅ |
| 2 | Création de profil protégée côté serveur | ✅ protégée ; ⚠️ codes d'erreur bruts | ✅ |
| 3 | Doublons et noms réservés contrôlés par la base | ✅ doublons ; ❌ **noms réservés contournables** | ✅ |
| 4 | Pack de bienvenue attribué une seule fois | ✅ garanti par la base ; ⚠️ erreur brute en cas de course | ✅ |
| 5 | Aucune perte de saisie (langue, erreurs) | ❌ **mot de passe effacé** | ✅ |
| 6 | Tests des échecs et des contournements | ⚠️ insuffisants | ✅ 102 → 153 tests |

## 2. Défauts confirmés et corrections

### D1 — Le mode simulé pouvait s'activer dans un build déployé (point 1)
- **Constat :** le choix du mode simulé reposait uniquement sur `import.meta.env.DEV`. Un build lancé avec `NODE_ENV=development` donne `DEV = true` (vérifié avec Vite 8). Déployé sans configuration Supabase, ce build passait en mode simulé, **sans aucune sécurité**. De plus, le code simulé était livré dans **tous** les builds de production, jeu et back-office.
- **Correction :**
  - le mode simulé exige maintenant aussi une page servie depuis la machine locale (`localhost`, `127.0.0.1`, `::1`, `*.localhost`) ;
  - le module simulé n'est chargé qu'en développement : le code est absent des builds de production ;
  - `npm run build` lance maintenant `scripts/verify-prod-bundle.mjs`, qui **fait échouer le build** si du code simulé y est trouvé.
- **Vérifié :** un build `NODE_ENV=development` est rejeté par le script (code de sortie 1). Le build normal passe. Le mode simulé fonctionne toujours en local, dans le jeu comme dans le back-office.

### D2 — Noms réservés contournables, et non garantis par la base (point 3)
- **Constat :** ces pseudonymes étaient acceptés par le serveur :
  - accents ou casse : `Ádmin`, `ADMÍN`, `Stäff`, `Suppört` ;
  - sosies visuels : `аdmin` (« а » cyrillique), `ｓｕｐｐｏｒｔ` (pleine chasse) ;
  - chiffres non latins : `١٢٣abc`.

  De plus, une écriture hors des fonctions (futur back-office, accès privilégié) pouvait enregistrer `admin` : la base elle-même ne contrôlait rien.
- **Correction** (nouvelle migration `20261204000300_profile_hardening.sql`, les deux premières sont inchangées) :
  - comparaison des noms réservés **sans accents ni casse** ;
  - alphabet limité aux **lettres latines**, accents compris, et aux chiffres ASCII. Les lettres des langues camerounaises (ɓ ɗ ə ɛ ɔ ŋ) restent acceptées. Les mêmes plages sont appliquées côté client (`packages/shared`) ;
  - **déclencheur en base** qui refuse tout nom réservé, quelle que soit la voie d'écriture (création, renommage, accès privilégié).
- **Doublons :** ils étaient déjà garantis par l'index unique `lower(pseudonym)`. La comparaison reste inchangée : voir la décision 1.

### D3 — Perte du mot de passe saisi (point 5)
- **Constat :** sur l'écran de connexion et d'inscription, changer de langue ou recevoir une erreur reconstruisait le formulaire et **effaçait le mot de passe**. Les autres champs (e-mail, pseudonyme, région, langue, personnage) étaient déjà conservés.
- **Correction :**
  - le mot de passe est gardé **en mémoire uniquement**, jamais dans un stockage du navigateur ni dans le HTML ;
  - il est effacé après une connexion réussie ou à la sortie de l'écran ;
  - les listes déroulantes sont restaurées par propriété DOM après chaque rendu.

### D4 — Codes d'erreur bruts dans les cas limites (points 2 et 4)
- **Constat :** les protections tenaient, mais la réponse au joueur n'était pas traduite.
  - **Courses simultanées** : la clé primaire (un profil par compte) et l'index unique des pseudonymes bloquaient bien le doublon. Le joueur recevait pourtant « duplicate key… profiles_pkey », que l'interface affichait comme une erreur inconnue.
  - **Langue `NULL`** : elle renvoyait une erreur technique « not-null ».
- **Correction :** `create_my_profile` et `change_my_pseudonym` traduisent ces conflits en `profile_already_exists` et `pseudonym_taken`. Les paramètres manquants renvoient leur code métier.

## 3. Points vérifiés sans défaut
- **Création de profil :**
  - réservée aux comptes connectés : le rôle anonyme n'a aucun droit d'exécution ;
  - l'identifiant vient toujours du jeton (`auth.uid()`), jamais d'un paramètre ;
  - aucune insertion, suppression ni modification directe de `profiles`, en dehors de la langue ;
  - fonctions en `security definer` avec `search_path` vide.
- **Pack de bienvenue :**
  - un seul profil par compte (clé primaire), donc un seul marqueur ;
  - le marqueur n'est pas modifiable par le joueur ;
  - le joueur ne peut pas supprimer son profil pour en recréer un ;
  - les requêtes répétées ne changent ni le marqueur ni sa date.
- **Pseudonyme :** échappé avant tout affichage. Un test confirme qu'une tentative d'injection HTML est neutralisée.

## 4. Tests ajoutés (153 au total, tous réussis)

| Fichier | Tests | Contenu |
|---|---|---|
| `supabase/tests/profile_hardening.test.ts` | 29 | noms réservés accentués, sosies, écriture privilégiée, renommage, paramètres manquants ou falsifiés, personnage désactivé, jeton sans utilisateur, courses simultanées (même compte, même pseudonyme, renommage), requêtes répétées, suppression interdite, fonctions internes inaccessibles |
| `packages/shared/src/backendMode.test.ts` | 13 | mode simulé refusé hors localhost, en production et avec une configuration partielle ; alphabet des pseudonymes |
| `apps/game/src/ui/forms.test.ts` | 9 | saisie conservée lors d'un changement de langue et après une erreur (serveur ou locale), mot de passe jamais dans le HTML et effacé après connexion, injection HTML |

**Limite de méthode :** PGlite n'ouvre qu'une seule connexion. Les courses sont simulées par un déclencheur de test qui insère la ligne « concurrente » exactement entre les vérifications et l'insertion. C'est la même fenêtre qu'une vraie course, mais ce n'est pas un test multi-connexion réel. À refaire sur le projet Supabase de développement.

**Vérification manuelle (navigateur, mode simulé) :**
- jeu : e-mail et mot de passe conservés après un passage EN → FR ; `Ádmin` affiché « non disponible » ; `аdmin` refusé pour caractères non autorisés ;
- back-office : mode simulé et sélecteur de rôle fonctionnels ;
- aucune erreur console.

**Outil ajouté :** `happy-dom` 21.0.4, en développement uniquement, pour les tests d'interface. La version 20 installée d'abord avait une faille de gravité haute et a été remplacée. `npm audit` : 0 vulnérabilité.

## 5. Décisions qui attendent le porteur du projet
1. **Pseudonymes quasi identiques entre joueurs :** `Mbappé_237` et `Mbappe_237` peuvent coexister. Faut-il les considérer comme le même pseudonyme (sans accents) pour éviter l'usurpation ? Ma recommandation est oui ; c'est une ligne à changer dans l'index unique.
2. **Variantes de noms réservés :** `admin_237`, `Adm1n` et `support.officiel` sont acceptés, car la liste porte sur des noms exacts. Faut-il refuser tout pseudonyme qui *contient* un mot réservé ?
3. **Alphabet latin uniquement :** c'est la nouvelle règle appliquée pour bloquer les sosies. À confirmer avec les règles de pseudonyme encore en attente.
4. **Connexion anonyme Supabase :** elle doit rester **désactivée**, comme par défaut. Sinon un visiteur anonyme obtiendrait le rôle `authenticated` et pourrait créer un profil, donc un pack de bienvenue. À vérifier lors de la création du projet Supabase.
5. Décisions précédentes toujours ouvertes : règles et délai de pseudonyme, durée des invitations, droits d'invitation des administrateurs, création du projet Supabase de développement.

## 6. Fichiers
Créés :
- `supabase/migrations/20261204000300_profile_hardening.sql`
- `supabase/tests/profile_hardening.test.ts`
- `packages/shared/src/backendMode.test.ts`
- `apps/game/src/ui/forms.test.ts`
- `scripts/verify-prod-bundle.mjs`
- ce rapport

Modifiés :
- `packages/shared/src/{backendMode,pseudonym}.ts`
- `apps/game/src/{main.ts, ui/auth.ts, ui/createProfile.ts, account/mockAdapter.ts, account/account.test.ts, i18n/fr.ts, i18n/en.ts}`
- `apps/admin/src/{main.tsx, App.tsx, auth/types.ts, auth/auth.test.ts}`
- `package.json`, `package-lock.json`, `vitest.config.ts`, `README.md`

## 7. Prochaine étape
Réinitialisation du mot de passe, comme convenu.
