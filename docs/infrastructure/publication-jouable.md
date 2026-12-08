# Publication web sur Jouable.app (fichier HTML autonome)

Jouable.app publie un jeu à partir d'**un seul fichier HTML** (CSS et JavaScript intégrés), servi à
l'adresse `<nom>.jouable.app`. Le jeu y est publié **tel quel** : même code, mêmes fonctionnalités,
même configuration Supabase que le build web classique. Seul l'emballage change.

## 1. Commandes

| Commande | Rôle |
|---|---|
| `npm run build:jouable` | Fichier autonome **production** (`apps/game/.env.production`) |
| `npm run build:jouable:staging` | Fichier autonome **préproduction** (`apps/game/.env.staging`) |
| `npm run check:jouable` | Contrôle du fichier produit (lancé aussi à la fin du build) |

Résultat : `apps/game/dist-jouable/index.html`, **un seul fichier**, jamais versionné
(`dist-jouable/` est dans `.gitignore`). Le build classique (`apps/game/dist`) n'est pas modifié.
Aucune commande ne publie quoi que ce soit : l'import sur Jouable est manuel.

## 2. Fonctionnement (`scripts/build-jouable.mjs`)

1. Refuse le build si `apps/game/public` contient une ressource autre que `_headers` (elle ne serait
   pas dans le fichier). À ce jour : aucune (sons générés dans le navigateur, aucun modèle 3D,
   photos servies par Supabase Storage).
2. Vérification TypeScript du jeu.
3. Build Vite avec **la configuration du jeu** (`apps/game/vite.config.ts`, garde de build
   comprise, `JCC_DEPLOY_BUILD=1`) et, en plus : `codeSplitting: false` (scène 3D et chargeur glTF
   regroupés dans le script principal), CSS en un seul bloc, aucun dossier public copié.
4. Intégration du script et de la feuille de style dans `index.html` (`scripts/single-file.mjs`,
   `inlineBuild`) ; balise `<meta name="jcc-build" content="jouable-<mode>">`.
5. Contrôle (`scripts/check-jouable.mjs`) : un seul fichier ; aucun `<script src>`, aucune feuille
   liée, aucun `import("./…")`, aucune référence `/assets/` ; aucun code du mode simulé ni du
   backend local ; **aucun code publicitaire** ; aucun secret ; présence de l'adresse Supabase de
   l'environnement indiqué.

Sans `VITE_SUPABASE_URL` et `VITE_SUPABASE_PUBLISHABLE_KEY` dans `.env.<mode>`, le build s'arrête
avec un message explicite et ne produit aucun fichier. Seule la clé **publique** est acceptée.

## 3. Ce qui reste distant

Uniquement le projet Supabase de l'environnement (API, authentification, Storage) : requêtes HTTPS.
Les duels n'utilisent pas de WebSocket : l'état est actualisé par requêtes régulières.

## 4. Différences avec l'hébergement classique

- `public/_headers` (CSP, HSTS, `frame-ancestors`) **ne s'applique pas** : c'est Jouable qui sert le
  fichier et fixe ses en-têtes.
- **Publicité** : aucune régie ni code Jouable dans le fichier. Ne coller aucun code dans l'onglet
  « Publicité » de Jouable sans décision : il s'afficherait aussi pendant les parties, contrairement
  à la règle « publicités hors parties » (voir `publicite-web-android.md`). L'architecture
  publicitaire du jeu est inchangée.

## 5. Avant l'import manuel

1. Projet Supabase de l'environnement visé créé, migrations du dépôt appliquées (décision et
   opération humaines).
2. `apps/game/.env.<mode>` rempli (adresse + clé publique).
3. Supabase → Authentication → URL Configuration : ajouter `https://<nom>.jouable.app` (et le
   domaine personnel s'il y en a un) aux adresses de redirection autorisées ; fournisseur Google
   configuré avec ce projet. Le jeu utilise `location.origin` comme adresse de retour.
4. `npm run build:jouable` (ou `:staging`), puis importer `apps/game/dist-jouable/index.html` dans
   Jouable (« Publier un jeu »), choisir le nom et l'adresse.
5. Tester en ligne : inscription, connexion e-mail et Google, carte, quiz, duels, sur ordinateur
   et téléphone.
6. Mise à jour : rebâtir et coller la nouvelle version, qui garde la même adresse.

## 6. Vérification locale effectuée (sans préproduction)

Un fichier autonome construit avec **les mêmes options et la même fonction d'intégration**, mais
pointant vers le backend local (variante de test hors dépôt, mode développement, seul cas où le jeu
accepte ce backend), servi **seul** par un serveur qui refuse toute autre ressource :
démarrage sans erreur, scène 3D (module autrefois chargé à la demande), connexion e-mail/mot de
passe, reprise de partie, réponses validées par le serveur, carte interactive, duel en direct
envoyé et liste actualisée automatiquement, rechargement sur une adresse quelconque, affichage
mobile, bouton Google renvoyant vers `location.origin`. **Non vérifié** faute de préproduction :
le fichier de production réel, Google réel, l'hébergement Jouable lui-même.
