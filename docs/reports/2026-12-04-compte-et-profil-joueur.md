# Rapport — Compte et création de profil joueur

**Date :** 4 décembre 2026 · **Suite de :** [Phase A](2026-12-04-phase-a-initialisation.md)

## 1. Ce qui a été réalisé
- **Couche compte du jeu** (`apps/game/src/account/`) :
  - `SupabaseAccountAdapter` : connexion et inscription par e-mail et mot de passe, Google OAuth, lecture du profil (RLS), liste des personnages de départ, disponibilité du pseudonyme et création du profil via `create_my_profile`. Aucune écriture directe dans `profiles`.
  - `MockAccountAdapter` : **mode simulé**, développement uniquement. Il imite les refus du serveur (pseudonyme pris ou réservé, profil en double, personnage inconnu), n'a aucune sécurité et n'enregistre rien.
  - Les erreurs SQL et Supabase Auth sont traduites en messages FR/EN. Un message brut n'est jamais affiché.
- **Écrans** : connexion/inscription, création de profil, accueil connecté (« Connecté en tant que … » et déconnexion). Le bandeau rouge « MODE SIMULÉ » s'affiche sur tous les écrans.
  - Pseudonyme : règles vérifiées pendant la saisie. Disponibilité vérifiée auprès du serveur 400 ms après la frappe ; les réponses périmées sont ignorées.
  - Région : **aucune valeur par défaut**, le joueur doit la choisir. L'écran rappelle qu'il ne s'agit pas forcément de sa région de résidence.
  - La langue choisie s'applique tout de suite. Un changement de langue garde la saisie.
- **Partagé** : la règle de choix du backend (`resolveBackendMode`) passe dans `packages/shared`. Le jeu et le back-office appliquent désormais la même règle (mode simulé interdit en production, clé secrète refusée).

## 2. Fichiers
Créés : `apps/game/src/account/{types,errors,mockAdapter,supabaseAdapter,profileForm,account.test}.ts`, `apps/game/src/ui/{chrome,auth,createProfile}.ts`, `apps/game/src/vite-env.d.ts`, `packages/shared/src/backendMode.ts`.
Modifiés : `apps/game/src/main.ts`, `apps/game/src/ui/home.ts`, `apps/game/src/i18n/{fr,en}.ts`, `apps/game/src/styles.css`, `apps/admin/src/auth/config.ts`, `packages/shared/src/index.ts`, `README.md`.

## 3. Tests
`npm run check` : TypeScript ✅ ; **102 tests sur 102** ✅ (+17 : formulaire de profil, vérification de disponibilité, traduction des erreurs, adaptateur simulé, mode backend) ; builds ✅.

Un test a révélé un vrai défaut, corrigé : une erreur PostgREST reçue comme objet simple n'était pas reconnue.

Navigateur (mode simulé) : inscription avec un mot de passe trop court → refus. Inscription valide → écran de profil. « Joueur237 » → « non disponible ». Envoi incomplet → erreurs de région et de personnage. Passage FR → EN → saisie conservée. Envoi → accueil connecté en anglais avec le message du pack de bienvenue. Aucune erreur console.

## 4. Limites connues
- **Rien n'est testé contre un vrai Supabase** : Google, e-mail de vérification, RLS réelle.
- La table `avatar_catalog` est vide. En mode réel, la création de profil est bloquée (message explicite) tant qu'aucun personnage de départ n'est ajouté.
- Pas encore de réinitialisation du mot de passe, ni de liaison Google ↔ e-mail.
- Bundle du jeu : 791 Ko (202 Ko compressés), contre 548 Ko avant : `@supabase/supabase-js` s'ajoute à Three.js. Un découpage en chargement différé est à prévoir.
- Le contenu du pack de bienvenue n'est pas crédité. Seul le marqueur « attribué une fois » existe.

## 5. Décisions qui attendent le porteur du projet
Reprises de la phase A, toujours ouvertes :
1. Règles de pseudonyme (3–20 caractères, accents, `_ - .`, noms réservés).
2. Délai de changement de pseudonyme (30 jours, paramétrable).
3. Durée de validité des invitations admin (72 h).
4. Un administrateur peut-il inviter des modérateurs ?
5. **Création d'un projet Supabase de développement**. C'est maintenant le principal blocage pour tester l'authentification réelle.

## 6. Prochaine petite tâche recommandée
Réinitialisation du mot de passe (demande, puis écran « nouveau mot de passe » au retour du lien). Ensuite, ajout des personnages de départ depuis le back-office. Ces deux tâches se testent pleinement dès qu'un projet Supabase de développement existe.
