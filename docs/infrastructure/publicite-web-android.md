# Publicité : jeu web et application Android (Play Store)

État au 08/12/2026 : **architecture prête, publicité désactivée.** Aucune régie n'est choisie. Aucun SDK n'est intégré. Aucune clé ni aucun identifiant publicitaire n'existe dans le dépôt. Rien n'est déployé.

La landing page reste une page d'acquisition **sans publicité**.

## 1. Principes

- **Une seule logique et une seule validation serveur** pour les deux plateformes. Les migrations 0026 (séances, rappel signé), 0028 (jamais pendant une partie ni un duel en direct) et 0030 (plateformes, audiences, statistiques) sont **réutilisées et étendues**. Aucun second système de récompenses n'a été créé : tout passe par `ad_sessions`, `ad_verifications`, `ad_reward_claim` et les livres de comptes existants.
- **Le serveur fait foi.** Il valide la régie de la plateforme, l'audience, les plafonds, les délais, l'objet de la récompense et les doublons, puis il crédite. Le client ne déclare jamais lui-même une publicité vue.
- **Un adaptateur par plateforme**, derrière une interface commune (`apps/game/src/ads/adProvider.ts`) :
  - navigateur : `webProviders.ts`, registre **vide** ;
  - Android : `androidBridge.ts`, contrat du pont natif.
- **Désactivé par défaut.** Une plateforme ne s'ouvre que si trois conditions sont réunies : une régie est inscrite pour elle (`ad_platforms`), une audience est déclarée (`ad_audience_rules`) et l'emplacement a des plafonds valides (`ad_placements`).

## 2. Formats et emplacements

| Format | Où | Règles |
|---|---|---|
| Vidéo récompensée | Boutique, section « Publicités récompensées », toujours **facultative** | La récompense est annoncée sur le bouton avant le visionnage : +1 vie (refusée si les vies sont à 3), +N Quiz Coins, +1 Bonus 50/50 ou +1 Indice. Elle est créditée **uniquement** après le rappel signé de la régie au serveur. Une vidéo non terminée ne déclenche aucune demande de récompense. |
| Interstitielle | Transitions naturelles uniquement : `results`, `between_destinations` (retour à la carte après une destination), `sequence_end` (fin d'un mini-jeu) | Jamais au lancement : délai de grâce de 60 s, et jamais avant une séquence terminée. Jamais avant un chargement, au début d'une question, pendant un quiz ou pendant un duel en direct (refus du serveur, `ad_not_now`). Fréquence configurable : une transition sur N (3 par défaut). Délai minimal (`min_interval_seconds`) et plafond quotidien contrôlés par le serveur. Jamais de récompense. |
| Bannière ou native | Un **seul** emplacement ancré en bas de page (`AdDock`), sur les écrans `home`, `menu`, `map`, `shop` et `results` | Étiqueté « Publicité ». Séparé des boutons par un fond et une bordure neutres. La page lui réserve sa hauteur : il ne couvre jamais le contenu. Masqué et sans hauteur tant qu'aucune annonce n'est affichée. Retiré pendant le quiz et le duel. Au plus un par écran. |

## 3. Audiences, enfants et consentement

Réglage `ad_audience_rules` : `{ audience, max_content_rating, personalized_min_age_band }`.

| Audience | Effet |
|---|---|
| `null` (défaut) | **Aucune publicité**, même si une régie est configurée. |
| `children` | Tout joueur est traité comme un enfant : contenu `G` et aucune publicité personnalisée. |
| `mixed` | **Écran d'âge neutre** avant toute publicité. Il propose quatre tranches, sans tranche présélectionnée, avec une seule déclaration. Âge inconnu ou moins de 13 ans : traitement enfant. 13 à 17 ans : sous l'âge du consentement, contenu `G`, non personnalisé. |
| `adults` | Contenu limité à `max_content_rating`. |

- **Publicité personnalisée :** elle n'est permise que hors enfants, si `personalized_min_age_band` est fixé et que la tranche déclarée l'atteint. Elle reste **désactivée par défaut**.
- **Consentement de l'appareil :** même quand le serveur l'autorise, le consentement recueilli sur l'appareil par la plateforme de consentement de la régie reste obligatoire. Il dépend de la région (par exemple les règles européennes) et **ne doit pas être supposé identique pour tous les publics et toutes les régions**.
- **Transmission au SDK :** le traitement calculé par le serveur (`child_directed`, `under_age_of_consent`, `max_ad_content_rating`, `personalized_allowed`) est transmis au SDK **avant toute requête publicitaire**.

### Google Play : à vérifier avant le choix de la régie

Ces exigences évoluent. Elles doivent être relues **sur les pages officielles de la Play Console et du Centre d'aide Google Play** au moment du choix.

- **Public cible et contenu (Play Console).** Si le public cible comprend des moins de 13 ans, l'application relève du programme Familles et de ses règles publicitaires. Les SDK publicitaires doivent alors figurer dans la liste des SDK autodéclarés conformes au programme Familles. Il faut vérifier que le SDK retenu y figure, dans la version utilisée.
- **Déclaration « Contient des annonces »** dans la Play Console.
- **Section Sécurité des données (Data safety)** : y déclarer les données collectées par le SDK publicitaire (identifiant publicitaire, données de diagnostic, etc.).
- **Identifiant publicitaire** : la permission `com.google.android.gms.permission.AD_ID` est déclarée seulement si elle est utilisée. Elle est interdite ou retirée selon les règles Familles pour les enfants.
- **Classification du contenu** (questionnaire IARC) cohérente avec `max_content_rating`.
- **Règles relatives aux annonces** : pas d'interstitielle inattendue, fermeture possible, pas d'annonce déguisée en bouton du jeu. Ces points sont déjà respectés par les règles décrites au §2.

## 4. Application Android

**État du dépôt (mise à jour du 08/12/2026) :** l'application Android existe dans `apps/android` (Capacitor 9, voir [application-android.md](application-android.md)). Son plugin natif `JccAdsPlugin` implémente ce contrat **sans régie** : il ne déclare aucun fournisseur, donc aucune publicité ne s'affiche. Elle n'a pas encore été compilée (Java et SDK Android absents).

**Ce qui est prêt :** le contrat du pont natif, `window.JccAndroidAds` (`apps/game/src/ads/androidBridge.ts`) :
- `initialize({ mode, childDirected, underAgeOfConsent, maxAdContentRating, personalizedAllowed })` ;
- `showRewarded({ placement, sessionId })` ;
- `showInterstitial({ sessionId })` ;
- `showBanner({ screen })` ;
- `hideBanner({ screen })`.

Quand le pont est présent, le jeu choisit automatiquement l'adaptateur Android et la plateforme `android` côté serveur.

**Pourquoi pas une simple WebView :** une WebView qui charge le jeu web **ne suffit pas** et ne doit pas être présentée comme l'application. Les publicités Android doivent être servies par le **SDK natif** de la régie, appelé par un plugin natif. Le code publicitaire web ne doit pas être chargé dans la vue web.

**Obligations du plugin natif :**
1. Appliquer le traitement transmis avant toute requête. Côté SDK, cela correspond aux réglages de type « destiné aux enfants », « sous l'âge du consentement » et « classification maximale ».
2. Afficher la plateforme de consentement de la régie là où elle est requise.
3. Pour la vidéo récompensée, transmettre `sessionId` comme **donnée personnalisée du rappel serveur signé**. Ne jamais créditer soi-même.
4. Utiliser les **identifiants de test** de la régie tant que `mode` vaut `test`.
5. Réserver la hauteur de la bannière (`heightDp`) pour ne pas couvrir le jeu.
6. N'intégrer qu'un SDK conforme au programme Familles si l'audience comprend des enfants.

## 5. Jeu web : limite importante

Pour les vidéos récompensées dans un navigateur, **aucune vérification serveur à serveur documentée** n'a été trouvée pour les principales offres de publicité dans les jeux HTML5.

Le serveur n'accorde **jamais** une récompense sur la seule parole du navigateur. Donc :
- si la régie web retenue fournit un rappel serveur signé, les vidéos récompensées web peuvent être ouvertes ;
- sinon, le web se limite aux interstitielles, bannières et natives (non récompensées), et les vidéos récompensées restent réservées à Android.

## 6. Vérification serveur (fonction Edge `ad-reward-callback`)

- **Adresse :** une par régie, `.../functions/v1/ad-reward-callback?provider=<id>`.
- **Plateforme :** elle est déduite de la séance. Une régie ne peut valider que les séances de **sa** plateforme.
- **Registre `VERIFIERS` :** il est **vide**. Pour la régie retenue, il faut ajouter un adaptateur qui vérifie la signature selon sa documentation officielle. Par exemple, la vérification par clés publiques de la régie : clés mises en cache et renouvelées, et refus de toute signature invalide. Il renvoie l'identifiant d'événement et `sessionId`.
- **Secrets** (avec `supabase secrets set`, jamais dans le dépôt) :
  - `AD_PROVIDERS` : liste des régies autorisées ;
  - `AD_CALLBACK_SECRET_<ID>` : seulement si la méthode de la régie exige un secret partagé.

## 7. Statistiques (back-office, « Statistiques » → « Monétisation »)

Les statistiques sont présentées par plateforme, **web et Android séparés** :
- **Vérifié par le serveur :** séances ouvertes, visionnages confirmés par la régie, récompenses créditées (par emplacement).
- **Déclaré par l'appareil :** impressions, vidéos commencées, vidéos terminées, interstitielles affichées, erreurs. C'est indicatif : un journal n'accorde jamais rien. Il est limité à 300 événements par joueur et par jour.
- **Revenus :** ils proviennent **uniquement** des relevés importés depuis la régie avec `ad_revenue_import` (rôle de service seulement). Sans relevé, l'écran affiche « Aucun relevé de la régie importé : revenus inconnus ». Rien n'est jamais estimé.

## 8. À fournir avant l'activation (avec votre autorisation)

| Élément | Qui le fournit |
|---|---|
| Choix de la régie Android, avec un SDK conforme au programme Familles si l'audience comprend des enfants | Vous |
| Choix d'une régie web, ou décision de ne pas avoir de publicité web | Vous |
| Audience cible : `children`, `mixed` ou `adults` | Vous, cohérent avec la déclaration « Public cible » de la Play Console |
| Identifiant d'application de la régie : un **de test** et un **de production**, distincts | Console de la régie |
| Identifiants de blocs d'annonces par format (récompensée, interstitielle, bannière) : **test** et **production** distincts | Console de la régie |
| Méthode de vérification du rappel (clés publiques ou secret) | Documentation de la régie |
| Valeurs de `ad_placements` : plafonds quotidiens, Quiz Coins par vidéo, aides proposées, N transitions, délai minimal, écrans | Vous |
| Tranche minimale pour la publicité personnalisée (ou aucune) | Vous, avec un avis juridique |
| Mentions publicitaires et politique de confidentialité mises à jour | Juriste |

Les identifiants de test et de production ne sont jamais versionnés.

## 9. Étapes d'activation (dans l'ordre, sur la préproduction d'abord)

1. Intégrer l'adaptateur choisi :
   - Android : plugin natif qui respecte le contrat du §4 ;
   - web : un module dans `WEB_PROVIDERS`.
2. Ajouter l'adaptateur de vérification dans `VERIFIERS`, puis déployer la fonction Edge et saisir les secrets.
3. Régler `ad_audience_rules`, puis `ad_placements`, puis `ad_platforms` en `mode: "test"`.
4. Tester avec les **annonces de test** de la régie :
   - récompense créditée seulement après le rappel ;
   - vidéo abandonnée sans effet ;
   - plafonds ;
   - aucune publicité pendant un quiz ou un duel ;
   - écran d'âge ;
   - traitement enfant.
5. Remplir la Play Console : annonces, sécurité des données, public cible et classification.
6. Passer en production seulement quand les trois conditions sont réunies :
   - `ad_platforms.<plateforme>.mode = "production"` ;
   - un build de production ;
   - `VITE_ADS_MODE=production` dans ce build.

   Sinon, les identifiants de test restent utilisés.
7. Importer les relevés de revenus de la régie (`ad_revenue_import`) pour les afficher dans le back-office.

## 10. Fichiers

| Partie | Fichiers |
|---|---|
| Serveur | `supabase/migrations/20261204003000_ad_platforms.sql`, `supabase/functions/ad-reward-callback/index.ts` |
| Client | `apps/game/src/ads/` : `adProvider`, `adService`, `androidBridge`, `webProviders`, `policy`, `dock` |
| Types partagés | `packages/shared/src/ads.ts` |
| Back-office | `apps/admin/src/analytics/` |
| Tests | `supabase/tests/ad_platforms.test.ts`, `supabase/tests/ad_framework.test.ts`, `apps/game/src/ads/ads.test.ts`, `apps/game/src/ui/extras.test.ts` |
