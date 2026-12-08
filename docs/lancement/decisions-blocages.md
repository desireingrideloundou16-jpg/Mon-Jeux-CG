# Clôture des blocages de la bêta — document de décision (08/12/2026)

Ce document est un inventaire. Il ne modifie aucun code, aucune règle et aucune valeur. Les recommandations ci-dessous **ne sont pas des décisions** : chaque ligne attend votre validation. Supabase distant n'a pas été touché.

## 1. Les 18 paramètres de jeu à décider

**Sources des valeurs :**
- « Valeur actuelle » : la valeur posée par les migrations sur une base neuve, relevée le 08/12 sur les 28 migrations. C'est celle qu'aurait la préproduction.
- « Proposition locale » : la valeur de `scripts/local-backend/local-settings.json`, utilisée uniquement par le backend local.

**Codes de la colonne « Ma recommandation » :**
- **G** : garder la proposition ;
- **M** : la modifier ;
- **É** : décision éditoriale.

**Repères économiques (propositions locales) :**
- Prix : une vie coûte 100 Quiz Coins, une aide de 30 à 50.
- Gains d'un joueur actif : environ 100 à 150 Quiz Coins par jour (calendrier 10 à 50, défi du jour 20, mini-jeux jusqu'à 60, missions).
- Une vie achetée par jour reste donc accessible sans rendre les vies gratuites ; elles se régénèrent seules (3 au maximum, une toutes les 30 minutes).

| # | Paramètre (`app_settings`) | Valeur actuelle (base neuve) | Proposition locale | Incidence pour le joueur | Ma recommandation | Votre décision |
|---|---|---|---|---|---|---|
| 1 | `calendar_rules` | fuseau **null**, semaine du lundi | `Africa/Douala`, lundi | Fixe l'heure de remise à zéro des récompenses quotidiennes, des missions, du défi du jour et des semaines. Fuseau nul : récompenses quotidiennes et missions **désactivées**. | **G.** Le Cameroun est à UTC+1, sans heure d'été : minuit local pour tous les joueurs. **À décider en premier** : plusieurs autres règles en dépendent. | ☐ |
| 2 | `shop_rules` | vie, 50/50 et indice à **null** | vie 100, 50/50 50, indice 30 | Sans prix, la boutique ne vend rien : les Quiz Coins ne servent à rien. | **G** pour la bêta. Mesurer pendant la bêta le nombre de vies achetées par jour ; ajuster si plus de 30 % des actifs en achètent chaque jour. | ☐ |
| 3 | `quiz_reward_rules` | 0 XP, 0 Quiz Coins | 100 XP, 50 Quiz Coins à la première réussite d'une destination | Récompense principale de l'aventure, versée une fois par destination. | **G.** Plafond naturel : 170 destinations, soit 8 500 Quiz Coins au maximum sur toute la vie du joueur. | ☐ |
| 4 | `progression_rules` | seuils **[]** | 50 seuils de 0 à 38 960 XP, progressifs | Sans seuils, le joueur reste au niveau 1 ; les titres et les récompenses de niveau ne se déclenchent pas. | **G.** Niveau 2 dès la première destination (80 XP). Le niveau 50 demande plusieurs mois de jeu régulier. | ☐ |
| 5 | `daily_rules` (calendrier de 7 jours) | **[]** | 10, 15, 20 + **carte « DÉMO »**, 25, 30, 40, 50 + 1 indice | Principal motif de retour quotidien. | **M** : garder les montants et **retirer la carte de démonstration du jour 3**. Elle n'existe pas en production ; la remplacer par une vraie carte de collection ou par rien. | ☐ |
| 6 | `streak_rules` (paliers de série) | **[]** | 2 j : 20 ; 7 j : 50 + **badge DÉMO** ; 15 j : **trophée DÉMO** ; 30 j : 200 + aides + **badge DÉMO** | Récompense la régularité. | **M** : garder les montants ; **créer de vrais badges** dans le back-office et remplacer les trois références « DÉMO ». | ☐ |
| 7 | `daily_challenge_rules` | nombre de questions **null**, 0 XP, 0 Quiz Coins | 5 questions, 50 XP, 20 Quiz Coins | Nombre nul : défi du jour **fermé**. | **G.** Ne s'ouvre qu'avec au moins 5 questions **publiées** : dépend du contenu (section 3). | ☐ |
| 8 | `category_quiz_rules` | nombre et seuil **null** | 5 questions, seuil null | Nombre nul : quiz par catégorie **fermé**. Seuil nul : pas d'échec, seul le score compte (comme en local). | **G.** Une catégorie n'apparaît que si elle a assez de questions publiées. | ☐ |
| 9 | `duel_rules` | nombre, expiration et maximum d'invitations **null** ; 0 XP, 0 Quiz Coins | 5 questions, 48 h, 5 invitations en attente, victoire 50 XP et 20 Quiz Coins | Valeurs nulles : duels **fermés**. | **G.** 48 h laisse le temps à un joueur peu connecté ; 5 invitations limitent le harcèlement. | ☐ |
| 10 | `live_duel_rules` | invitation, compte à rebours et durée **null** ; bonus de rapidité 0 | 300 s, 10 s, 240 s, bonus de rapidité jusqu'à 50 % | Valeurs nulles : duel en direct **fermé**. | **M : abaisser le bonus de rapidité à 25 %.** Avec des réseaux 3G instables, un fort bonus favorise la qualité de connexion plus que la connaissance. Garder les durées. | ☐ |
| 11 | `minigame_rules` (6 mini-jeux) | nombre **null**, 0 XP, 0 Quiz Coins | 3 questions, 20 XP, 10 Quiz Coins, une fois par jour et par mini-jeu | Nombre nul : mini-jeux **fermés**. | **M** : 3 questions et 20 XP, mais **5 Quiz Coins**. Sinon, 6 mini-jeux rapportent 60 Quiz Coins par jour sans risque, plus que le défi du jour. Le mini-jeu photo reste fermé tant qu'il n'y a pas de photos. | ☐ |
| 12 | `level_rewards` | **[]** | tous les 5 niveaux : 50 × (niveau/5) Quiz Coins + 1 indice | Récompenses ponctuelles de progression. | **G.** | ☐ |
| 13 | `comeback_rules` | inactivité **null**, 0 XP, 0 Quiz Coins | après 3 jours : 30 XP, 50 Quiz Coins, 1 indice, à réclamer sous 7 jours | Nul : pas de récompense de retour. | **M : 7 jours d'inactivité au lieu de 3.** À 3 jours, un joueur du week-end est récompensé chaque semaine, ce qui concurrence le calendrier. | ☐ |
| 14 | `season_rules` | début **null**, 30 jours, seuils de ligue [], récompenses {}, Hall of Fame 3 | début le 01/12/2026, 30 jours, seuils 0 / 500 / 1 500 / 3 000 / 6 000 / 10 000, récompenses de 10 à 400 Quiz Coins | Sans début : pas de saison, ni ligue, ni Hall of Fame. | **M : fixer le début au premier lundi de la bêta, à 00:00 (Douala)**, pas à une date passée. Garder les seuils et les récompenses pour la première saison, à revoir ensuite. | ☐ |
| 15 | `league_rules` | points de maintien **[]** | 0 / 250 / 750 / 1 500 / 3 000 / 5 000 | Points à atteindre pour ne pas descendre de ligue. | **G**, à revoir à la fin de la saison 1 avec les données réelles. | ☐ |
| 16 | `regional_ranking_rules` | top et minimum de joueurs **null** | top 10, au moins 3 joueurs | Nul : classement régional **non affiché**. | **G.** Avec 5 à 20 testeurs par région, 3 joueurs suffisent. | ☐ |
| 17 | `honorary_title_rules` (7 titres) | seuils **null** | 50 bonnes réponses à 70 % ; « Légende » : 6 titres | Nul : aucun titre honorifique. | **G.** Sport, musique et cinéma n'ont aucune question : ces titres resteront inaccessibles tant qu'il n'y en aura pas. | ☐ |
| 18 | `content_targets` | 10 000 questions, 170 destinations ; répartitions **vides** | par catégorie (géographie 1 100 … cinéma 400) ; 700 par région + 3 000 nationales | Pilotage éditorial seulement, invisible pour le joueur. | **É.** Adopter comme cible de travail ; **ne bloque pas la bêta**. | ☐ |

**Hors de ces 18 paramètres :**
- **Publicité :** `ad_rules` et `ad_placements` restent désactivés volontairement, sans régie.
- **Déjà fixés :** `quiz_rules` (5 questions, seuil 4) et `lives_rules` (3 vies, une toutes les 30 min).
- **Saisie :** aucune interface ne modifie ces paramètres ; la page « Modes de jeu » du back-office est en lecture seule. Une fois vos décisions prises, je prépare un script SQL, relu par vous, à exécuter dans l'éditeur SQL de la préproduction **[AUTORISATION]**.

## 2. Une valeur provisoire locale peut-elle atteindre une vraie base ?

| Voie | Constat | Risque |
|---|---|---|
| Migrations et seed | Aucune valeur proposée dans les 28 migrations ni dans `supabase/seed/dev_seed.sql` (qui ne contient que des commentaires). Les migrations posent les valeurs « en attente ». | Aucun |
| Backend local | `bootstrap.mjs` applique `local-settings.json` seulement à une base **PGlite locale**, et seulement si la valeur est exactement la valeur « en attente » : il n'écrase jamais une valeur décidée. Aucun script du dépôt ne se connecte à une base distante. | Aucun |
| Clients (jeu, back-office) | `app_settings` est protégée par la RLS sans aucune politique d'écriture : aucun client ne peut la modifier. Les bundles ne contiennent que des noms de champs, jamais les valeurs proposées (vérifié dans `dist`). | Aucun |
| Contenu « DÉMO » | Refusé par la base hors du backend local (`demo_content_forbidden`). | Aucun |
| **Copie manuelle** de `local-settings.json` dans l'éditeur SQL | Possible. Elle importerait 4 références à des cartes et badges de démonstration, absents en production. | **À proscrire** : saisir seulement les valeurs validées dans la section 1. |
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
| 1 | La CLI Supabase n'est **pas** une dépendance du projet. | `supabase link`, `db push` et `config push` exigent de l'installer, donc un téléchargement soumis à votre accord. Alternative : appliquer les 28 fichiers dans l'ordre depuis l'éditeur SQL, puis régler Auth dans le tableau de bord. | Choisir l'une des deux voies |
| 2 | `supabase/.env.example` contenait des adresses `localhost`. | Risque d'envoyer `localhost` comme adresse du site (voir la section 2). | **Fait (08/12)** : valeurs vides, exemple en commentaire |
| 3 | `bootstrap_super_admin` exige un compte à l'**e-mail confirmé**. | Sans SMTP, il faut confirmer le premier compte à la main dans le tableau de bord (Authentication → Users). | **Fait (08/12)** : étape 4 de `mise-en-production.md` |
| 4 | Les 18 paramètres sont saisis par SQL, sans interface. | Étape absente du déroulé actuel. | **Fait (08/12)** : étape 4 bis de `mise-en-production.md` |
| 5 | Sauvegarde locale. | Ne jamais restaurer une sauvegarde du backend local dans un projet réel. | **Fait (08/12)** : `sauvegardes.md` |
| 6 | `db.major_version = 17` dans `config.toml`. | Le projet créé doit utiliser Postgres 17. | Vérifier à la création |
| 7 | Compartiments Storage. | Créés par les migrations si le schéma `storage` existe, ce qui est le cas sur Supabase. Jamais vérifié sur un vrai projet. | Contrôle après `db push` : 4 compartiments, `destinations`, `questions` et `collections` **privés**, 11 politiques |
| 8 | Envoi d'e-mails par défaut de Supabase. | Débit très limité, inadapté à 100 à 200 inscriptions. | SMTP à configurer avant d'inviter les testeurs |

**Déroulé minimal de la préproduction.** Chaque étape demande votre **[AUTORISATION]**.
1. Création du projet : choix de l'offre et de la région d'hébergement.
2. Application des 28 migrations, sans seed.
3. Contrôle des compartiments et des politiques Storage.
4. Configuration Auth : adresse du site et redirections de préproduction, confirmation e-mail, SMTP, Google (facultatif pour la bêta).
5. Inscription du premier administrateur, confirmation de son e-mail, puis `bootstrap_super_admin`.
6. Script des 18 paramètres validés.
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

1. Cocher ou modifier les **18 paramètres** (section 1), en commençant par le fuseau horaire.
2. ~~Accepter les 4 corrections de documentation de la section 4~~ : appliquées le 08/12.
3. Désigner l'**auteur** et le **modérateur** des 5 questions de Yaoundé.
4. Autoriser la **création du projet de préproduction**, après le choix de l'offre et la manière d'appliquer les migrations (CLI ou éditeur SQL).
