# Application Android (Google Play)

État au 08/12/2026 : **le projet Android est prêt mais n'a pas encore été compilé.**

- Le projet est créé avec Capacitor 9.1 dans `apps/android`.
- L'application embarque le jeu de `apps/game` et utilise des fonctions natives.
- Java et le SDK Android ne sont pas installés sur la machine de développement. Aucun APK ni AAB n'a donc été produit, et l'application n'a jamais tourné sur un téléphone ou un émulateur.
- Rien n'est publié.

## 1. Architecture retenue

```
apps/game      jeu (Vite + TypeScript + Three.js) : MÊME code pour le navigateur et Android
  src/platform/native.ts   couche native (sans effet dans un navigateur)
  src/platform/back.ts     bouton Retour → navigation existante du jeu
apps/android   application Android (Capacitor), fichiers séparés des applications web
  app.config.mjs           identifiant et nom PROVISOIRES, configurables
  capacitor.config.ts      jeu embarqué (www/), https, aucun site distant
  scripts/build-web.mjs    build du jeu (préproduction ou production) → www/ → cap sync
  scripts/gradle.mjs       APK / AAB, après vérification de Java et du SDK
  scripts/check-android.mjs contrôles sans Java : configuration, publicité, secrets, APK/AAB
  android/                 projet Gradle natif (généré par Capacitor puis adapté)
```

- **Le jeu n'est pas une page web distante.** Le build du jeu est copié **dans** l'application et servi localement (`https://localhost`). La configuration n'a aucun `server.url`, et ce point est vérifié par `check-android`.
- **Le code du jeu est commun.** Dans l'application, `window.Capacitor` donne accès aux plugins natifs. Dans un navigateur, il est absent et la couche native ne fait rien. Le build web ne contient aucun module Capacitor.
- **Les adaptateurs de chaque plateforme restent indépendants :**
  - publicité : `ads/androidBridge.ts` pour l'application, `ads/webProviders.ts` pour le web ;
  - authentification : plateforme web par défaut, plateforme Android injectée par `main.ts`.

## 2. Compatibilité étudiée

| Point | Constat | Traitement |
|---|---|---|
| Vite, chemins de build | Build statique, chemins absolus `/assets/...` compatibles avec `https://localhost/` | Build normal du jeu, sortie dans `apps/android/www` |
| Three.js, WebGL | La vue Android (Chromium) prend en charge WebGL ; le jeu détecte déjà l'absence de WebGL et reste jouable sans scène 3D. Il choisit aussi un niveau de qualité selon la mémoire et les cœurs | Inchangé. À mesurer sur de vrais téléphones (§7) |
| Authentification Supabase | Les liens de retour (`location.origin`) donneraient `https://localhost` dans l'application. Google refuse la connexion dans une vue intégrée | Lien profond `<applicationId>://auth`. La connexion Google s'ouvre dans un onglet du navigateur (Custom Tabs). Le lien reçu ouvre la session (jetons ou code) |
| Sessions | Les jetons sont stockés dans le stockage local de la vue, qui persiste entre deux lancements | `allowBackup=false` : la session n'est jamais copiée dans une sauvegarde ni restaurée sur un autre appareil |
| Préférences | Stockage local (langue, son, écran d'accueil) | Inchangé (persistant dans l'application) |
| Son | `AudioContext` débloqué au premier geste, pause sur `visibilitychange` | Inchangé : la vue Android déclenche `visibilitychange` en arrière-plan |
| Réseau | `navigator.onLine` est peu fiable dans une vue Android | Le plugin Network produit les évènements `online` / `offline` du jeu (bandeau, reprise automatique) |
| Orientation, dimensions | Interface responsive, `viewport-fit=cover`, scène redimensionnée sur `resize` | Portrait sur téléphone, libre sur tablette. Affichage bord à bord (EdgeToEdge) |
| Arrière-plan | La scène 3D et le son s'arrêtent déjà sur `visibilitychange` | Au retour au premier plan, l'état serveur est relu (vies, partie, action interrompue) |
| Reprise d'une partie | Gérée par le serveur (partie `in_progress`, reprise depuis l'accueil) | Inchangée ; relance de l'action interrompue au retour au premier plan |
| Liens externes | `target=_blank` (sources des photos, etc.) | Ouverts dans le navigateur intégré, jamais dans la vue du jeu ; https uniquement |
| Bouton Retour | — | Il ferme une fenêtre ouverte, sinon il utilise le bouton « Retour » de l'écran. Pendant une question, il propose la confirmation d'abandon existante (jamais d'abandon silencieux). À l'accueil, l'application passe en arrière-plan |

## 3. Expérience Android

- **Icône et écran de démarrage :** provisoires, en vecteur. Disque or et étoile verte sur le fond vert du jeu. Icône adaptative avec variante monochrome (Android 13+). L'écran de démarrage utilise l'API SplashScreen et disparaît dès la première vue du jeu. **À remplacer** par l'identité visuelle définitive.
- **Nom et identifiant provisoires**, configurables sans toucher au code :
  - `JCC_ANDROID_APP_NAME` : par défaut « Jeu Cameroun (provisoire) » ;
  - `JCC_ANDROID_APP_ID` : par défaut `cm.jeuculture.provisoire` ;
  - `JCC_ANDROID_VERSION_CODE` et `JCC_ANDROID_VERSION_NAME`.

  Ces valeurs sont des variables d'environnement ou des propriétés Gradle. **L'identifiant ne pourra plus changer après la première publication.**
- **Permissions :** uniquement `INTERNET` et `ACCESS_NETWORK_STATE`. Pas de localisation, de caméra, de micro, de contacts, de stockage ni d'identifiant publicitaire.
- **Sécurité :** trafic non chiffré interdit, contenu mixte interdit, sauvegarde désactivée, débogage de la vue seulement dans le build de développement.

## 4. Publicité

- Le contrat déjà préparé est réutilisé : `window.JccAndroidAds`, exposé à partir du plugin natif `JccAdsPlugin`.
- **Aucune régie n'est intégrée.** `getProvider` renvoie null, le pont n'est donc pas exposé et le jeu n'affiche aucune publicité.
- Dans l'application, le service publicitaire utilise la plateforme `android` et **jamais** du code publicitaire web.
- Les règles serveur (séances, rappel signé, plafonds, audiences) restent obligatoires.
- Les étapes d'intégration sont décrites dans `JccAdsPlugin.java` et dans [publicite-web-android.md](publicite-web-android.md). Le SDK de la régie et ses identifiants de **test** n'y seront ajoutés qu'après votre choix.

## 5. Builds

Environnements séparés : le build Android de **développement** utilise la préproduction (`apps/game/.env.staging`), le build de **production** utilise `apps/game/.env.production`. Ces fichiers ne sont jamais versionnés. Les deux builds s'installent côte à côte, car le build de développement porte le suffixe `.dev` et le nom « (dev) ».

| Étape | Commande |
|---|---|
| Jeu pour Android (développement / test) | `npm run android:build:staging` |
| Jeu pour Android (production) | `npm run android:build:production` |
| APK de test (signé avec la clé de débogage locale) | `npm run android:apk:debug` → `apps/android/android/app/build/outputs/apk/debug/` |
| AAB pour Google Play | `npm run android:aab:release` → `apps/android/android/app/build/outputs/bundle/release/` |
| Contrôles (sans Java) | `npm run android:check` |

- Les builds Gradle se lancent un à la fois, sans démon persistant et avec deux processus au plus, pour ménager une machine aux ressources limitées.
- **Signature :** `android/keystore.properties` (voir `keystore.properties.example`) ou les variables `JCC_ANDROID_KEYSTORE*`. Sans configuration, l'AAB est produit **non signé**. Aucune clé n'a été créée. La méthode recommandée est Play App Signing avec une clé d'import que vous créez et conservez hors du dépôt.

## 6. Outils à installer (non téléchargés, faute d'autorisation)

| Outil | Version | Rôle |
|---|---|---|
| JDK | 21 (exigé par Capacitor 9 / Android Gradle Plugin 9.4) | Compilation |
| Android SDK, outils en ligne de commande ou Android Studio | Plateforme API 37, Build-Tools correspondants, Platform-Tools (adb) | Compilation, installation sur un téléphone |
| Variables | `JAVA_HOME`, `ANDROID_HOME` (ou `sdk.dir` dans `android/local.properties`) | Détectées par `scripts/gradle.mjs` |
| Gradle | 9.8.2, téléchargé automatiquement par le wrapper au **premier** build, avec les dépendances Android (environ 1 Go) | — |

Optionnel : un émulateur (lourd ; un vrai téléphone en débogage USB suffit et ménage la machine).

## 7. Tests

**Réalisés dans cet environnement (sans Java ni appareil) :**
- build web inchangé et suite complète ;
- couche native avec un double de Capacitor : Retour, premier plan, liens profonds, réseau, liens externes, pont publicitaire ;
- liens d'authentification : jetons, code, liens expirés, Google annulé, liens étrangers refusés ;
- contrôles du projet Android et de son contenu embarqué : permissions, aucune régie ni identifiant publicitaire, aucun secret ni backend local. La lecture des APK/AAB est testée sur une archive de test.

**À faire sur de vrais téléphones, une fois les outils installés :**

| Catégorie | Exemple de profil | À vérifier |
|---|---|---|
| Entrée de gamme | 2 à 3 Go de mémoire, Android 8 à 10, écran 360 × 640 | Démarrage, niveau de qualité 3D choisi, fluidité de la carte, mémoire après 10 parties |
| Milieu de gamme | 4 à 6 Go, Android 11 à 13 | Scènes Three.js, son, quiz complet, reprise après arrière-plan |
| Récent | 8 Go et plus, Android 14 à 16, écran bord à bord | Encoches, gestes de navigation, bouton Retour par geste |
| Tablette | ≥ 600 dp | Orientation libre, mise en page |

Pour chacun :
- connexion par e-mail et par Google ;
- lien de réinitialisation ;
- mode avion pendant une question (bandeau, reprise) ;
- passage en arrière-plan pendant une partie ;
- bouton Retour sur chaque écran ;
- liens externes ;
- publicité « indisponible » ;
- rotation sur tablette.

Lancer `npm run android:check` après chaque build : il contrôle aussi les APK/AAB produits.

## 8. Avant la publication sur Google Play

1. Choisir le **nom** et l'**identifiant de package définitifs**, puis remplacer l'icône et l'écran de démarrage provisoires.
2. Autoriser le lien de retour dans Supabase, en préproduction et en production : Auth → URL Configuration → Redirect URLs, avec `<applicationId>://auth` et `<applicationId>.dev://auth`. Pour Google, ajouter aussi le retour Supabase habituel.
3. Installer les outils (§6), construire l'APK de test et faire les tests du §7 sur de vrais téléphones.
4. Créer la clé d'import, activer Play App Signing, puis construire l'AAB signé.
5. Dans la Play Console :
   - fiche (textes, captures, icône 512 px, image de présentation) ;
   - politique de confidentialité (URL) ;
   - **Public cible et contenu** (programme Familles si moins de 13 ans) ;
   - classification du contenu ;
   - **Sécurité des données** ;
   - déclaration « Contient des annonces » (seulement si une régie est activée).
6. Test interne, puis test fermé avec des testeurs, avant toute production. Les règles de la Play Console sur le nombre de testeurs et la durée minimale s'appliquent aux nouveaux comptes développeur personnels.
7. Publicité : à traiter seulement après le choix de la régie ([publicite-web-android.md](publicite-web-android.md)).
