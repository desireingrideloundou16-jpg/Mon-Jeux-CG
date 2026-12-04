# Rapport d'audit — Phase A (étape 1)

**Date :** 4 décembre 2026
**Référence :** Cahier des charges v1.0 du 4 décembre 2026
**Statut :** audit documentaire et environnement terminés ; tests réels sur Jouable.app **pas encore faits** (il faut un compte publiant).

Légende : ✅ vérifié · ⚠️ partiel / déduit · ❓ non vérifié · ❌ absent

---

## 1. État de l'environnement et du dépôt

| Élément | Constat |
|---|---|
| Dépôt du projet | ❌ Aucun. Pas de dépôt Git ni de code existant pour ce jeu de quiz. |
| Projet voisin trouvé | « Kamerun Rush » (`Downloads/Kamerun Rush (4).html` + documentation) : jeu de **course** 3D en Three.js r128, un seul fichier HTML, sauvegarde `localStorage`. **Projet différent** ; seule l'expérience Three.js est réutilisable. |
| Git | ✅ 2.56.1 installé |
| Node.js / npm | ❌ absents — **nécessaires** pour tout outillage web moderne (Vite, TypeScript, tests, Supabase CLI) |
| Python | ⚠️ seulement l'alias Microsoft Store (probablement non installé) |
| Godot, Unity, Docker, Supabase CLI | ❌ absents |
| Machine | Intel Core i5‑8365U, 15,8 Go RAM, GPU intégré Intel UHD 620 |

**Conséquence :** la machine convient au développement web (Three.js/Babylon.js). Unity (éditeur lourd, GPU intégré) y serait pénible ; Godot fonctionnerait correctement.

---

## 2. Capacités vérifiées de Jouable.app

Sources : page d'accueil/FAQ <https://app.jouable.app/> et règles <https://app.jouable.app/regles>, plus en‑têtes HTTP relevés le 4/12/2026.

| Capacité | Statut | Détail |
|---|---|---|
| Nature | ✅ | **Hébergeur** de jeux navigateur créés avec une IA. Ce n'est ni un moteur ni un backend. Société basée à Lomé. |
| Format accepté | ✅ | **Un seul fichier HTML** (CSS + JS inclus), collé ou importé. La FAQ : ça marche « du moment que le jeu tient dans un seul fichier HTML ». |
| Moteurs exportés (Godot/Unity WebGL) | ❌ / ❓ | Non mentionnés. Leurs exports web sont **multi‑fichiers** (`.wasm`, `.pck`, plusieurs dizaines de Mo) → **incompatibles avec le collage d'un seul fichier**, sauf à charger ces fichiers depuis un autre hébergeur (non vérifié). |
| Taille maximale | ❓ | Non indiquée (seul exemple : 58 Ko). |
| 3D / WebGL / Three.js | ❓ | Non mentionné. Aucune restriction annoncée. |
| Appels API externes / Supabase | ⚠️ | La FAQ dit explicitement qu'un jeu « peut utiliser un service comme Supabase » pour scores et comptes. Non testé en conditions réelles. |
| CSP / bac à sable | ⚠️ | Sur un sous‑domaine de jeu : en‑tête `Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()`. Pas de CSP observée sur la page d'erreur, mais celle d'un **jeu publié** reste à mesurer. |
| Multijoueur / temps réel | ❌ | Rien de fourni. À assurer via Supabase Realtime (si WebSocket autorisé — à tester). |
| Publicité | ✅ | Vous collez le code de **votre** régie (Adsterra, Monetag… ; AdSense seulement avec **votre propre domaine**). 0 % de commission. |
| Publicités récompensées validées serveur | ❌ | Rien côté Jouable : dépend entièrement de la régie. |
| Notifications push | ❌ | Non proposées. |
| Back‑office / administration | ❌ | Non fourni → à héberger ailleurs. |
| Statistiques | ✅ | Vues et visiteurs sur 30 jours (hors robots). Insuffisant pour l'analytique demandée (§12.5, §14.3). |
| Publication Android / iOS | ❌ | Non prévue ; Jouable ne sert que des pages web. |
| Export du code | ❓ | Non mentionné (vous gardez de toute façon votre source). |
| Prix | ✅ | **5 $ une fois**, jeux illimités ; domaine personnalisé **3,33 $/an** + achat du domaine (~10–12 $/an pour un .com selon leur FAQ). Paiement Mobile Money. |
| Propriété | ✅ | « Les jeux publiés appartiennent à leurs créateurs. » Pas de CGU complètes ni de politique de confidentialité trouvées. |
| Infrastructure | ✅ | Servi par Cloudflare. |

### Lecture d'ensemble

Jouable.app peut servir de **vitrine web** pour le client du jeu, à condition que :
1. le client compilé tienne dans un seul fichier HTML (code applicatif : réaliste en web ; un export Godot/Unity : non) ;
2. les médias lourds (photos, modèles 3D, sons, 10 000 questions) soient **chargés à l'exécution** depuis Supabase Storage / un CDN — ce qui suppose que la page publiée autorise ces requêtes (**point bloquant à tester**).

Elle ne couvre **pas** : back‑office, Android/iOS/desktop, notifications, validation publicitaire, analytique fine. Ces besoins restent dans la V1.0 mais devront être assurés par d'autres composants.

---

## 3. Répartition des responsabilités

| Composant | Rôle | Candidat |
|---|---|---|
| Jouable.app | Hébergement du client web (1 fichier HTML), lien public | Jouable |
| Client de jeu | Rendu 3D, UI, i18n, accessibilité | Three.js ou Babylon.js + TypeScript, compilé en fichier unique |
| Backend | Auth (Google + e‑mail), PostgreSQL, RLS, Storage, Realtime | Supabase |
| Logique serveur sensible | Scores, chronomètre, vies, coins, récompenses, duels | Fonctions PostgreSQL (`security definer`) + Edge Functions Supabase |
| Médias | Photos, modèles glTF compressés, audio | Supabase Storage (+ CDN) |
| Back‑office | Questions, destinations, modération, stats | Application web séparée (hébergement à choisir) |
| Publicité | Récompensées, interstitiels, natives | Web : à déterminer (voir §5). Android : AdMob (vérification côté serveur à confirmer) |
| Android / iOS / desktop | Empaquetage du client web | Capacitor (Android/iOS), Tauri ou Electron (desktop) — à prototyper |

---

## 4. Comparatif des moteurs

| Critère | Three.js | Babylon.js | PlayCanvas | Godot 4 | Unity 6 |
|---|---|---|---|---|---|
| Compatible « un seul HTML » (Jouable) | ✅ (bundle unique + médias distants) | ✅ (idem, bundle plus gros) | ⚠️ éditeur en ligne, export multi‑fichiers | ❌ export multi‑fichiers (wasm ~30 Mo+) | ❌ export multi‑fichiers, lourd |
| Rendu semi‑réaliste (PBR) | ✅ | ✅ (plus « clé en main ») | ✅ | ✅ | ✅ (meilleur) |
| Performances mobiles web | Bonnes si optimisé | Bonnes, runtime plus lourd | Très bonnes | Moyennes en web | Lourdes en web |
| UI quiz, i18n, accessibilité | ✅ UI en HTML/CSS au‑dessus du canvas (lecteurs d'écran possibles) | ✅ idem | ⚠️ | ⚠️ UI interne, accessibilité limitée | ⚠️ |
| Supabase | ✅ SDK JS officiel | ✅ | ✅ | ⚠️ SDK communautaire | ⚠️ SDK communautaire |
| Android / iOS | Capacitor | Capacitor | Capacitor | Export natif ✅ | Export natif ✅ |
| Licence / coût | MIT, gratuit | Apache 2, gratuit | Moteur MIT, éditeur freemium | MIT, gratuit | Gratuit sous seuil de revenus |
| Machine modeste | ✅ | ✅ | ✅ (en ligne) | ✅ | ⚠️ |
| Expérience existante | ✅ (Kamerun Rush) | — | — | — | — |

**Recommandation (à valider) :** client **web TypeScript + Three.js** (ou Babylon.js si l'on privilégie l'outillage intégré), avec l'interface quiz en HTML/CSS pour l'accessibilité et le FR/EN. C'est la seule famille compatible avec Jouable *et* réutilisable pour Android/iOS/desktop via un emballage. Godot/Unity n'ont de sens que si l'on renonce à Jouable comme canal principal.

---

## 5. Publicité — constats

| Point | Statut | Détail |
|---|---|---|
| Google H5 Games Ads (AdSense jeux web, récompensées + interstitiels) | ⚠️ | Programme sur **candidature, admission non garantie** ; les formats récompensés/plein écran sont normalement interdits aux éditeurs AdSense classiques. Exige un **domaine propre**. Sources : [Ad Placement API – inscription](https://developers.google.com/ad-placement/docs/signup), [aide AdSense](https://support.google.com/adsense/answer/9959170?hl=en). |
| Adsterra — vidéo récompensée + callback serveur | ❓ | Aucune documentation trouvée. **Ne pas supposer** que c'est possible. |
| Callbacks serveur (S2S) fiables | ✅ ailleurs | Existent chez Unity Ads, AppLovin MAX, ironSource — mais ce sont des SDK **natifs** (Android/iOS), pas web. |

**Risque majeur :** la validation fiable d'une publicité récompensée (§12.3) n'est aujourd'hui garantie par **aucune** option web vérifiée. Sur Android natif (via Capacitor) c'est faisable avec les SDK du marché.

---

## 6. Coûts récurrents estimés (hors temps de développement)

| Poste | Coût | Source / statut |
|---|---|---|
| Jouable.app | 5 $ une fois | vérifié |
| Domaine propre (requis pour AdSense) | ~10–12 $/an + 3,33 $/an Jouable | vérifié (FAQ Jouable) |
| Supabase Free | 0 $ — 200 connexions Realtime simultanées ; projets gratuits mis en pause après inactivité (à reconfirmer) | [tarifs](https://supabase.com/pricing), [limites Realtime](https://supabase.com/docs/guides/realtime/limits) |
| Supabase Pro (recommandé dès le lancement public) | 25 $/mois ; 500 connexions Realtime incluses, au‑delà 10 $ / 1 000 connexions de pointe | idem |
| Google Play (compte développeur) | 25 $ une fois | connaissance générale, à reconfirmer |
| Apple Developer + un Mac pour compiler iOS | 99 $/an + accès à un Mac | connaissance générale, à reconfirmer |
| Hébergement back‑office | 0–20 $/mois selon l'hébergeur | à chiffrer |
| Voix off FR/EN, musiques, photos sous licence, modèles 3D | **potentiellement le poste le plus cher** | à chiffrer |

---

## 7. Prototype de faisabilité recommandé

**Étape 1 (prête) :** [`sonde-jouable.html`](jouable/sonde-jouable.html) — fichier de test à publier une fois sur Jouable puis à ouvrir sur un téléphone Android d'entrée de gamme et sur un PC. Il mesure : origine et iframe, taille, `localStorage`, WebGL et GPU, chargement de Three.js depuis un CDN, image externe, `fetch` externe, Web Audio, notifications, FPS d'une scène 3D de 300 objets, violations CSP, et (sur demande) connexion REST + Realtime à **un projet Supabase de test**. Il affiche un rapport JSON à me renvoyer.

**Étape 2 (après les résultats) :** prototype isolé en TypeScript + Three.js, compilé en un seul HTML :
- une destination en scène 3D optimisée (glTF compressé, chargement à la demande) ;
- connexion Supabase (Google + e‑mail) ;
- une partie de 5 questions **corrigées côté serveur** (fonction PostgreSQL), chronomètre serveur, règle 4/5 ;
- vies régénérées à l'heure serveur et sauvegarde de progression ;
- un échange temps réel (canal Realtime simulant un duel) ;
- tests automatisés des règles (4/5, vies, idempotence, RLS).

---

## 8. Décisions qui attendent le porteur du projet

1. **Rôle de Jouable.app** : canal principal du jeu, ou simple vitrine web à côté d'une app Android (Play Store) qui porterait les publicités récompensées validées ?
2. **Moteur** : valider la piste web (Three.js recommandé, ou Babylon.js).
3. **Publicité web** : candidater à Google H5 Games Ads (nécessite un domaine), ou accepter que les récompenses publicitaires sur le web reposent sur une validation moins fiable en attendant ?
4. **Domaine propre** : à acheter ? (requis pour AdSense et souhaitable pour l'identité).
5. **Supabase** : créer un projet **de test** (gratuit) pour le prototype ; prévoir le plan Pro (25 $/mois) au lancement ?
6. **iOS** : accès à un Mac et 99 $/an envisageables ? Sinon iOS reste via navigateur.
7. **Installation de Node.js LTS** sur cette machine (nécessaire pour l'étape 2).

## 9. Risques principaux

- **Taille/CSP Jouable inconnues** → bloquant tant que la sonde n'a pas tourné.
- **Publicité récompensée web non validable** de façon fiable aujourd'hui.
- **Périmètre V1.0 très large** (≈ 60 entités, social, compétitions, back‑office) : charge de développement importante, mais aucune réduction proposée.
- **Contenu** : 10 000 questions vérifiées, photos sous licence, narration FR/EN — chantier éditorial et budgétaire distinct du code.
- **Protection des mineurs** (messagerie, forum, publicité) : cadre juridique à étudier avant publication.
- Jouable n'a pas de CGU complètes ni de politique de confidentialité publiques trouvées : dépendance à un petit prestataire.
