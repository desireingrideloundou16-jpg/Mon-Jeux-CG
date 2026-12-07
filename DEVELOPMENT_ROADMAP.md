# FEUILLE DE ROUTE OFFICIELLE
## Développement du jeu de culture générale 100 % camerounais

**Date de mise à jour : 4 décembre 2026**

> **Statut de ce document.** La partie I reproduit **intégralement** la feuille de route officielle validée par le porteur du projet le 4 décembre 2026. Elle fait référence pour le développement.
> La partie II (annexes) a été ajoutée par Claude Code. Elle confronte la roadmap au cahier des charges V1.0 (mise à jour du 4/12/2026) et au code existant. Elle **ne modifie pas** la partie I et ne tranche aucune décision ouverte.
> **Simplification du 7 décembre 2026 (décision du porteur du projet).** Retirés du périmètre : système d'amitié (demandes, listes, statut en ligne, messagerie privée, classement « amis »), véhicules et accessoires, avatars et personnages personnalisables. Le joueur est représenté sur la carte par un simple point ; le profil se limite au pseudonyme, à la région, au niveau, aux XP, aux statistiques essentielles et à la progression ; les Quiz Coins servent uniquement à acheter des vies et des aides (50/50, indice). Les lignes de la partie I qui citent ces éléments sont conservées comme texte historique mais ne s'appliquent plus. Voir `docs/decisions/2026-12-07-simplification-du-perimetre.md`.
> Les deux documents restent complémentaires : la roadmap fixe l'ordre et le périmètre, le cahier des charges détaille les règles fonctionnelles. En cas de divergence, elle est signalée en annexe D et attend la décision du porteur du projet.

---

# PARTIE I — FEUILLE DE ROUTE OFFICIELLE (texte intégral)

## 1. VISION DU PROJET

Créer un jeu de culture générale entièrement consacré au Cameroun, combinant exploration géographique, apprentissage, compétition et communauté.

Le joueur doit pouvoir explorer les dix régions du Cameroun, découvrir leurs villes, leurs cultures, leurs personnalités et leurs patrimoines, tout en participant à des quiz, des défis, des duels et des compétitions nationales.

Le jeu sera bilingue français/anglais et proposera une expérience immersive en 3D semi-réaliste, optimisée pour les appareils modestes.

Les quatre piliers du projet sont :

1. Exploration.
2. Apprentissage.
3. Compétition.
4. Communauté.

Toutes les fonctionnalités validées pendant la définition des besoins sont obligatoires pour la V1.0. Aucun retrait de fonctionnalité ne peut être effectué sans l'autorisation du porteur du projet.

---

# 2. ARCHITECTURE TECHNIQUE OFFICIELLE

## 2.1. Organisation du monorepo

Un seul dépôt Git contiendra trois applications indépendantes et un package partagé.

```text
cameroon-quiz/
│
├── apps/
│   ├── game/
│   │   └── Application principale du jeu
│   │
│   ├── admin/
│   │   └── Back-office administratif
│   │
│   └── landing/
│       └── Site de présentation du jeu
│
├── packages/
│   └── shared/
│       └── Types, fonctions et règles partagés
│
├── supabase/
│   ├── migrations/
│   ├── functions/
│   └── seed/
│
├── docs/
│   ├── architecture/
│   ├── database/
│   └── development/
│
├── package.json
├── README.md
└── DEVELOPMENT_ROADMAP.md
```

## 2.2. Technologies validées

| Élément | Technologie |
|---|---|
| Jeu | TypeScript + Three.js + Vite |
| Back-office | React + TypeScript + Vite |
| Landing Page | Application web indépendante |
| Backend | Supabase |
| Authentification | Supabase Auth |
| Base de données | PostgreSQL |
| Sécurité des données | RLS et fonctions serveur |
| Gestion du code | Git |
| Tests | Tests unitaires, intégration et parcours |
| Langues | Français et anglais |

La technologie précise de la Landing Page pourra être choisie en privilégiant la légèreté, le référencement naturel et la facilité de maintenance.

Les trois applications utiliseront le même backend, mais conserveront des interfaces et des responsabilités séparées.

## 2.3. Sécurité

- Back-office accessible uniquement sur invitation.
- Trois rôles : super administrateur, administrateur et modérateur.
- Permissions vérifiées côté serveur.
- Politiques RLS sur les données sensibles.
- Journalisation des opérations administratives importantes.
- Aucun secret dans le code client.
- Progression, vies, monnaies et récompenses validées côté serveur en production.

---

# 3. ROADMAP DE DÉVELOPPEMENT

## PHASE 0 — Audit et stabilisation du projet

Objectif : connaître précisément l'état du code avant de poursuivre.

Tâches :
- Examiner le dépôt Git.
- Vérifier Node.js, npm et Git.
- Examiner les dépendances et les scripts.
- Identifier les fonctionnalités déjà implémentées.
- Vérifier les tests et les builds.
- Identifier les fonctionnalités simulées et réelles.
- Vérifier la configuration du backend.
- Examiner les contraintes de performance.
- Vérifier les sauvegardes.

Livrables :
- Rapport d'audit.
- `DEVELOPMENT_ROADMAP.md`.
- Liste des tâches terminées, en cours et restantes.
- Plan de développement actualisé.

Critère de validation : le projet peut être repris sans perte du travail existant.

## PHASE 1 — Fondations et architecture

Objectif : disposer d'une architecture stable pour les trois applications.

Tâches :
- Stabiliser le monorepo.
- Configurer `apps/game`.
- Configurer `apps/admin`.
- Créer `apps/landing`.
- Configurer `packages/shared`.
- Préparer les configurations Vite.
- Centraliser les types et fonctions partagés.
- Préparer les variables d'environnement.
- Organiser les scripts de développement, tests et builds.
- Préparer l'intégration Supabase.
- Documenter les responsabilités de chaque application.

Critère de validation :
Les trois applications peuvent être lancées et compilées indépendamment, tout en partageant les éléments communs.

## PHASE 2 — Comptes et profils joueurs

Objectif : permettre aux joueurs de créer et gérer leur compte.

Tâches :
- Inscription par e-mail et mot de passe.
- Connexion par e-mail et mot de passe.
- Connexion Google.
- Vérification de l'adresse e-mail.
- Réinitialisation du mot de passe.
- Gestion des sessions.
- Liaison sécurisée des méthodes de connexion.
- Création du profil.
- Choix du pseudonyme.
- Vérification de disponibilité du pseudonyme.
- Choix de la région représentée.
- Sélection et personnalisation des avatars.
- Attribution unique du pack de bienvenue.
- Gestion du profil et des paramètres.
- Suppression du compte.

Critère de validation :
Un joueur peut créer son compte, construire son profil, se reconnecter et retrouver ses données.

## PHASE 3 — Expérience visuelle et interface du jeu

Objectif : construire l'environnement principal.

Tâches :
- Écran de démarrage.
- Accueil du joueur.
- Interface de navigation.
- Affichage du niveau, XP, vies et Quiz Coins.
- Présentation du véhicule et de l'avatar.
- Interface des destinations.
- Menu des paramètres.
- Interface bilingue.
- Système de notifications.
- Animations et transitions.
- Adaptation aux différents écrans.

Critère de validation :
L'interface principale est cohérente, fonctionnelle et navigable.

## PHASE 4 — Carte du Cameroun et exploration

Objectif : permettre au joueur de découvrir le territoire camerounais.

Tâches :
- Carte interactive du Cameroun.
- Intégration des dix régions.
- Organisation des données géographiques.
- Départements, arrondissements, communes et localités.
- Catalogue des destinations.
- Sites touristiques et patrimoniaux.
- Photographies authentiques.
- Descriptions bilingues.
- Informations géographiques et culturelles.
- Choix des destinations.
- Itinéraire prédéfini et choix libres parmi plusieurs destinations.
- Environnements 3D.
- Déplacements et animations de voyage.
- Personnages secondaires interactifs.
- Sauvegarde de la progression.
- Album du Cameroun.

Critère de validation :
Le joueur peut explorer les destinations, consulter leurs informations et progresser dans l'aventure.

## PHASE 5 — Moteur de quiz et contenu éducatif

Objectif : disposer d'un moteur de questions complet.

Tâches :
- Banque de questions.
- Objectif de 10 000 questions vérifiées.
- Catégories thématiques.
- Trois niveaux de difficulté.
- Questions à choix multiples.
- Vrai ou faux.
- Identification par image.
- Chronomètre : 30, 20 et 15 secondes.
- Gestion des réponses.
- Corrections immédiates.
- Explications pédagogiques.
- Faits complémentaires.
- Sources vérifiables.
- Traductions françaises et anglaises.
- Système de score.
- Bonus de rapidité et de séries.
- Résultats de destination.
- Cinq questions par destination.
- Validation de la destination à partir de 4 bonnes réponses sur 5.
- Nouvelles questions lors des tentatives suivantes.

Critère de validation :
Une partie complète peut être jouée avec correction, score et progression.

## PHASE 6 — Progression, vies et économie virtuelle

Objectif : construire les mécanismes de progression.

Tâches :
- Trois vies maximum.
- Régénération d'une vie toutes les 30 minutes.
- Récupération par publicité récompensée.
- Achat de vies avec les Quiz Coins.
- Gestion des Quiz Coins.
- Système d'expérience.
- 50 niveaux.
- Titres et récompenses.
- Bonus 50/50 et indices.
- Inventaire.
- Boutique virtuelle.
- Véhicules et accessoires.
- Récompenses quotidiennes.
- Séries de connexion.
- Missions hebdomadaires.
- Défis collectifs.
- Coffres publicitaires.
- Récompenses de retour.
- Historique des transactions.

Critère de validation :
Les ressources et récompenses sont cohérentes, sauvegardées et validées côté serveur en production.

## PHASE 7 — Collections et mini-jeux

Objectif : enrichir l'expérience éducative.

Tâches :
- Cartes de personnalités camerounaises.
- Cartes de monuments et sites.
- Cartes de faune et flore.
- Cartes culturelles et régionales.
- Niveaux de rareté.
- Collections thématiques.
- Récompenses de collections.
- Carte mystère.
- Qui suis-je ?
- Chronologie.
- Drapeaux et symboles.
- Photo mystère.
- Tutoriel et aide permanente.

Critère de validation :
Les mini-jeux et collections fonctionnent et participent à la progression.

## PHASE 8 — Compétition et classements

Objectif : développer la dimension compétitive nationale.

Tâches :
- Duels entre joueurs.
- Duels asynchrones.
- Questions identiques pour les participants.
- Gestion des égalités.
- Classements nationaux.
- Classements régionaux.
- Classements par catégorie.
- Classements hebdomadaires.
- Classements permanents.
- Ligues Bronze, Argent, Or, Platine, Diamant et Légende.
- Saisons de 30 jours.
- Tournois.
- Championnats régionaux.
- Coupe du Cameroun de Culture Générale.
- Hall of Fame.
- Archives des champions.
- Compétitions interrégionales.
- Récompenses compétitives.

Critère de validation :
Les résultats sont fiables, les classements cohérents et les règles compétitives respectées.

## PHASE 9 — Communauté et fonctionnalités sociales

Objectif : permettre aux joueurs d'interagir.

Tâches :
- Profils publics.
- Ajout et suppression d'amis.
- Demandes d'amitié.
- Statut en ligne et hors ligne.
- Classements entre amis.
- Invitations aux duels.
- Messages privés.
- Émojis et réactions.
- Notifications.
- Blocage et signalement.
- Modération.
- Commentaires sur les questions.
- Suggestions et corrections des joueurs.
- Évaluation des questions.

Restrictions :
- Pas de clans.
- Pas d'équipes.
- Pas de forum.
- Les groupes thématiques restent en attente d'une décision explicite.

Critère de validation :
Les interactions sociales fonctionnent avec les protections nécessaires.

## PHASE 10 — Back-office administratif

Objectif : donner à l'équipe la capacité de gérer le jeu sans modifier constamment le code.

Tâches :
- Authentification sur invitation.
- Gestion des invitations.
- Gestion des rôles.
- Gestion des permissions.
- Gestion des administrateurs.
- Gestion des modérateurs.
- Gestion des joueurs.
- Gestion des questions.
- Gestion des traductions.
- Gestion des destinations.
- Gestion des régions et médias.
- Gestion des personnages.
- Gestion des événements.
- Gestion des saisons et tournois.
- Gestion des récompenses.
- Gestion des publicités.
- Gestion des signalements.
- Gestion des commentaires.
- Statistiques et analyses.
- Journal d'activité.
- Sauvegardes et restauration.

Critère de validation :
Les administrateurs peuvent gérer les contenus et les opérations autorisées sans accès direct à la base de données.

## PHASE 11 — Landing Page officielle

Objectif : présenter le jeu, attirer des joueurs et faciliter leur inscription.

Application : `apps/landing`.

Tâches :

### A. Présentation
- Identité visuelle du jeu.
- Logo et slogan.
- Hero section immersive.
- Photographies authentiques du Cameroun.
- Présentation de l'univers 3D.
- Bouton principal « Jouer maintenant ».

### B. Découverte du jeu
- Concept.
- Exploration des dix régions.
- Modes de jeu.
- Quiz et apprentissage.
- Duels et compétitions.
- Collections et récompenses.
- Personnalisation des avatars.

### C. Conversion
- Création de compte.
- Connexion.
- Accès à l'application de jeu.
- Appels à l'action clairs.
- Présentation des plateformes disponibles.

### D. Confiance et information
- FAQ.
- Contacts.
- Réseaux sociaux.
- Politique de confidentialité.
- Conditions d'utilisation.
- Mentions légales.

### E. Technique
- Responsive design.
- Français et anglais.
- SEO.
- Optimisation des images.
- Temps de chargement réduit.
- Métadonnées de partage social.
- Mesure des visites et conversions dans le respect de la confidentialité.

Critère de validation :
La Landing Page est publiable indépendamment du jeu, présente correctement le produit et permet de rejoindre le parcours d'inscription.

## PHASE 12 — Recherche, recommandations et statistiques

Objectif : améliorer la navigation et le suivi des joueurs.

Tâches :
- Recherche globale.
- Suggestions de recherche.
- Filtres.
- Gestion des favoris.
- Recommandations conventionnelles.
- Difficulté adaptative.
- Statistiques personnelles.
- Forces et faiblesses.
- Records personnels.
- Objectifs individuels.
- Comparaisons.
- Historique des performances.

Critère de validation :
Les joueurs peuvent retrouver les contenus et suivre leur progression.

## PHASE 13 — Audio, accessibilité et immersion

Objectif : enrichir l'expérience tout en garantissant son accessibilité.

Tâches :
- Musiques originales ou licenciées.
- Ambiances musicales des dix régions.
- Effets sonores.
- Narration française et anglaise.
- Paramètres audio indépendants.
- Cinématiques.
- Écrans de chargement éducatifs.
- Taille du texte.
- Contraste renforcé.
- Mode daltonien.
- Sous-titres.
- Réduction des animations.
- Navigation simplifiée.
- Compatibilité avec les lecteurs d'écran lorsque possible.

Critère de validation :
L'expérience reste accessible et performante sur les appareils ciblés.

## PHASE 14 — Publicité, sécurité et finalisation

Objectif : préparer le produit à une exploitation réelle.

Tâches :
- Publicités récompensées.
- Publicités interstitielles aux transitions adaptées.
- Publicités natives.
- Limites de fréquence.
- Validation serveur des récompenses publicitaires.
- Gestion des déconnexions.
- Reconnexion.
- Sauvegarde automatique.
- Protection contre la triche.
- Détection des anomalies.
- Protection des comptes.
- Modération et sécurité des mineurs.
- Assistance.
- Analyse des performances.
- Sauvegardes.
- Tests de restauration.
- Optimisation 3D.
- Optimisation du bundle.
- Tests sur appareils modestes.
- Tests multi-navigateurs et plateformes.
- Vérification des parcours complets.

Critère de validation :
La version complète est stable, sécurisée, documentée et prête pour les étapes de publication autorisées.

---

# 4. OBJECTIF PRIORITAIRE DU SPRINT DU 4 DÉCEMBRE

Le sprint d'aujourd'hui doit produire une version locale réellement jouable.

Ordre de priorité :

1. Audit du code et stabilisation.
2. Finalisation des fondations.
3. Compte et création de profil.
4. Accueil du jeu.
5. Carte du Cameroun.
6. Première destination jouable.
7. Moteur de quiz.
8. Cinq questions et correction.
9. Chronomètre et gestion des vies.
10. Score et progression.
11. Sauvegarde de la partie.
12. Vérification du parcours complet.

La Landing Page et le back-office doivent être intégrés à l'architecture et avancés selon leur dépendance aux fondations communes.

**Important :** le sprint du jour est un objectif de livraison locale, pas une autorisation de supprimer les exigences de la V1.0.

---

# 5. MÉTHODE DE DÉVELOPPEMENT

Claude Code doit :

1. Inspecter avant de modifier.
2. Réutiliser le code fonctionnel.
3. Développer par blocs indépendants.
4. Tester chaque bloc.
5. Corriger les erreurs.
6. Vérifier les builds.
7. Mettre à jour la documentation.
8. Produire un rapport après chaque bloc.

Le porteur du projet pilote le développement et valide les décisions produit.

ChatGPT accompagne la planification, la revue technique et la rédaction des instructions.

---

# 6. RÈGLES DE PROTECTION DU PROJET

Sans autorisation explicite :

- Aucun déploiement.
- Aucun push GitHub.
- Aucun merge.
- Aucune migration distante.
- Aucun paiement réel.
- Aucune activation de publicité réelle.
- Aucune suppression irréversible.
- Aucun partage de secrets.
- Aucune modification des autres projets de l'ordinateur.

Le travail local doit être sauvegardé régulièrement.

---

# 7. CONDITIONS DE VALIDATION DE LA V1.0

La V1.0 ne sera considérée comme terminée que lorsque :

- Les trois applications sont opérationnelles.
- Les comptes et profils fonctionnent réellement.
- L'exploration des dix régions est disponible.
- Le moteur de quiz est complet.
- Le contenu prévu est intégré et vérifié.
- La progression et les récompenses sont fiables.
- Les modes compétitifs sont fonctionnels.
- Les fonctionnalités sociales validées sont opérationnelles.
- Le back-office est sécurisé et fonctionnel.
- La Landing Page est prête.
- Les fonctionnalités de recherche, statistiques et accessibilité sont intégrées.
- Les publicités et mécanismes économiques sont correctement validés.
- Les tests et contrôles de sécurité sont satisfaisants.
- La documentation est complète.

Aucune fonctionnalité validée ne doit être considérée comme terminée sur la seule base d'une interface visuelle ou d'une simulation.

**Principe directeur : livrer rapidement, mais ne jamais confondre une démonstration jouable avec une V1.0 complète.**

---
---

# PARTIE II — ANNEXES DE SUIVI (rédigées par Claude Code)

**État au 4 décembre 2026.** Les annexes se mettent à jour à chaque bloc livré.

Légende :
- ✅ réalisé et testé localement ;
- 🟡 partiel, ou code présent mais **non vérifié sur un vrai projet Supabase** ;
- 🧪 simulation de développement uniquement ;
- ❌ à faire.

Rappel : aucune migration n'a été appliquée à un projet Supabase, il n'en existe pas encore. Rien n'a été déployé ni poussé.

## Annexe A — État actuel par phase

### Phase 0 — Audit et stabilisation
| Tâche | État | Preuve / remarque |
|---|---|---|
| Dépôt Git examiné | ✅ | Branche `main`, commits locaux (aucun push) |
| Node.js 26.14.0, npm 11.21.3, Git 2.56.1 | ✅ | `docs/reports/2026-12-04-phase-a-initialisation.md` |
| Dépendances et scripts | ✅ | `npm run check` = typecheck + 573 tests + builds + contrôle anti-simulation |
| Fonctionnalités réelles / simulées identifiées | ✅ | Annexe A ; mode simulé signalé partout, limité à localhost |
| Configuration du backend | 🟡 | 10 migrations locales testées dans PostgreSQL (PGlite) ; aucun projet Supabase |
| Contraintes de performance | 🟡 | Qualité 3D automatique ; bundle du jeu 790 Ko (202 Ko compressés), à découper |
| Sauvegardes | ✅ | Copie Git complète hors du dossier de session : `Documents\Sauvegardes-jeu-cameroun\jeu-cameroun-2026-12-04-8741a26.bundle` (vérifiée, empreinte SHA-256 et procédure de restauration dans `LISEZMOI.txt`) |
| Rapport d'audit | ✅ | `docs/reports/2026-12-04-audit-jouable.md`, `…-phase-a-initialisation.md`, `…-revue-compte-profil.md` |
| `DEVELOPMENT_ROADMAP.md` | ✅ | ce fichier |

### Phase 1 — Fondations et architecture
| Tâche | État | Remarque |
|---|---|---|
| Monorepo npm workspaces | ✅ | |
| `apps/game` (TS + Three.js + Vite) | ✅ | |
| `apps/admin` (React + TS + Vite) | ✅ | |
| `apps/landing` | ❌ | **Application validée** (3e application officielle) ; non créée : technologie proposée en annexe G (Astro), à confirmer. Ne bloque pas les autres blocs |
| `packages/shared` | ✅ | langues, rôles admin, pseudonymes, régions, personnages, géographie, quiz (contrats et pré-contrôles), choix du backend |
| Configurations Vite | ✅ | jeu : port 5173 ; admin : port 5174 |
| Variables d'environnement | ✅ | `.env.example` (clé publique seulement), `.env*` ignorés par Git |
| Scripts dev / tests / builds | ✅ | `dev:game`, `dev:admin`, `test`, `typecheck`, `build`, `check` |
| Intégration Supabase préparée | 🟡 | Client et adaptateurs prêts ; pas de projet ni de CLI Supabase |
| Responsabilités de chaque application documentées | 🟡 | README ; `docs/architecture/` encore vide |

### Phase 2 — Comptes et profils joueurs
| Tâche | État | Remarque |
|---|---|---|
| Inscription e-mail + mot de passe | 🟡 | Branchée sur Supabase Auth ; parcours vérifié en 🧪 |
| Connexion e-mail + mot de passe | 🟡 | idem |
| Connexion Google | 🟡 | Code présent ; indisponible en 🧪 ; non testée |
| Vérification de l'adresse e-mail | 🟡 | Message affiché si Supabase l'exige ; dépend de la configuration du projet |
| Réinitialisation du mot de passe | 🟡 | Demande de lien (message neutre, anti-répétition), écran du nouveau mot de passe, déconnexion des autres appareils ; vérifiée en 🧪 et par 31 tests ; non testée sur Supabase réel. Voir `docs/decisions/2026-12-04-reinitialisation-mot-de-passe.md` |
| Gestion des sessions | 🟡 | Session Supabase par défaut, déconnexion ; pas de reprise testée |
| Liaison sécurisée des méthodes de connexion | ❌ | |
| Création du profil | ✅ SQL / 🟡 réel | Fonction serveur `create_my_profile` testée et durcie (revue du 4/12) |
| Choix du pseudonyme + disponibilité | ✅ SQL / 🟡 réel | Règles V1.0 définitives (migration 0004) : doublons normalisés, noms réservés exacts et sosies bloqués en base |
| Changement de pseudonyme (délai configurable) | ✅ SQL / ❌ écran | Fonction `change_my_pseudonym` testée ; pas d'écran |
| Choix de la région représentée | ✅ | Sans valeur par défaut |
| Sélection d'avatar | ⛔ retiré | Retiré le 7/12/2026 (migration 0017) : profil sans personnage ; initiales du pseudonyme comme identification visuelle |
| Personnalisation d'avatar | ⛔ retiré | Hors périmètre depuis le 7/12/2026 |
| Pack de bienvenue attribué une fois | 🟡 | Marqueur unique garanti par la base ; **contenu non crédité** (inventaire absent) |
| Profil et paramètres | 🟡 | Langue modifiable ; pas d'écran de paramètres |
| Suppression du compte | ❌ | |

### Phase 3 — Expérience visuelle et interface
| Tâche | État | Remarque |
|---|---|---|
| Écran de démarrage | ❌ | |
| Accueil du joueur | 🟡 | Accueil **provisoire** : emplacement photo, compteurs vides, boutons désactivés |
| Affichage niveau / XP / vies / coins | ❌ | Emplacements présents, aucune donnée (économie absente) |
| Interface bilingue FR/EN | ✅ | Changement à tout moment ; parité des traductions testée |
| Adaptation aux écrans | 🟡 | Mise en page adaptative ; pas de tests sur appareils réels |
| Scène 3D légère, qualité automatique, repli sans WebGL | ✅ | Décor de démonstration |
| Navigation, avatar/véhicule, destinations, paramètres, notifications, animations | ❌ | |

### Phase 10 — Back-office (déjà amorcé)
| Tâche | État | Remarque |
|---|---|---|
| Authentification sur invitation | ✅ SQL / 🟡 réel | Jetons hachés, expiration, révocation, acceptation |
| Rôles (super admin, admin, modérateur) et permissions serveur | ✅ SQL | RLS et `has_admin_role` ; routes protégées côté interface |
| Gestion des administrateurs (invitation, suspension) | 🟡 | Écran d'invitation ; suspension en SQL seulement |
| Journal d'activité | ✅ SQL | En ajout seul (modification et suppression interdites) ; pas d'écran de consultation |
| Amorçage du premier super administrateur | ✅ SQL | Une seule fois, non appelable par un client |
| Gestion des personnages de départ | ⛔ retiré | Section du back-office supprimée le 7/12/2026 (migration 0017) |
| Gestion des questions (liste paginée, recherche, filtres, formulaire bilingue complet, 3 formats, image, sources, circuit brouillon → vérification → validée → publiée → archivée, avis des modérateurs, versions et comparaison, refus IA) | ✅ SQL / ✅ écran 🧪 | Migration 0008, 35 tests SQL + 25 tests partagés/interface ; vérifiée en mode simulé ; Storage et Supabase réel : B2 ; aucune question réelle (B3). Voir `docs/decisions/2026-12-04-banque-de-questions-back-office.md` |
| Gestion des destinations (liste paginée, recherche, filtres, fiche bilingue en **12 rubriques**, photos et droits, sources, publication/dépublication, parcours principal, carte : coordonnées obligatoires et contrôlées) | ✅ SQL / ✅ écran 🧪 | Migrations 0006 + 0009 + 0010, 29 tests SQL + 31 tests partagés/interface ; vérifiée en mode simulé ; Storage et Supabase réel : B2 ; aucune donnée réelle ni contour de région (B3). Voir `docs/decisions/2026-12-04-destinations-back-office.md` et `docs/decisions/2026-12-04-rubriques-destinations.md` |
| Tableau de bord, modération | ❌ | Écrans squelettes |
| Toutes les autres tâches de la phase 10 | ❌ | |

### Phases 4 à 9 et 11 à 14
❌ **Rien n'est commencé**, sauf ce qui suit :
- le modèle des **10 régions** (codes ISO, noms FR/EN) existe en base et dans `packages/shared` (phase 4) ;
- le **modèle géographique** (phase 4) : départements, arrondissements, localités, destinations, sources, photos, publication et progression du joueur (migration 0006, 44 tests SQL). **Aucune donnée réelle** n'est saisie ; ni carte, ni écran ;
- le **moteur de quiz serveur** (phases 5 et 6) : banque de questions bilingue (QCM, vrai/faux, photo ; statut éditorial, versions, historique, sources ; IA jamais officielle), parties de 5 questions, chronomètres 30/20/15 s et points 100/200/300 contrôlés par le serveur, réussite à 4/5, vies (3, +1/30 min, pause à zéro), historique, statistiques, récompenses idempotentes (montants à 0). Migration 0007, 45 tests SQL. **Aucune question réelle** ; pas d'écran de quiz dans le jeu. La banque se gère depuis le back-office (S9, migration 0008). Voir `docs/decisions/2026-12-04-moteur-de-quiz.md` ;
- la règle d'**exploration** (parcours principal structuré + choix libre parmi les destinations d'une étape) est calculée et testée dans `packages/shared` (phases 4 et 5) ;
- les **protections générales** sont amorcées (phase 14) : RLS sur toutes les tables, aucun secret côté client, mode simulé interdit en production ;
- l'**étude de compatibilité Jouable.app** est faite sur documentation, sans test réel (phase 14 et blocage B5).

## Annexe B — Contrôle de conservation des fonctionnalités validées

Chaque fonctionnalité validée du cahier des charges a été recherchée dans la roadmap. **Aucune n'a été supprimée.** Les éléments ci-dessous ne sont pas nommés explicitement dans la roadmap. Ils **restent dans la V1.0**, et cette annexe les rattache à une phase pour qu'ils ne soient pas oubliés.

| Fonctionnalité validée (cahier des charges) | § | Phase de rattachement proposée |
|---|---|---|
| Mode **Défi quotidien** (renouvellement à l'heure serveur) | 7.3 | 5 (moteur) puis 6 (récompenses) |
| Mode **Quiz par catégorie** | 7.4 | 5 |
| Correction : transition de 5 s et bouton « Continuer » ; points et temps affichés | 6.5 | 5 |
| Score de base 100 / 200 / 300 et bonus de réussite parfaite (5/5) | 6.6 | 5 |
| Structure d'une question : statut éditorial, version, droits d'image | 6.4, 6.7 | 5 et 10 |
| Aucune question officielle générée par IA ; validation humaine | 6.7 | 5 et 10 |
| À zéro vie : pause, sauvegarde et reprise exacte | 8.2 | 6 (et sprint, point 9) |
| Calendrier de récompenses sur 7 jours | 8.5 | 6 |
| **Événements spéciaux** côté joueur (20 mai, 11 février, CAN…) | 8.8 | 6 (joueur) et 10 (administration) |
| Contenu du pack de bienvenue (coins, 3 vies, véhicule, avatar, badge, 50/50, indice) | 8.10 | 2 (marqueur) et 6 (crédit) |
| Titres de niveau (Nouveau voyageur … Légende du Cameroun) et **titres honorifiques** au choix | 8.1, 10.4 | 6 et 8 |
| Profil public contrôlé par la confidentialité | 10.2, 11.9 | 9 |
| **Tableau de bord régional** | 10.10 | 8 |
| **Carte compétitive** du Cameroun | 10.11 | 8 (réutilise la carte de la phase 4) |
| Calcul interrégional normalisé, indépendant du nombre de joueurs | 10.9 | 8 |
| Messagerie limitée **aux amis** | 11.2 | ⛔ retirée (7/12/2026) |
| Signalement d'erreur sur les questions (6 motifs, suivi du statut) | 11.8 | 9 et 10 |
| Analytique publicitaire | 12.5 | 10 et 14 |
| Étude des régies (Adsterra, AdSense…) et vérification des publicités récompensées | 12.3, 12.4 | 14 (étude à lancer tôt) |
| Interstitiels : une publicité toutes les 3 destinations réussies, configurable ; aucune pendant une question ou un duel en direct | 12.2 | 14 |
| **PDF externe** de questions (~1 700 FCFA, Chariow / Maketou), hors du jeu | 12.6, 20 | 11 (lien éventuel, voir D9) |
| Contenus administrables sans redéploiement : programmer, annuler/restaurer, historique, validation | 14.2 | 10 |
| Statistiques produit : rétention J1/J7/J30, abandons… | 14.3 | 10 |
| Support : réclamations de récompenses, suivi des demandes | 14.6 | 10 et 14 |
| Idempotence : pas de double récompense ni double dépense à la reconnexion | 15 | 6 et 14 |
| Ambiances par écran (menu, voyage, quiz, victoire…) | 16.2 | 13 |
| Suppression du compte : période de grâce, anonymisation des classements | 17.4 | 2 |
| Protection des mineurs et collecte minimale | 17.5 | 2, 9 et 14 |
| Qualité graphique automatique, **sans réglage manuel** | 17.2, 18 | 3 (déjà en place) |
| Caméras et cinématiques (dont le niveau 50) | 4.3, 4.4 | 3, 4 et 13 |
| Plateformes : Jouable.app, puis Play Store ; étude iOS et ordinateurs ; synchronisation entre appareils | 3.2, 19.8 | 14 (étude en parallèle, dès que possible) |
| Exclusions confirmées : hors ligne, spectateur, achats réels, échanges entre joueurs, clans/équipes, forum ; groupes en attente | 12.1, 10.12, 8.13, 11.3–11.5 | rappel transversal |

## Annexe C — Dépendances entre phases

```text
Phase 0 ──► Phase 1 ──┬──► Phase 2 (comptes) ──┬──► Phase 6 (économie) ──┬──► Phase 7 (collections, mini-jeux)
                      │                        │                         ├──► Phase 8 (compétition) ◄── Phase 9 (amis)
                      │                        │                         └──► Phase 14 (publicité)
                      ├──► Phase 3 (interface) ┤
                      │                        └──► Phase 9 (social) ◄── Phase 10 (modération)
                      ├──► Phase 4 (carte) ──► Phase 5 (quiz) ──► Phase 6
                      ├──► Phase 10 (back-office) : en continu, module par module
                      └──► Phase 11 (landing) ◄── Phase 2 (parcours d'inscription) + identité visuelle (D2)
Phase 12 (recherche, stats) ◄── données des phases 4, 5, 8
Phase 13 (audio, accessibilité) : en continu ; l'audio dépend des droits sur les musiques
```

Dépendances déterminantes :
1. **Supabase réel**, local ou distant, conditionne la validation « réelle » des phases 2 et 5 à 14. Aujourd'hui, le serveur n'est testé que dans PGlite.
2. Le **moteur de quiz** (phase 5) a besoin du modèle géographique et des destinations (phase 4, §19.6) : une destination porte ses 5 questions.
3. Les **vies, le score et la progression** (phase 6, sprint points 9-10) doivent être calculés par des fonctions serveur dès le moteur de quiz (§8.2, §6.3). Sinon, il faudrait les réécrire.
4. Le **contenu vérifié** (questions sourcées, photos avec droits) conditionne tout ce qui est présenté comme réel.
5. Chaque module joueur a sa contrepartie **back-office** (phase 10). Sans elle, le contenu ne se gère qu'en SQL de développement.
6. La **landing** (phase 11) dépend de l'identité visuelle, du nom, des pages légales et du parcours d'inscription de la phase 2.

## Annexe D — Contradictions et décisions ouvertes (non tranchées)

### Contradictions relevées
| # | Constat | Sources | À décider |
|---|---|---|---|
| D1 | Le cahier prévoit **deux** applications (§19.1, §19.2). La roadmap en prévoit **trois** (ajout de `apps/landing`). | cahier §19 / roadmap §2.1 | ✅ **Tranché** : trois applications (`apps/game`, `apps/admin`, `apps/landing`) ; la landing est validée. Seule sa technologie reste à confirmer (proposition : annexe G) |
| D2 | Les dossiers `docs/` diffèrent : roadmap `architecture/ database/ development/` ; cahier et dépôt `architecture/ decisions/ reports/` | roadmap §2.1 / cahier §19.2 | Garder les cinq dossiers, ou fusionner ? (les rapports existants sont dans `reports/`) |
| D3 | La racine s'appelle `cameroon-quiz/` dans la roadmap ; le paquet s'appelle `jeu-culture-cameroun` ; le nom du jeu n'est **pas choisi** (§2.2, §21) | roadmap §2.1 / cahier | `cameroon-quiz` est-il un nom de dossier provisoire ou une décision de nom ? |
| D4 | Le cahier §2 cite « rejoindre des **équipes** », et §10.6 les tournois « **interéquipes** ». Les §11.3 et la roadmap phase 9 **excluent** clans et équipes | cahier §2, §10.6 / §11.3 | Retirer ces deux mentions du cahier ? (rien n'est développé en attendant) |
| D5 | « Défis collectifs » (roadmap phase 6) et « missions collectives » (§8.7) : collectives **à quelle échelle**, sachant que les équipes sont exclues ? (tous les joueurs, une région, des amis) | roadmap phase 6 / §8.7, §11.3 | À préciser |
| D6 | La roadmap §2.3 et le critère de la phase 6 disent « validées côté serveur **en production** ». Le cahier (§1.1 point 8, §25) exige la validation serveur **sans exception** | roadmap / cahier | Recommandation : appliquer la règle serveur **dès maintenant**, le mode simulé restant marqué « simulation » |
| D7 | Sprint : « version locale **réellement** jouable ». Or « comptes réels » et « validation serveur » demandent un Supabase réel (blocage B2), et le contenu doit être vérifié (blocage B3) | roadmap §4 / §7 | Ce qu'on accepte pour la démonstration du jour (voir annexe E) |
| D8 | Jouable.app n'accepte qu'**un seul fichier HTML** (audit du 4/12). Les builds actuels font plusieurs fichiers. Les trois applications doivent être hébergées quelque part | audit / roadmap phase 11, 14 | Hébergement de la landing et du back-office ; jeu en fichier unique ? |
| D9 | Le PDF externe (§12.6) n'apparaît pas dans la roadmap. La landing pourrait-elle y renvoyer ? | cahier §12.6 / roadmap phase 11 | À décider |

### Paramètres encore ouverts (cahier §21 et revues)
Ces valeurs ne seront **pas inventées**. Elles seront rendues configurables, avec une valeur provisoire **signalée comme telle** seulement si vous l'acceptez.
- Nom, logo, mascotte, identité visuelle, slogan (indispensables à la landing).
- Seuils d'XP des 50 niveaux, montants de coins et de récompenses, contenu chiffré du pack de bienvenue.
- Formules des bonus de rapidité, de série et de perfection.
- Durée des voyages animés (5 à 12 s évoqués, à valider par prototype).
- Heure et fuseau des réinitialisations quotidiennes, hebdomadaires et saisonnières.
- Règles de reconnexion et d'abandon des duels ; seuils des ligues ; fréquence et capacité des tournois ; qualification pour la Coupe.
- Plafonds publicitaires et régie compatible.
- Sources des questions, photos et sons, et droits d'utilisation.
- Exigences légales et conservation des données ; appareils minimums ; calendrier de publication.
- Issus des revues : délai de changement de pseudonyme (30 j proposés), durée des invitations admin (72 h), droit des administrateurs d'inviter des modérateurs.
- ✅ **Tranché le 4/12/2026** : règles des pseudonymes (alphabet latin + lettres camerounaises, chiffres ASCII, sosies exclus, unicité insensible à la casse / aux accents / aux barres, noms réservés exacts). Voir `docs/decisions/2026-12-04-regles-pseudonymes.md`.
- Groupes thématiques : en attente, ne rien développer.

### Blocages
| # | Blocage | Effet | Levée possible |
|---|---|---|---|
| B1 | ~~Aucun commit Git, aucune sauvegarde~~ **Levé en partie le 4/12** : commits locaux et copie Git complète dans `Documents\Sauvegardes-jeu-cameroun\`. Le dossier de travail reste celui d'une session | Le travail postérieur à la dernière copie n'est sauvegardé qu'au prochain commit + nouvelle copie | Conserver le dossier à un emplacement durable (proposé par l'application) ; refaire une copie après chaque bloc commité |
| B2 | **Pas de projet Supabase**, ni local ni distant | Comptes, Google, e-mails et logique serveur non vérifiables en conditions réelles | (a) projet Supabase de développement ; ou (b) Supabase **local** (CLI + Docker, aucune donnée en ligne), à installer avec votre accord |
| B3 | **Pas de contenu vérifié** : questions sourcées, photos avec droits, première destination | Impossible de présenter une destination comme réelle | Vous fournissez 1 destination + au moins 10 questions vérifiées (5 + renouvellement). Sinon, contenu de démonstration **marqué « non vérifié »** et jamais publié |
| B4 | Valeurs d'économie non définies (XP, coins) et formules des bonus (rapidité, série, perfection) | Score limité au score de base ; aucune récompense versée | Paramètres prêts (`quiz_bonus_rules`, `quiz_reward_rules`) à **0** : il suffit de fixer les valeurs, sans déploiement |
| B5 | Compatibilité Jouable.app non testée (un seul fichier, CSP, accès à Supabase) | Hébergement final incertain | Publication d'une page sonde par vous (`docs/reports/jouable/sonde-jouable.html`) |
| B6 | Données géographiques des 10 régions (contours) : source et licence à choisir | Carte du Cameroun du sprint | Proposer 2 ou 3 sources ouvertes avec leurs licences ; à défaut, carte schématique signalée comme telle |

## Annexe E — Plan d'exécution priorisé

Principe : finir chaque bloc (tests, build, rapport) avant le suivant. Les blocs marqués ⏸ attendent une décision ou une autorisation.

### Sprint du 4 décembre — version locale jouable
| Ordre | Bloc | Réutilise | Dépend de | État |
|---|---|---|---|---|
| S0 | **Sauvegarde** : premier commit Git local (aucun push) | tout l'existant | votre accord | ✅ commit local fait ; dossier encore temporaire (B1) |
| S1 | Audit et stabilisation | rapports existants, ce fichier | — | ✅ |
| S2 | Fondations : squelette `apps/landing` (FR/EN, build, scripts), `docs/` | monorepo, `packages/shared` | technologie (annexe G), D2 | ⏸ confirmation de la technologie |
| S3 | Comptes : **réinitialisation du mot de passe** | adaptateurs compte | — | ✅ (🧪 ; Supabase réel : B2) |
| S4 | Backend local réel | migrations, tests | B2 | ⏸ |
| S5 | Accueil : brancher niveau, XP, vies et coins sur le serveur | accueil provisoire | S8, S9 | ❌ |
| S6 | **Modèle géographique et destinations** (régions → départements → arrondissements → localités ; destinations bilingues, photos, sources, publication ; progression ; structures du back-office) | table `regions`, permissions admin | — | ✅ modèle (commité : aa42c83) |
| S6b | Carte du Cameroun (sélection des régions) | S6, scène 3D | B6 (contours et licence) | ❌ |
| S7 | Première destination jouable : **Yaoundé** (fiche sourcée en 12 rubriques, contour réel du Centre, import local) | S6, S9d | B3 (vérification humaine, questions, photos) | 🟡 brouillon non jouable : 12 rubriques sourcées, 5 questions proposées (IA, brouillon), photos classées ; vérifications humaines en attente ([rapport](docs/reports/2026-12-04-yaounde-pilote.md), [finalisation](docs/reports/2026-12-04-yaounde-finalisation.md)) |
| S8 | **Moteur de quiz serveur** : tentative, 5 questions, heure serveur, chronomètre 30/20/15 s, correction, 4/5 pour valider, nouvelles questions à la tentative suivante | S6 | B3 (contenu) | ✅ serveur (commité : e3f301e) ; écran ❌ |
| S9 | **Vies** (3 max, −1 par erreur en aventure, +1 toutes les 30 min à l'heure serveur, pause à zéro), score de base 100/200/300, progression | S8 | B4 (XP) | ✅ serveur (livré avec S8) ; XP/niveaux : B4 ; écran ❌ |
| S10 | Sauvegarde et reprise de la partie | S8, S9 | — | 🟡 serveur prêt (chaque réponse enregistrée, reprise après coupure, pause à zéro vie) ; écran de quiz et reprise côté jeu ❌ |
| S9b | **Banque de questions dans le back-office** (bloc demandé sous le nom « S9 ») : recherche, filtres, pagination, formulaire complet, circuit de validation, avis, versions, comparaison | S8 | B3 (contenu) | ✅ (commité : 5f80969) |
| S9c | **Destinations dans le back-office** : liste, filtres, fiche bilingue, photos et droits, sources, publication, parcours principal | S6 | B2 (Storage), B3 (contenu) | ✅ (commité : 4058749) |
| S9d | **Douze rubriques des destinations, coordonnées des destinations cartographiées ou jouables, photos publiées protégées par la base** (migration 0010) | S9c | B3 (contours des régions, contenu) | ✅ (sauvegarde préalable faite ; non commité) |
| S11 | Parcours complet vérifié (tests automatisés + navigateur) | tout | — | ❌ |

### Après le sprint (ordre recommandé)
1. **Phase 2, fin** : liaison des méthodes de connexion, écran de paramètres et de changement de pseudonyme, suppression du compte avec période de grâce. ~~Back-office des avatars de départ~~ (✅ 04/12).
2. **Phase 10, contenus** : ~~gestion des questions~~ (✅ 04/12), traductions, ~~destinations et médias~~ (✅ 04/12 : écrans du back-office ; contenu réel : B3). C'est nécessaire pour remplir le jeu sans SQL.
3. **Phases 4 et 5, complétion** : toutes les régions et destinations, album, défi quotidien, quiz par catégorie, formats image et vrai/faux, personnages secondaires.
4. **Phase 6** : inventaire et journal des transactions d'abord (idempotents), puis coins, XP, 50 niveaux, bonus, boutique, calendrier, séries, missions, retour ; crédit du pack de bienvenue.
5. **Phase 3, complétion** : navigation, notifications, avatar et véhicule, animations.
6. **Phase 11, landing** : dès que l'identité visuelle et les pages légales sont disponibles ; en parallèle, elle ne dépend pas du jeu.
7. **Phase 9** : amis, profils publics, blocage et signalement, messagerie entre amis ; modération dans le back-office.
8. **Phase 8** : duels (asynchrones d'abord, puis en direct), classements, ligues, saisons, tournois, championnats, Coupe, Hall of Fame, tableau de bord régional, carte compétitive.
9. **Phase 7** : cartes, collections, mini-jeux, tutoriel.
10. **Phase 12**, puis **phase 13** (l'accessibilité au fil de l'eau, l'audio dès que les droits sont réglés).
11. **Phase 14** : l'étude des régies et des plateformes est à lancer **tôt**, en parallèle ; ensuite l'intégration publicitaire, l'anti-triche, les sauvegardes testées, les optimisations et les tests sur appareils.

## Annexe F — Journal des blocs livrés
| Date | Bloc | Rapport |
|---|---|---|
| 04/12/2026 | Audit Jouable.app et environnement | `docs/reports/2026-12-04-audit-jouable.md` |
| 04/12/2026 | Phase A : monorepo, jeu, back-office, migrations profils et admin | `docs/reports/2026-12-04-phase-a-initialisation.md` |
| 04/12/2026 | Compte et création de profil joueur | `docs/reports/2026-12-04-compte-et-profil-joueur.md` |
| 04/12/2026 | Revue technique compte/profil (4 défauts corrigés) | `docs/reports/2026-12-04-revue-compte-profil.md` |
| 04/12/2026 | Feuille de route officielle intégrée et analysée | ce fichier |
| 04/12/2026 | Règles des pseudonymes V1.0 (migration 0004, parité client ↔ serveur testée) — **sujet clôturé** | `docs/decisions/2026-12-04-regles-pseudonymes.md` |
| 04/12/2026 | Réinitialisation du mot de passe des joueurs | `docs/decisions/2026-12-04-reinitialisation-mot-de-passe.md` |
| 04/12/2026 | Catalogue des personnages de départ (back-office + choix du joueur, migration 0005) | `docs/decisions/2026-12-04-personnages-de-depart.md` |
| 04/12/2026 | Sauvegarde vérifiable (copie Git complète hors du dossier de session) | `Documents\Sauvegardes-jeu-cameroun\LISEZMOI.txt` |
| 04/12/2026 | S6 : modèle géographique et destinations (migration 0006, exploration préparée, structures du back-office) | `docs/decisions/2026-12-04-modele-geographique.md` |
| 04/12/2026 | S8 : banque de questions et moteur de quiz serveur, vies, progression, historique (migration 0007) | `docs/decisions/2026-12-04-moteur-de-quiz.md` |
| 04/12/2026 | S9 : gestion de la banque de questions dans le back-office (migration 0008, circuit de validation, versions, avis, recherche) | `docs/decisions/2026-12-04-banque-de-questions-back-office.md` |
| 04/12/2026 | Gestion des destinations dans le back-office (migration 0009 en lecture seule, liste, fiche, photos, sources, parcours) | `docs/decisions/2026-12-04-destinations-back-office.md` |
| 04/12/2026 | Douze rubriques des destinations, coordonnées obligatoires sur la carte et dans le parcours, photos publiées protégées (migration 0010) | `docs/decisions/2026-12-04-rubriques-destinations.md` |

## Annexe G — Les trois applications et la technologie de la landing

### Rappel : architecture officielle à trois applications (validée)
| Application | Rôle | Technologie | État |
|---|---|---|---|
| `apps/game` | Le jeu (joueurs) | TypeScript, Three.js, Vite | En cours |
| `apps/admin` | Le back-office (administrateurs et modérateurs) | React, TypeScript, Vite | En cours |
| `apps/landing` | Le site de présentation officiel (visiteurs, référencement) | **À confirmer** (proposition ci-dessous) | Non créé |

Les trois applications partagent `packages/shared` (langues, régions, règles communes) et le même backend Supabase. L'existence de la landing n'est **pas** une décision en attente.

### Proposition technique : Astro (recommandée)
| Critère | Astro | Repli : pages HTML statiques avec Vite (multi-pages) |
|---|---|---|
| Légèreté | Pages statiques, **aucun JavaScript par défaut** ; scripts ajoutés seulement là où c'est utile | Statique, aucun cadre |
| Référencement | HTML complet généré à la construction, plan du site, balises par page | HTML complet, plan du site à écrire à la main |
| Bilingue FR/EN | Routage par langue intégré (`/fr/`, `/en/`, `hreflang`) | À organiser à la main |
| Cohérence avec le monorepo | Basé sur **Vite**, TypeScript ; peut importer `@jcc/shared` | Identique |
| Maintenance | Composants `.astro` simples, contenus en Markdown possibles | Duplication des en-têtes et pieds de page |
| Hébergement | Fichiers statiques : tout hébergeur statique | Idem |

Recommandation : **Astro**, en génération statique, sans cadre d'interface côté client. Le repli Vite multi-pages reste possible sans changer l'architecture. Ce choix **ne bloque pas** le chantier géographique ni les blocs S7 à S11 : la landing dépend surtout de l'identité visuelle, du nom et des pages légales (annexe C).
