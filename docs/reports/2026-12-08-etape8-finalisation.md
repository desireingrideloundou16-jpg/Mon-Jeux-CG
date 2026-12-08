# Étape 8 — Finalisation, bêta et préparation du lancement

**Verdict : BÊTA NON PRÊTE.**

- **Logiciel :** prêt pour une recette en préproduction.
- **Contenu :** aucun contenu réel n'est publiable.
- **Infrastructure :** aucune infrastructure réelle n'existe.

Détail et conditions : [dossier-lancement.md](../lancement/dossier-lancement.md).

Rien n'a été déployé, poussé, migré à distance ou publié.

## Corrections et ajouts

| Sujet | Changement | Vérifié par |
|---|---|---|
| Photos en brouillon lisibles par adresse directe | **Migration 0027.** Compartiments `destinations`, `questions` et `collections` privés, sans aucun fichier déplacé ni supprimé. Lecture : équipe éditoriale (modérateur et plus), ou média publié aux droits vérifiés (`media_is_public`). Jeu et back-office passent par des liens signés temporaires. | Tests Storage (brouillon invisible pour un visiteur et un joueur, lisible par l'équipe, lisible par tous une fois publié) ; backend local (signature, lien altéré refusé, adresse publique refusée) ; tests unitaires du cache de liens |
| Publicité pendant une partie ou un duel | **Migration 0028.** Interstitielle refusée pendant une partie. Toute publicité refusée pendant un duel en direct actif. La vidéo récompensée reste possible quand une partie est en pause faute de vies. | Test `ad_framework` |
| Environnements mélangés | Le build de déploiement refuse une adresse ou une clé Supabase venue de `.env` / `.env.local`, ainsi qu'une adresse ou une clé identique en préproduction et en production. | `scripts/infra.test.ts` |
| Redirections Auth | `localhost` retiré de `supabase/config.toml`, qui devient poussable vers un vrai projet. | Test |
| Landing : référencement | Open Graph sur toutes les pages. Avec `VITE_SITE_URL` : adresse canonique, `hreflang` FR/EN, `sitemap.xml`, `robots.txt` ouvert. Sans elle : `noindex` et `robots.txt` fermé ; aucun domaine inventé. | Tests et deux builds (avec et sans adresse) |
| Message trompeur | « Pack de bienvenue… crédité avec l'inventaire » : rien n'était jamais crédité. Remplacé par un message neutre. | Navigateur |
| Plus de vies | Bouton « Obtenir une vie à la boutique » sur l'écran de pause et sur l'erreur « plus de vies ». | Navigateur |
| Série de connexion | « Série 1 jour · meilleure série 0 jour » : la meilleure série affichée n'est plus inférieure à la série en cours. | Navigateur |
| Tableau de bord du back-office | Le texte « les modules seront ajoutés étape par étape » était périmé ; il est remplacé. | Navigateur |
| Documentation | Procédure de mise en production (28 migrations, compartiments privés, règles de build), [protocole de bêta](../beta/protocole-beta.md), [questionnaire](../beta/questionnaire-retour.md). | — |

## Parcours vérifiés dans le navigateur

Tests réalisés sur le backend local, avec le contenu de démonstration. **Aucun essai sur un vrai téléphone Android** : seulement des émulations dans le navigateur intégré.

- **Nouveau joueur (360 × 640) :**
  - inscription ;
  - profil (pseudonyme, région) ;
  - règles « Comment jouer » ;
  - carte ;
  - destination ;
  - partie ;
  - plus de vies : pause conservée, reprise après rechargement, abandon, résultat.
- **Joueur régulier (375 px) :**
  - récompense quotidienne (+10) ;
  - défi du jour complet (+20 Quiz Coins, +50 XP, classement, une seule participation) ;
  - achat d'un indice (solde 30 → 0, inventaire +1) ;
  - missions et boutique ;
  - publicités affichées « indisponibles », sans régie.
- **Écrans :** défi du jour, quiz par catégorie, duels, profil, classements, tournois, joueurs, collections, défis collectifs, mini-jeux. Aucune erreur, aucun débordement à 375 px.
- **Back-office (1280 px, super-administrateur de test) :** les 12 modules s'ouvrent, sans erreur ni débordement.

**Non couvert dans le navigateur :**
- **Couvert par les tests automatisés seulement :**
  - duel entre deux joueurs ;
  - tournoi joué jusqu'au bout ;
  - aperçu d'une photo réelle dans le back-office (aucune photo locale).
- **Impossible localement :** confirmation par e-mail, car le backend local confirme sans e-mail.

## Tests et builds

| Vérification | Résultat |
|---|---|
| TypeScript (4 espaces de travail) | OK |
| Suite complète | 74 fichiers, 760 tests, tous réussis : 759 au premier passage, puis 1 test d'intégration adapté aux liens signés, relancé avec succès |
| Builds de production (jeu, back-office, landing) | OK |
| Contrôle des bundles (aucun code simulé ni marqueur de démonstration ou de backend local) | OK |
| Contrôle des secrets | OK (322 fichiers et builds) |
| Build de déploiement sans configuration | Refusé, comme prévu |
| Migrations sur base neuve | 28, toutes appliquées ; 11 politiques Storage |

## Contenu réel (base locale)

| Contenu | État |
|---|---|
| Destinations publiées | **0** (Yaoundé en brouillon, coordonnées non vérifiées) |
| Questions validées | **0** (26 questions d'origine IA en brouillon) |
| Photos | **0** |
| Destinations candidates | 173, non jouables |
