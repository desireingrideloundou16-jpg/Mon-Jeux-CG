# Dossier de préparation au lancement — 08/12/2026

## Verdict

**BÊTA NON PRÊTE.**

Le logiciel est prêt pour une recette en préproduction. En revanche, la bêta ne peut pas s'ouvrir, pour deux raisons :
- **Aucun contenu réel n'est publiable.** Il n'y a aucune destination réelle publiée et aucune question humaine validée. Les testeurs n'auraient donc rien de réel à jouer.
- **Aucune infrastructure réelle n'existe.** Il n'y a ni projet Supabase, ni hébergement, ni envoi d'e-mails, et aucun texte légal n'a été validé.

Les tests automatisés passent, mais cela ne suffit pas à déclarer le jeu prêt.

Rien n'a été déployé, poussé, migré à distance ou publié. Aucune régie publicitaire et aucun service payant n'ont été activés.

## 1. Fonctionnalités prêtes (fonctionnelles et testées)

Ces fonctions sont testées automatiquement et parcourues dans le navigateur sur le backend local. Elles n'ont **pas été essayées sur un vrai téléphone**.

| Domaine | État |
|---|---|
| Authentification e-mail et mot de passe | Prêt : inscription, connexion, réinitialisation, session expirée, retour Google annulé |
| Profil | Prêt : pseudonyme, région représentée, langue |
| Carte et destinations | Prêt : carte 2D/3D, fiche en 12 rubriques, parcours, aperçu éditorial |
| Moteur de quiz | Prêt : 5 questions, chronomètre, correction serveur, reprise après coupure réseau, idempotence |
| Quatre modes | Prêts : aventure, défi du jour, quiz par catégorie, duels (différé et en direct, départage) |
| Mini-jeux | 6 mini-jeux, sans perte de vie |
| Progression | Prête : XP, 50 niveaux et titres, calendrier de 7 jours, séries, badges, historiques |
| Vies et aides | Prêtes : vies dans le temps, pause sans vie, aides 50/50 et indice |
| Quiz Coins | Prêts : uniquement pour les vies et les aides, achats idempotents |
| Collections et défis collectifs | Prêts |
| Classements, ligues, tournois | Prêts : national, régional, ligues, tournois à élimination, Hall of Fame |
| Back-office | Prêt : 12 modules, rôles vérifiés par le serveur, validation éditoriale, statistiques, modération |
| Analytics | Prêt : agrégats sans donnée personnelle ; « non mesuré » quand rien n'est mesuré |
| 3D et audio | Prêts : décors régionaux, chargement différé, qualité automatique, réglages |
| Sécurité | Prête : RLS, fonctions contrôlées, médias privés (0027), garde de build, contrôle des secrets |
| Sauvegardes | Prêtes : export et restauration vérifiés |

## 2. Fonctionnalités développées mais incomplètes ou en attente de configuration

| Élément | Ce qui manque |
|---|---|
| **Règles de jeu (18 jeux de règles)** | **Mise à jour du 08/12 : valeurs validées, configurées en local et préparées dans `docs/infrastructure/parametres-preproduction.sql` (testé localement, non exécuté ; date de début de saison à saisir).** Avant cette date : les valeurs n'étaient pas décidées. Concerné : récompenses, prix de la boutique, défi du jour, quiz par catégorie, duels, saisons, ligues, mini-jeux, séries, titres, objectifs de contenu. Le backend local utilise des propositions provisoires (`scripts/local-backend/local-settings.json`). Sur une base neuve, les valeurs sont nulles ou à zéro (vérifié). **En production, ces fonctions restent donc désactivées ou sans récompense tant que vous n'avez pas fixé les valeurs** : prix de la boutique non définis, défi du jour et quiz par catégorie fermés, fuseau des réinitialisations quotidiennes non défini, etc. Seules les règles de base du quiz (5 questions, seuil de 4) et des vies (3, une toutes les 30 min) sont fixées. |
| Connexion Google | Code prêt ; identifiants Google Cloud absents. **Non testée.** |
| E-mails (confirmation, réinitialisation) | SMTP non configuré. Avec Supabase sans SMTP, l'envoi est très limité. |
| Publicités | Cadre complet : séances, rappel signé, plafonds, aucune publicité pendant une partie ou un duel en direct (0028) ; jeu web et application Android, audiences et écran d’âge neutre, statistiques par plateforme (0030, voir `docs/infrastructure/publicite-web-android.md`). **Aucune régie branchée.** |
| Photographies | Pipeline et droits prêts ; **aucune photo réelle**. Le jeu affiche des emplacements réservés explicites. |
| Landing | Pages FR/EN prêtes. Nom, contact, domaine, captures et textes légaux restent à compléter. Pages « noindex » tant que le domaine n'est pas fourni. |
| Compartiment `avatars` | Vestige de la migration 0005, sans aucun envoi possible. À supprimer côté Supabase après accord. |

**Partiellement développé :**
- Contours de régions : seul le Centre a un contour sourcé.
- Questions photo : aucune n'existe, faute de photos.

**Non développé :**
- Application mobile installable (le jeu est une application web).
- Paiements réels : hors périmètre ; les Quiz Coins ne s'achètent pas.

## 3. Contenus réels disponibles (base locale)

| Contenu | Réel et prêt | Détail |
|---|---|---|
| Destinations publiées | **0** | Yaoundé : 12 rubriques FR/EN en brouillon, coordonnées **non vérifiées** par une personne |
| Destinations candidates | 173 | Planification uniquement. Jamais jouables ; 94 restent « à sourcer ». |
| Questions publiées | **0** | 26 questions bilingues en brouillon, toutes **d'origine IA**, donc non validables |
| Photos | **0** | — |
| Données de démonstration | 2 destinations, 18 questions | Marquées « DÉMO » et refusées par la base hors du backend local |

L'avancement vers l'objectif de 10 000 questions est de **0 % publié**.

## 4. Contenus manquants pour la bêta

Minimum : **une** destination entièrement validée. Pour cette destination, il faut :
- des coordonnées vérifiées par une personne ;
- les 12 rubriques relues ;
- des sources vérifiées ;
- des photos aux droits vérifiés, ou aucune photo ;
- **au moins 5 questions écrites ou réécrites par une personne**, bilingues, validées puis publiées, avec explication et source.

Recommandé pour 100 à 200 testeurs :
- 3 à 5 destinations, dont au moins une hors du Centre ;
- au moins 25 à 50 questions publiées ;
- assez de questions par catégorie pour ouvrir les quiz par catégorie et le défi du jour.

## 5. Résultats des tests et builds

Voir le rapport [2026-12-08-etape8-finalisation.md](../reports/2026-12-08-etape8-finalisation.md) (chiffres exacts de cette étape).

## 6. Sécurité

| Point | État |
|---|---|
| Photos en brouillon lisibles par adresse directe | **Corrigé** (0027) : compartiments privés, liens signés pour les seuls médias publiés et autorisés |
| Publicité pendant une partie ou un duel en direct | **Bloquée côté serveur** (0028) |
| Clés préproduction et production mélangées, configuration commune | **Refusées** au build de déploiement |
| Adresses `localhost` dans les redirections Auth | **Retirées** de `config.toml` |
| À vérifier sur un vrai projet | Création des compartiments et politiques Storage par `db push`, limites d'envoi d'e-mails, en-têtes de l'hébergeur |
| Back-office | Rôles vérifiés par le serveur et `noindex`. **Restriction d'accès à l'hébergement** (accès réservé, liste d'adresses ou protection par mot de passe de l'hébergeur) **à décider**. |

Aucun problème de sécurité ouvert n'est connu dans le code.

## 7. Configuration Supabase nécessaire

Deux projets : préproduction et production. Ils doivent avoir des adresses et des clés distinctes ; le build le vérifie.

Étapes :
1. `db push` des 29 migrations, **sans** seed.
2. Vérifier que les compartiments sont privés.
3. Créer le premier super-administrateur avec `bootstrap_super_admin` (éditeur SQL).
4. Configurer Auth : `site_url`, redirections, confirmation e-mail, SMTP, Google.
5. Saisir les 18 jeux de règles décidés.
6. Déployer la fonction Edge publicitaire **seulement** quand une régie est choisie.

Procédure complète : [mise-en-production.md](../infrastructure/mise-en-production.md).

## 8. Identifiants et accès à fournir

- Compte Supabase (organisation, projets et plan).
- Identifiants Google OAuth (ID client et secret), et l'écran de consentement validé par Google.
- Fournisseur SMTP : domaine d'envoi, SPF et DKIM.
- Accès à l'hébergeur et au gestionnaire DNS.
- Adresse e-mail du premier super-administrateur.
- Plus tard : compte de la régie publicitaire et secret de rappel.

## 9. Hébergement et domaines à choisir

- Hébergeur de fichiers statiques compatible avec les fichiers `_headers` (Cloudflare Pages ou Netlify par exemple), ou recopie des en-têtes.
- Trois adresses :
  - jeu ;
  - back-office, avec un accès restreint ;
  - landing.
- Nom définitif du jeu, puis domaine.

## 10. Publicité et services externes à connecter (avec votre autorisation)

- **Régies publicitaires (web et Android) :** non choisies. Chacune doit fournir une vérification serveur à serveur (rappel signé) ; à défaut, aucune vidéo récompensée sur cette plateforme. Android : SDK natif via un plugin (pas une simple WebView), conforme au programme Familles si l'audience comprend des enfants. Identifiants de test et de production distincts à fournir. Aucun revenu n'est affiché sans relevé importé de la régie. Détails : [publicite-web-android.md](../infrastructure/publicite-web-android.md).
- **Stockage des sauvegardes hors de Supabase :** non choisi.
- **Outil de questionnaire pour la bêta :** non choisi.

## 11. Pages légales à faire valider

Ces pages sont des **projets** marqués comme tels, avec des champs `[À COMPLÉTER]` :
- politique de confidentialité ;
- conditions d'utilisation ;
- mentions légales.

Les points suivants restent à faire vérifier par un juriste : identité de l'éditeur, contact, hébergeur, âge minimum, durée de conservation des données, droit applicable, mentions sur la publicité.

## 12. Actions qui nécessitent votre autorisation

- Créer les projets Supabase et choisir leur facturation.
- Exécuter `db push` en préproduction, puis en production.
- Pousser la configuration Auth.
- Déployer chaque application.
- Pousser le code sur Git.
- Choisir et activer une régie publicitaire.
- Brancher des services externes (SMTP, sauvegardes, questionnaire).
- Publier la landing.
- Inviter les testeurs.
- Supprimer le compartiment `avatars`.
- Publier tout contenu.

## Conditions qui empêchent le lancement

**Bloquant la bêta :**

| Type | Blocage |
|---|---|
| Éditorial | 0 destination réelle publiée ; coordonnées de Yaoundé non vérifiées |
| Éditorial | 0 question humaine validée et publiée (26 questions d'origine IA, non publiables) |
| Éditorial | 18 jeux de règles de jeu non décidés (récompenses, prix, modes, saisons) |
| Technique | Aucun projet Supabase de préproduction, ni migration appliquée |
| Technique | Aucun hébergement, aucun SMTP |
| Technique | Aucun essai sur un vrai téléphone Android ; application Android (`apps/android`, Capacitor) prête mais jamais compilée : JDK 21 et SDK Android à installer (voir `docs/infrastructure/application-android.md`) |
| Juridique | Confidentialité et conditions non validées, contact absent (nécessaires pour recueillir le consentement des testeurs) |
| Commercial | Nom du jeu non choisi (acceptable en bêta privée sous un nom provisoire) |

**Bloquant en plus pour le lancement public :**

| Type | Blocage |
|---|---|
| Éditorial | Volume de contenu suffisant : plusieurs destinations par région et des centaines de questions publiées |
| Éditorial | Photos aux droits vérifiés |
| Technique | Projet de production, sauvegardes hors de Supabase, Google OAuth vérifié |
| Technique | Résultats de bêta analysés et bugs bloquants corrigés |
| Juridique | Mentions légales complètes ; mentions publicitaires si une régie est activée |
| Commercial | Nom et domaine, landing publiée, régie choisie ou absence de publicité assumée |
