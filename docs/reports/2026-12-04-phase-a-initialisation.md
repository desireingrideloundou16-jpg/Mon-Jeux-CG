# Rapport — Phase A : audit court et initialisation du dépôt

**Date :** 4 décembre 2026 · **Référence :** cahier des charges, mise à jour du 4/12/2026

## 1. État initial
- Aucun dépôt ni code existant pour ce jeu. Le projet « Kamerun Rush » (Téléchargements) n'a pas été touché.
- Outils : Node.js 26.14.0 LTS, npm 11.21.3 et Git 2.56.1. Node.js a été installé par le porteur du projet.
- Machine : Intel Core i5‑8365U, 16 Go de RAM, GPU Intel UHD 620.

## 2. Ce qui a été réalisé
- Dépôt Git initialisé (branche `main`, **aucun commit**), monorepo npm workspaces.
- `apps/game` : TypeScript + Three.js 0.187 + Vite 8. Contenu :
  - scène 3D bas-poly avec qualité automatique : estimation au démarrage, puis baisse si moins de 40 images/s ;
  - pause quand l'onglet est masqué, prise en compte de `prefers-reduced-motion`, repli sans WebGL ;
  - accueil provisoire avec emplacement photo réservé, FR/EN.
- `apps/admin` : React 19 + React Router 7 + Vite 8. Contenu :
  - routes protégées par rôle et écrans connexion / invitation / administrateurs / modération ;
  - adaptateur Supabase réel, et adaptateur **simulé** limité au développement et clairement signalé.
- `packages/shared` : langues, rôles admin, règles de pseudonyme, codes des régions.
- `supabase/migrations` : 2 migrations.
  - Profils : régions, paramètres, pseudonymes réservés, catalogue d'avatars, profils, historique de pseudonymes.
  - Accès admin : rôles, invitations, suspension, journal d'audit en ajout seul, amorçage unique du premier super administrateur.

## 3. Tests exécutés
`npm run check` : vérification TypeScript des 3 paquets ✅, **85 tests réussis sur 85** ✅, builds du jeu et du back-office ✅.

| Domaine | Tests |
|---|---|
| Partagé (langues, rôles, pseudonymes, régions) | 13 |
| Jeu (i18n FR/EN, qualité automatique) | 15 |
| Admin (mode d'auth, jeton, garde de routes, i18n) | 12 |
| SQL profils + RLS | 23 |
| SQL accès admin + RLS | 20 |
| Garde-fous du banc SQL | 2 |

Les tests SQL appliquent les vraies migrations dans PostgreSQL (PGlite). Ils reproduisent les rôles `anon` et `authenticated` et les privilèges par défaut de Supabase. Un test vérifie que cette émulation est bien permissive par défaut ; sans cela, les tests « accès refusé » ne prouveraient rien.

Vérification manuelle dans le navigateur :
- jeu : scène 3D affichée, passage FR/EN, aucune erreur console ;
- back-office : bandeau de mode simulé, connexion, retour vers la page demandée, rôle modérateur → « Accès refusé » et menu masqué.

## 4. Limites connues
- **Migrations non appliquées à un vrai Supabase.** L'émulation ne couvre pas tout Supabase Auth : connexion Google, liaison de fournisseurs, e-mails.
- Les classes `[[:alnum:]]` acceptent les accents dans PGlite. Il faudra le confirmer sur la base Supabase réelle, qui peut utiliser une autre locale.
- Pas encore de limitation de débit sur les fonctions (pseudonymes, invitations). Prévue avec les Edge Functions ou la configuration Supabase.
- Bundle du jeu : 548 Ko (138 Ko compressé), surtout Three.js. Le découpage viendra avec les scènes réelles.
- La liaison Google ↔ e-mail sans doublon (§19.3) dépend de la configuration Supabase Auth. Elle n'est pas encore testée.
- Compatibilité Jouable.app (fichier unique, CSP) : toujours non vérifiée. Voir la [sonde](jouable/sonde-jouable.html) et l'[audit du 4/12](2026-12-04-audit-jouable.md).

## 5. Décisions qui attendent le porteur du projet
1. **Règles de pseudonyme** proposées : 3 à 20 caractères, lettres accentuées, chiffres, `_ - .`, plus une liste de noms réservés. À valider.
2. **Délai de changement de pseudonyme** : 30 jours, paramétrable, comme proposé dans le cahier des charges. À confirmer.
3. **Durée de validité d'une invitation admin** : 72 h par défaut, 1 h à 7 jours possibles. À valider.
4. Seul le super administrateur peut inviter, y compris des modérateurs. Un administrateur doit-il aussi pouvoir inviter des modérateurs ?
5. Création d'un **projet Supabase de développement** pour tester l'authentification réelle.

## 6. Prochaine petite tâche recommandée
Écran de **création de profil** dans le jeu (pseudonyme avec vérification de disponibilité, région représentée, langue, personnage de départ), branché sur `create_my_profile`. Il sera testé avec un projet Supabase de développement dès qu'il existe, en mode simulé signalé sinon.
