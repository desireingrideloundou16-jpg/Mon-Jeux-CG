# Étape 5/8 — Expérience immersive 3D et audio (rapport du 8 décembre 2026)

Le moteur existant a été conservé et étendu (Three.js, carte SVG, écrans HTML). Rien n'a été supprimé.
Aucun véhicule, avatar, personnage ni personnalisation : le joueur reste un point sur la carte.
Les règles économiques n'ont pas changé. Rien n'a été fait sur Supabase distant : pas de déploiement, pas de push, pas de fusion.

## 1. Audit (point de départ)

- **3D :** une seule scène de démonstration, sans lien avec la région ni la destination.
- **Carte :** SVG avec un point animé. Aucune vue alternative.
- **Son :** aucun son, aucune musique, aucune narration.
- **Animations :** pas de réglage d'animations dans le jeu (seulement `prefers-reduced-motion`).
- **Accueil :** emplacement photo en pointillés.
- **Photos :** les photos de destination, avec leurs droits, existent déjà en base (migration antérieure). Aucune n'est encore publiée avec des droits vérifiés.

## 2. Décors 3D du Cameroun (opérationnels)

| Fichier | Rôle |
|---|---|
| `apps/game/src/scene/environments.ts` | 7 milieux (forêt dense, collines forestières, hautes terres, plateau, savane, Sahel, littoral) ; 10 éléments (ville, village, rivière, chute, lac, mer, rochers, volcan, collines, emplacement de monument) |
| `scene/terrain.ts` | relief procédural par milieu (rivière, mer, lac, volcan, ville) |
| `scene/builders.ts` | construction instanciée : végétation par type, rochers, ville, cases rondes, chute |
| `scene/camera.ts` | modes orbite, vue générale, arrivée cinématique (2,4 s), quiz, résultat |
| `scene/createScene.ts` | changement de décor en fondu, sans reconstruire le moteur |

- **Configuration :** chacune des 10 régions a son décor par défaut, aux grands traits connus du paysage.
  - Une destination peut surcharger son décor (`DESTINATION_SCENES`) sans reconstruction.
  - Seule Yaoundé est surchargée pour l'instant (ville, collines, rivière), d'après la section Relief de sa fiche.
- **Honnêteté :** le décor est générique. La fiche affiche « illustration, pas une vue réelle du lieu ».
- **Monuments :** l'emplacement `landmarkModel` est vide. Le GLB, chargé à la demande (GLTFLoader dans un chunk séparé), n'est lu que si un modèle aux droits vérifiés est fourni.
- **Orchestration :** `apps/game/src/experience.ts` et `feedback.ts` associent les moments (accueil, carte, destination, quiz, résultat) au décor, à la caméra, à l'ambiance, à la musique et aux effets.

## 3. Écrans de quiz et carte

- **Quiz :**
  - un voile assombrit le décor pendant les questions, pour la lisibilité ;
  - la caméra est presque immobile ;
  - les transitions sont courtes : entrée de question, correction (lueur sur la bonne réponse, secousse sur la mauvaise), fin de partie.
- **Carte :**
  - **Vues :** générale, isométrique (inclinaison CSS 3D) et rapprochée (cadrage animé sur la région, 650 ms).
  - **Région active :** surlignée.
  - **Arrivée sur une destination :** animation, puis effet « arrivée » et caméra cinématique.
  - **Déverrouillage :** effet sonore à la première découverte.
  - **Fiche :** pastilles région et milieu.
- **Aucun itinéraire tracé :** aucune route vérifiée n'est disponible, donc aucune n'est montrée comme réelle.

## 4. Photos réelles

**Migration complémentaire `supabase/migrations/20261204002300_featured_photos.sql` :**
- emplacements `home`, `loading`, `album`, `event` et `region_XX` ;
- `featured_photos(slot)` ne sert que les photos publiées, aux droits vérifiés, avec texte alternatif FR/EN, crédit et licence, d'une destination publiée ;
- `admin_featured_photos()` donne l'état de chaque photo et le motif quand elle n'est pas servie ;
- `admin_featured_candidates()` liste les photos éligibles ;
- `admin_featured_set()` est réservé aux administrateurs ; il refuse les droits non vérifiés et limite à 20 photos par emplacement.

**Jeu :**
- la photo d'accueil remplace l'emplacement réservé quand elle existe ;
- les écrans de chargement affichent la photo de l'emplacement « loading » ;
- chaque photo montre son texte alternatif, son auteur, sa licence, son lieu et un lien vers la source.

**Back-office** (Production de contenu → « Photos mises en avant dans le jeu ») : choix et remplacement des photos par emplacement, et état « servie / motif ».

**État actuel :** aucune photo n'est mise en avant. La base locale ne contient aucune photo publiée aux droits vérifiés. Aucune image n'a été téléchargée.

## 5. Animations

- **Liste :** découverte de région (surlignage, cadrage), arrivée, informations de la fiche, transition de question, bonne ou mauvaise réponse, récompense et passage de niveau (avis animés et effets), réussite de destination, déverrouillage, fin de tournoi (effet `competitionEnd`).
- **Durée :** toutes durent moins d'une seconde.
- **Réglage « Animations » :** selon le système, réduites ou complètes.
  - Il s'applique au CSS (classe `html.reduce-motion`), à la caméra 3D (arrivée immédiate) et au fondu des décors.
  - Il est vérifié dans le navigateur et conservé après rechargement.

## 6. Son

**Effets** (`audio/sfx.ts`, `audio/engine.ts`) :
- 11 effets originaux synthétisés dans le navigateur (Web Audio, gamme pentatonique) : bonne réponse, mauvaise réponse, temps écoulé, récompense, niveau, déverrouillage, carte, arrivée, début et fin de compétition, clic ;
- tous discrets et de moins de 1,6 s.

**Ambiances :** synthétisées (bruit filtré) par milieu : forêt, vent, vagues, hautes terres, ville.

**Musique :** l'emplacement est prêt (`audio/manifest.ts`). Il y a 9 contextes et la priorité va au morceau régional.
- Un morceau n'est joué que s'il remplit trois conditions : fichier sous `/audio/`, droits vérifiés, et titre, auteur, licence et crédit renseignés.
- **Aucune piste à ce jour :** rien n'est joué, et le panneau des réglages l'indique.

**Réglages :**
- volumes séparés (musique, effets, ambiance, narration) et silence ;
- enregistrés sur l'appareil (`jcc.preferences.v1`) ;
- le contexte audio n'est créé qu'au premier geste (règle d'autoplay des navigateurs) ;
- le son se met en pause quand l'onglet est masqué.

## 7. Narration bilingue

- **Lecteur :** lecture, pause, arrêt, sous-titres en direct.
- **Garde-fous :**
  - jamais en lecture automatique, jamais pendant une question ;
  - désactivable ;
  - jamais dans une autre langue que celle du joueur ;
  - exige une prononciation vérifiée et une voix autorisée.
- **Branchement :** dans la fiche de destination.
- **État :** aucun enregistrement. Les commandes n'apparaissent donc pas.

## 8. Écrans de chargement

- Ils affichent une astuce vérifiable (6 astuces FR/EN sur des fonctions réelles du jeu) et la photo « loading » si elle est affectée.
- Ils ne s'affichent que pendant un vrai chargement : aucune attente n'est ajoutée.
- **Volontairement absents :** anecdotes, faits historiques et proverbes. Aucun contenu sourcé et validé n'est disponible pour cet usage, et rien n'a été inventé.

## 9. Performances mesurées (navigateur de développement, backend local)

| Mesure | Accueil 1280 px | Carte / destination | Quiz | Mobile 375 px |
|---|---|---|---|---|
| Images/s | 60 | 51–60 | 60 | 60 |
| Appels de dessin | 6 | 6 | 6 | 6 |
| Triangles | 41 362 | 41 362 | 41 362 | 41 362 |
| Géométries / textures | 4 / 3 | 4 / 3 | 4 / 3 | 4 / 3 |
| Instances (végétation, etc.) | 390 | 390 | 390 | 390 |
| Échelle de résolution | 1 | 0,85 (baisse automatique) | 0,85 | 1 |

**Optimisation automatique :**
- la résolution baisse d'abord (1 → 0,85 → 0,7), puis le niveau de qualité (densité, segments, ombres, eau animée) ;
- les ressources (géométries, matériaux, textures) sont libérées à chaque changement de décor.

**Bundle de production du jeu :**
- `index` : 869,9 kB (224,3 kB gzip) ;
- `three.core` : 223,3 kB ;
- `GLTFLoader` : 46,4 kB, chargé à la demande ;
- CSS : 19,9 kB.

Le contrôle « aucun code du mode simulé » réussit.

## 10. Ressources manquantes (emplacements prêts, rien d'inventé)

1. **Musique :** au moins un morceau par contexte (menu, exploration, région, destination, quiz, découverte, victoire, événement, compétition), plus des morceaux régionaux. Œuvres originales ou sous licence écrite. Fichiers à placer dans `apps/game/public/audio/music/` et à déclarer dans `MUSIC_TRACKS`.
2. **Narrations FR/EN :** 10 régions puis les destinations. Il faut des voix autorisées (accord écrit), une prononciation des noms camerounais vérifiée et des repères de sous-titres. Fichiers dans `public/audio/voice/`, déclarés dans `NARRATIONS`.
3. **Photos réelles :** photos de destination à publier avec droits vérifiés depuis le back-office, puis à affecter aux emplacements home, loading, album, event et region_XX.
4. **Modèles 3D de monuments :** GLB aux droits vérifiés, à renseigner dans `DESTINATION_SCENES[slug].landmarkModel`.
5. **Décors par destination :** seule Yaoundé est précisée. Les autres utilisent le décor de leur région jusqu'à ce qu'une fiche sourcée décrive le relief.
6. **Contenus de chargement :** anecdotes et proverbes attribués et sourcés (à valider comme les questions).
7. **Contours régionaux en base locale :** seul le Centre est présent, donc la vue rapprochée y coïncide avec la vue générale.

## 11. Tests et builds

- **Tests ajoutés :**
  - `supabase/tests/featured_photos.test.ts` : 3 tests (droits, publication, rôles, candidats) ;
  - `apps/game/src/immersion.test.ts` : 22 tests (préférences, manifeste audio, effets, décors, relief, caméra, résolution, moments, carte, réglages, narration, photos, chargement) ;
  - `apps/admin/src/content/content.test.tsx` : 2 tests (panneau photos mises en avant).
- **TypeScript (`npm run typecheck`) :** réussi.
- **`npm test` :** 681 réussis, 1 échec. L'échec est le test connu `progression.test.ts`, qui n'échoue qu'entre 23 h et 0 h UTC : il compare `current_date` au jour de jeu de Douala. Il préexiste et ce chantier n'y touche pas ; l'exécution a eu lieu à 23 h 31 UTC.
- **`npm run build` :** réussi pour le jeu et le back-office, y compris la vérification du bundle.
- **Navigateur :**
  - aucune erreur console dans le jeu (accueil, carte, quiz) à 1280 px et 375 px ;
  - FR et EN vérifiés ;
  - réglages vérifiés : volumes, silence, animations conservées après rechargement, libellés accessibles corrigés ;
  - son débloqué au premier geste ;
  - photos mises en avant : appel serveur réussi (200), emplacement réservé affiché.
