# Clôture des blocages de la bêta — document de décision (08/12/2026)

Inventaire des blocages de la bêta. **Mise à jour du 08/12/2026 :** les 18 paramètres de jeu sont **validés** (section 1), intégrés au backend local et préparés dans un script SQL relu et testé localement, **non exécuté**. Supabase distant n'a pas été touché.

## 1. Les 18 paramètres de jeu — décisions validées le 08/12/2026

Le porteur du projet a validé les 18 paramètres, avec les trois ajustements recommandés (bonus de rapidité 25 %, mini-jeux 5 Quiz Coins, retour après 7 jours) et le remplacement des références « DÉMO » par de vrais badges. Ces valeurs sont désormais la référence produit.

**Quatre états, à ne pas confondre :**

| État | Où | Pour les 18 paramètres |
|---|---|---|
| **Validé** | ce document | ✔ 18 / 18 (08/12/2026) |
| **Configuré localement** | `scripts/local-backend/local-settings.json`, backend local uniquement | ✔ 18 / 18 ; seule différence volontaire : `season_rules.start_at`, date de **test** locale (01/12/2026), pas la date validée |
| **Préparé dans le script SQL** | [`docs/infrastructure/parametres-preproduction.sql`](../infrastructure/parametres-preproduction.sql), testé sur des bases locales temporaires (`supabase/tests/parametres_preproduction.test.ts`, 17 tests) | ✔ 18 / 18 ; la date de début de saison est à saisir (le script refuse de s'exécuter sans elle, sauf mode « sans saison » explicite) |
| **Appliqué à une préproduction** | projet Supabase distant | ✘ **0 / 18** : aucun projet de préproduction n'existe ; aucun SQL distant n'a été exécuté |

**Badges réels (paramètre 6).** La migration `20261204002900_streak_badges.sql` ajoute au catalogue trois entrées **inactives**, visibles et modifiables dans le back-office (Contenus annexes → Badges). Elles n'ont pas d'image : la table n'en prévoit pas. Le script les active en même temps que `streak_rules`.

| Clé (stable) | Type | Rareté | Nom FR / EN | Critère d'obtention |
|---|---|---|---|---|
| `serie_7_jours` | badge | commun | Semaine assidue / Dedicated week | Réclamer la récompense quotidienne 7 jours de suite |
| `serie_15_jours` | trophée | rare | Trophée de la quinzaine / Fortnight trophy | 15 jours de suite |
| `serie_30_jours` | badge | rare | Fidèle du mois / Loyal for a month | 30 jours de suite |

Noms et raretés : proposition de rédaction, modifiable dans le back-office sans changer les clés.

**Colonne « Statut technique » :** L = configuré localement ; S = préparé dans le script ; P = appliqué en préproduction (✘ partout).

| # | Paramètre (`app_settings`) | Décision validée : valeur retenue | Fonctionnalité concernée | Statut technique | Dépendance éditoriale ou opérationnelle |
|---|---|---|---|---|---|
| 1 | `calendar_rules` | `Africa/Douala`, semaine du lundi : remise à zéro à minuit, heure du Cameroun (UTC+1, sans heure d'été) | Récompense quotidienne, missions, défi du jour, séries, semaines | L ✔ · S ✔ · P ✘ | Aucune |
| 2 | `shop_rules` | Vie 100 ; 50/50 50 ; indice 30 Quiz Coins. Rien d'autre en vente (le script refuse un objet hors catalogue). | Boutique | L ✔ · S ✔ · P ✘ | Mesurer les achats de vies pendant la bêta |
| 3 | `quiz_reward_rules` | 100 XP et 50 Quiz Coins, à la première réussite d'une destination (une seule fois) | Aventure | L ✔ · S ✔ · P ✘ | Destinations publiées |
| 4 | `progression_rules` | Les 50 seuils existants : 0, 80, 180 … 37 440, 38 960 XP (strictement croissants, sans doublon) | Niveaux, titres de niveau, récompenses de niveau | L ✔ · S ✔ · P ✘ | Aucune |
| 5 | `daily_rules` | 10, 15, 20, 25, 30, 40, 50 Quiz Coins + 1 indice le jour 7 ; cycle qui recommence au jour 1 (`after_last: restart`). **Carte « DÉMO » retirée**, non remplacée. | Calendrier quotidien | L ✔ · S ✔ · P ✘ | Aucune |
| 6 | `streak_rules` | 2 j : 20 ; 7 j : 50 + `serie_7_jours` ; 15 j : trophée `serie_15_jours` ; 30 j : 200 + 2 indices + 2 bonus 50/50 + `serie_30_jours` | Séries quotidiennes | L ✔ · S ✔ · P ✘ | Migration 0029 appliquée avant le script |
| 7 | `daily_challenge_rules` | 5 questions, 50 XP, 20 Quiz Coins | Défi du jour | L ✔ · S ✔ · P ✘ | **Fermé** tant qu'il n'y a pas 5 questions publiées |
| 8 | `category_quiz_rules` | 5 questions, aucun seuil éliminatoire | Quiz par catégorie | L ✔ · S ✔ · P ✘ | Une catégorie n'est jouable qu'avec 5 questions **publiées** (les brouillons ne comptent jamais) |
| 9 | `duel_rules` | 5 questions, expiration 48 h, 5 invitations en attente, victoire 50 XP et 20 Quiz Coins | Duels différés | L ✔ · S ✔ · P ✘ | Questions publiées |
| 10 | `live_duel_rules` | Invitation 300 s, compte à rebours 10 s, partie 240 s, **bonus de rapidité 25 %** (direct uniquement ; le quiz classique garde 0 dans `quiz_bonus_rules`) | Duels en direct | L ✔ · S ✔ · P ✘ | Test sur deux téléphones réels |
| 11 | `minigame_rules` | 6 mini-jeux (`mystery_map`, `who_am_i`, `chronology`, `flags_symbols`, `photo`, `true_false`) : 3 questions, 20 XP, **5 Quiz Coins**, une récompense par jour et par mini-jeu | Mini-jeux | L ✔ · S ✔ · P ✘ | Chaque mini-jeu reste fermé tant qu'il n'a pas 3 questions publiées de son type ; le mini-jeu photo exige 3 questions photo publiées (droits vérifiés) |
| 12 | `level_rewards` | Niveaux 5, 10 … 50 : 50 × (niveau / 5) Quiz Coins + 1 indice (niveau 50 : 500), versé une fois par niveau | Récompenses de niveau | L ✔ · S ✔ · P ✘ | Aucune |
| 13 | `comeback_rules` | Après **7 jours complets** d'absence (dates du serveur) : 30 XP, 50 Quiz Coins, 1 indice, à réclamer sous 7 jours, une fois par absence | Récompense de retour | L ✔ · S ✔ · P ✘ | Aucune |
| 14 | `season_rules` | 30 jours ; seuils 0 / 500 / 1 500 / 3 000 / 6 000 / 10 000 ; récompenses 10 / 25 / 50 / 100 + 1 indice / 200 + 1 indice + 1 50/50 / 400 + 2 indices + 2 50/50 ; Hall of Fame 3. **Début : premier lundi de la bêta à 00:00 (Douala).** | Saisons, ligues, Hall of Fame | L ✔ (date de test) · S ✔ (date à saisir) · P ✘ | **Date officielle de lancement de la bêta** |
| 15 | `league_rules` | Maintien : 0 / 250 / 750 / 1 500 / 3 000 / 5 000 | Relégation de fin de saison | L ✔ · S ✔ · P ✘ | À revoir après la saison 1 |
| 16 | `regional_ranking_rules` | Top 10, au moins 3 joueurs ; score = moyenne des N meilleurs (N ≤ 10) ; région sous le minimum non classée | Classement des régions | L ✔ · S ✔ · P ✘ | Nombre de testeurs par région |
| 17 | `honorary_title_rules` | 50 bonnes réponses et 70 % de réussite dans la catégorie ; « Légende du Cameroun » : 6 autres titres | Titres honorifiques | L ✔ · S ✔ · P ✘ | Questions de sport, musique et cinéma (aucune aujourd'hui) ; voir l'écart ci-dessous |
| 18 | `content_targets` | 10 000 questions distinctes, 170 destinations ; par catégorie (13 catégories, total 10 000) ; 700 par région (10 régions) + 3 000 nationales (`national`, total 10 000) | Tableau de suivi éditorial (back-office) | L ✔ · S ✔ · P ✘ | Pilotage seulement : ne bloque pas la bêta |

**Contrôles de cohérence effectués (08/12) :**
- **Saisons et ligues distinctes.** `season_rules.league_thresholds` sert à la **montée** (`_league_move` : promu si les points atteignent le seuil de la ligue suivante) et au calcul de la ligue ; `league_rules.maintenance_points` sert seulement au **maintien** (relégué sous le minimum de sa ligue). Aucune fonction ne lit l'une à la place de l'autre. Chaque point de maintien est inférieur au seuil d'accès de sa ligue (la moitié) : un joueur promu n'est pas relégable aussitôt. Aucune contradiction, aucun algorithme modifié.
- **Répartition par catégorie :** 1 100 × 3 + 900 × 2 + 800 + 700 × 3 + 600 × 2 + 400 × 2 = **10 000** ; les 13 clés sont exactement les 13 catégories principales du catalogue. **Régions :** 10 × 700 + 3 000 = **10 000** ; les 10 codes sont ceux du catalogue. La clé `national` (3 000) est ajoutée pour rendre ce total vérifiable ; le tableau de suivi ne l'affiche pas encore (il affiche le nombre de questions nationales, sans cible).
- **Les seuils de niveau** sont lus par le serveur : niveau 2 à 80 XP, niveau 49 à 38 959 XP, niveau 50 à 38 960 XP (vérifié par le script).

**Écart dans le catalogue des titres (7 ou 8) :** le catalogue contient **8 titres** : 6 titres de catégorie, « Légende du Cameroun » et « Champion de la Coupe du Cameroun ». `honorary_title_rules` n'en règle que **7** : le titre de la Coupe s'obtient en gagnant la Coupe, sans seuil. Les deux chiffres sont donc justes. Pour « Légende », le serveur compte tous les titres détenus **sauf** Légende elle-même : la Coupe compte, Légende n'est jamais comptée deux fois. Il faut donc 6 des 7 autres titres. Le critère est cohérent ; aucun titre n'a été ajouté, supprimé ou renommé. **Limite pour la bêta :** sport, musique et cinéma n'ont aucune question. Seuls 4 titres sont accessibles aujourd'hui (Histoire, Géographie, Culture, Coupe) : Légende restera inaccessible tant que ces catégories ne seront pas alimentées.

**Hors de ces 18 paramètres :**
- **Publicité :** `ad_rules` et `ad_placements` restent désactivés volontairement, sans régie.
- **Déjà fixés :** `quiz_rules` (5 questions, seuil 4) et `lives_rules` (3 vies, une toutes les 30 min).
- **Saisie :** aucune interface ne modifie ces paramètres ; la page « Modes de jeu » du back-office est en lecture seule. La préproduction se configure avec le script relu, exécuté dans l'éditeur SQL **[AUTORISATION]**.

## 2. Une valeur provisoire locale peut-elle atteindre une vraie base ?

| Voie | Constat | Risque |
|---|---|---|
| Migrations et seed | Aucune valeur de paramètre dans les 30 migrations ni dans `supabase/seed/dev_seed.sql` (qui ne contient que des commentaires). Les migrations posent les valeurs « en attente » ; la migration 0029 n'ajoute que trois badges **inactifs**. | Aucun |
| Backend local | `bootstrap.mjs` applique `local-settings.json` seulement à une base **PGlite locale**, et seulement si la valeur est exactement la valeur « en attente » : il n'écrase jamais une valeur décidée. Aucun script du dépôt ne se connecte à une base distante. | Aucun |
| Clients (jeu, back-office) | `app_settings` est protégée par la RLS sans aucune politique d'écriture : aucun client ne peut la modifier. Les bundles ne contiennent que des noms de champs, jamais les valeurs proposées (vérifié dans `dist`). | Aucun |
| Contenu « DÉMO » | Refusé par la base hors du backend local (`demo_content_forbidden`). | Aucun |
| **Copie manuelle** de `local-settings.json` dans l'éditeur SQL | Possible. Depuis le 08/12, le fichier ne cite plus de carte ni de badge « DÉMO », mais sa date de début de saison est une date de **test**. | **À proscrire** : utiliser seulement `docs/infrastructure/parametres-preproduction.sql`, qui refuse toute référence « DÉMO » et toute date passée. |
| **Restauration d'une sauvegarde locale** dans un vrai projet | Les outils ne visent que PGlite. Mais la restauration désactive les déclencheurs (`session_replication_role = replica`) : une sauvegarde locale transportée ailleurs apporterait les valeurs provisoires, les comptes de test et le contenu « DÉMO ». | **Interdit**, règle inscrite dans `sauvegardes.md` (08/12). |
| `supabase/.env.example` | Les adresses d'exemple valaient `http://localhost:…`. | **Corrigé (08/12)** : adresses vides, exemple https en commentaire. |

**Conclusion :** aucun import **automatique** n'est possible. Les deux erreurs **humaines** possibles (copie du fichier local, restauration d'une sauvegarde locale) sont désormais interdites par écrit dans les procédures, et le modèle de fichier est corrigé.

## 3. Rendre Yaoundé jouable

**État :**
- 12 rubriques FR/EN rédigées, en **brouillon** ;
- 34 sources liées ;
- coordonnées **non vérifiées** ;
- 5 questions d'origine IA, non publiables ;
- **0 photo** (8 candidates repérées sur Wikimedia Commons, non importées).

| # | Action | Qui | Fait quand |
|---|---|---|---|
| 1 | **Coordonnées.** Vérifier le point 3,86667 N / 11,51667 E (HDX, arrondi à la minute d'arc, précision de l'ordre du kilomètre). Il est situé à environ 0,6 km du centre OpenStreetMap de la Communauté urbaine, dans le contour du Mfoundi et de Yaoundé 1er. Accepter ce « point de ville » ou le déplacer, puis cocher « coordonnées vérifiées ». | Éditeur | Case cochée dans le back-office |
| 2 | **Rubriques sans source.** Les 12 rubriques sont remplies ; il faut retirer ou sourcer ces affirmations : population postérieure à 2015, normales climatiques de la station, décrets municipaux (1974, 1987, 1993, 2007), altitude du mont Fébé, langues parlées, noms anglais des arrondissements. Les dates discordantes (Monument de la Réunification, cathédrale, Musée national) ne sont pas utilisées : à laisser ainsi. | Éditeur et relecteur | Rubriques relues ; aucune affirmation sans source |
| 3 | **Étape du parcours.** Confirmer ou refuser la proposition « étape 1 du parcours principal ». | Porteur du projet | Champ renseigné |
| 4 | **Questions humaines.** Partir des 5 propositions IA : département ; arrondissements ; capitale en 1921 ; forêt ; Mvog-Betsi. Une personne les **vérifie et les réécrit**, puis les saisit comme **nouvelles questions d'origine humaine** dans le back-office, avec explication, fait et source précise, en FR et en EN. L'origine IA ne peut pas être changée : il faut créer de nouvelles questions. | Auteur (personne) | 5 questions humaines enregistrées |
| 5 | **Validation.** Pour chacune : passage en vérification, avis d'un modérateur, validation, publication. Le serveur exige textes, explication et fait bilingues, une seule bonne réponse, une source et une catégorie active. | Modérateur, puis administrateur | 5 questions publiées et rattachées à Yaoundé |
| 6 | **Photos (facultatif pour la bêta).** Choisir parmi les 8 candidates de préférence des sujets **naturels** (mont Fébé, végétation). Au Cameroun, la liberté de panorama ne couvrirait pas l'usage commercial des bâtiments et œuvres récentes : avis d'un juriste. Vérifier la licence ; renseigner crédit, licence, source et textes alternatifs FR/EN ; cocher « droits vérifiés » ; publier. Les adaptations de photos sous licence CC BY-SA doivent rester sous la même licence. | Éditeur, et juriste pour les bâtiments | Photo publiée, ou décision « sans photo » |
| 7 | **Publication.** Publier la destination (nom et résumé FR/EN, au moins une source, coordonnées vérifiées). | Administrateur | Statut « publiée » |
| 8 | **Contrôle.** Un compte joueur voit Yaoundé « jouable » et termine une partie de 5 questions. | Testeur | Partie réussie et échouée observées |

**Ordre conseillé :**
1. Saisir et valider les questions (actions 4 et 5), car c'est le plus long.
2. En parallèle, les coordonnées et les rubriques (actions 1 à 3).
3. Les photos ne bloquent pas : le jeu affiche un emplacement réservé explicite.

## 4. Procédure de création de la préproduction : vérification

Le déroulé de [mise-en-production.md](../infrastructure/mise-en-production.md) (section 5) est cohérent. Points à connaître ou à corriger **avant** de commencer :

| # | Constat | Conséquence | Correction proposée (avec votre accord) |
|---|---|---|---|
| 1 | La CLI Supabase n'est **pas** une dépendance du projet. | `supabase link`, `db push` et `config push` exigent de l'installer, donc un téléchargement soumis à votre accord. Alternative : appliquer les 30 fichiers dans l'ordre depuis l'éditeur SQL, puis régler Auth dans le tableau de bord. | Choisir l'une des deux voies |
| 2 | `supabase/.env.example` contenait des adresses `localhost`. | Risque d'envoyer `localhost` comme adresse du site (voir la section 2). | **Fait (08/12)** : valeurs vides, exemple en commentaire |
| 3 | `bootstrap_super_admin` exige un compte à l'**e-mail confirmé**. | Sans SMTP, il faut confirmer le premier compte à la main dans le tableau de bord (Authentication → Users). | **Fait (08/12)** : étape 4 de `mise-en-production.md` |
| 4 | Les 18 paramètres sont saisis par SQL, sans interface. | Étape absente du déroulé actuel. | **Fait (08/12)** : étape 4 bis de `mise-en-production.md` ; script `docs/infrastructure/parametres-preproduction.sql` préparé et testé localement |
| 5 | Sauvegarde locale. | Ne jamais restaurer une sauvegarde du backend local dans un projet réel. | **Fait (08/12)** : `sauvegardes.md` |
| 6 | `db.major_version = 17` dans `config.toml`. | Le projet créé doit utiliser Postgres 17. | Vérifier à la création |
| 7 | Compartiments Storage. | Créés par les migrations si le schéma `storage` existe, ce qui est le cas sur Supabase. Jamais vérifié sur un vrai projet. | Contrôle après `db push` : 4 compartiments, `destinations`, `questions` et `collections` **privés**, 11 politiques |
| 8 | Envoi d'e-mails par défaut de Supabase. | Débit très limité, inadapté à 100 à 200 inscriptions. | SMTP à configurer avant d'inviter les testeurs |

**Déroulé minimal de la préproduction.** Chaque étape demande votre **[AUTORISATION]**.
1. Création du projet : choix de l'offre et de la région d'hébergement.
2. Application des 30 migrations, sans seed.
3. Contrôle des compartiments et des politiques Storage.
4. Configuration Auth : adresse du site et redirections de préproduction, confirmation e-mail, SMTP, Google (facultatif pour la bêta).
5. Inscription du premier administrateur, confirmation de son e-mail, puis `bootstrap_super_admin`.
6. Script des 18 paramètres validés (`docs/infrastructure/parametres-preproduction.sql`), après saisie de la date de lancement de la bêta.
7. Contenu de Yaoundé (section 3).
8. `npm run build:staging`, avec `apps/*/.env.staging`.
9. Déploiement chez l'hébergeur, avec un accès restreint au back-office.
10. Tests manuels (section 5).

## 5. Tests manuels restant à faire

Tous en préproduction, sauf mention contraire. ☐ = à faire.

**Comptes et accès**
- ☐ Inscription avec une vraie adresse : e-mail reçu (et pas dans les indésirables), lien de confirmation, retour dans le jeu.
- ☐ Mot de passe oublié de bout en bout ; lien expiré, puis message clair.
- ☐ Google : connexion, annulation et refus (si les identifiants sont fournis).
- ☐ Session expirée, puis reconnexion et reprise de la partie.
- ☐ Back-office : invitation d'un modérateur, acceptation, et permissions limitées (un modérateur ne peut pas publier).

**Jeu à deux joueurs**
- ☐ Duel différé : A invite B, les deux jouent, résultat identique des deux côtés, récompense versée une seule fois.
- ☐ Duel en direct sur deux téléphones : invitation, compte à rebours, égalité puis question subsidiaire, abandon d'un joueur, perte de réseau d'un joueur.
- ☐ Invitation expirée au bout du délai ; maximum d'invitations en attente atteint.

**Compétition**
- ☐ Tournoi complet avec au moins 4 comptes réels de l'équipe : inscription, tours, élimination, vainqueur, récompenses, Hall of Fame.
- ☐ Défi du jour : deux joueurs, même jeu de questions, classement et départage ; passage de minuit (heure de Douala).
- ☐ Classements national et régional (3 joueurs au minimum dans une région) ; ligue à la fin de la saison (saison courte en préproduction).

**Photos et médias**
- ☐ Envoi d'une photo en brouillon : visible dans le back-office, **invisible** pour un joueur et pour une adresse copiée dans une fenêtre privée.
- ☐ Publication avec droits vérifiés : visible dans le jeu, sur la fiche et dans les photos mises en avant ; lien qui expire puis se renouvelle (partie de plus d'une heure).
- ☐ Une photo publiée ne peut être ni supprimée ni remplacée.
- ☐ Question photo et mini-jeu photo (si des photos existent).

**Android et réseau** (vrais appareils)
- ☐ Au moins 3 téléphones Android : un d'entrée de gamme (2 à 3 Go de mémoire) en 360 × 640, un de milieu de gamme, un récent. Chrome et le navigateur du fabricant.
- ☐ Temps du premier chargement en 3G ; décor 3D ou repli 2D ; fluidité de la carte ; son.
- ☐ Coupure réseau pendant une question, puis retour : aucune vie perdue deux fois, reprise.
- ☐ Rotation de l'écran, clavier virtuel sur l'inscription, application mise en arrière-plan puis reprise.
- ☐ Lecteur d'écran (TalkBack) sur l'accueil et le quiz.

**Économie et publicité**
- ☐ Achat d'une vie et d'aides avec les prix validés ; solde insuffisant, puis message clair.
- ☐ Récompense quotidienne sur deux jours de suite et après un jour manqué.
- ☐ Publicité : vérifier qu'elle reste « indisponible » partout (aucune régie).

**Exploitation**
- ☐ Sauvegarde, puis restauration d'essai dans un projet de test ; comparaison des comptages.
- ☐ En-têtes de sécurité chez l'hébergeur (CSP, HSTS) : aucune erreur dans la console.
- ☐ Statistiques du back-office alimentées par les vrais testeurs.

## 6. Ce que j'attends de vous, dans l'ordre

1. ~~Valider les **18 paramètres**~~ : validés le 08/12 ; script de préproduction prêt pour relecture.
2. Communiquer la **date officielle de lancement de la bêta** : elle fixe le début de la saison 1 (premier lundi, 00:00 Douala).
3. ~~Accepter les 4 corrections de documentation de la section 4~~ : appliquées le 08/12.
4. Désigner l'**auteur** et le **modérateur** des 5 questions de Yaoundé.
5. Autoriser la **création du projet de préproduction**, après le choix de l'offre et la manière d'appliquer les migrations (CLI ou éditeur SQL).
6. **Relire et approuver** `docs/infrastructure/parametres-preproduction.sql` avant son exécution en préproduction.
