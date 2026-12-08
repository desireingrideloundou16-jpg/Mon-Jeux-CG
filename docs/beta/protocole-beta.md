# Bêta privée — stratégie et protocole de test

**Statut : préparée, NON lancée.** Aucun testeur n'a été invité. Aucun résultat de bêta n'existe. Aucun compte fictif ne doit être créé pour simuler une activité.

## 1. Conditions d'ouverture (toutes obligatoires)

La bêta ne s'ouvre que lorsque **chaque** condition est vraie et vérifiée par une personne :

| Condition | État au 08/12/2026 |
|---|---|
| Projet Supabase de préproduction créé, 30 migrations appliquées, compartiments médias privés vérifiés | Non (aucun projet distant) |
| Hébergement de préproduction du jeu, avec une adresse https | Non |
| E-mail d'inscription réellement reçu (SMTP configuré) | Non |
| Au moins **une destination réelle** publiée : 12 rubriques FR/EN, sources, coordonnées vérifiées par une personne | Non (Yaoundé en brouillon, coordonnées non vérifiées) |
| Au moins **5 questions humaines, bilingues, validées puis publiées** pour cette destination, avec explication et source vérifiées | Non (0 question validée ; 26 questions d'origine IA, non publiables) |
| Photos : droits vérifiés, ou aucune photo (le jeu fonctionne sans photo) | Aucune photo |
| Textes légaux (confidentialité, conditions) validés par un juriste, adresse de contact choisie | Non |
| Un premier super-administrateur réel et une équipe éditoriale (modérateurs) | Non |

Le contenu de démonstration (« DÉMO ») est refusé par la base hors du backend local : il ne peut pas servir à la bêta.

## 2. Cible : 100 à 200 testeurs

- **Répartition :** au moins 5 testeurs dans chacune des 10 régions, idéalement 10 à 20. Le jeu demande la « région représentée » au profil : la répartition se suit dans **Statistiques → Acquisition** (région déclarée).
- **Profils :** élèves et étudiants, actifs, enseignants, diaspora ; francophones et anglophones (Nord-Ouest et Sud-Ouest en particulier).
- **Appareils :** majorité de téléphones Android d'entrée et de milieu de gamme, avec des connexions 3G/4G instables ; quelques ordinateurs.
- **Recrutement :** par des relais de confiance (associations, établissements, communautés). Pas d'achat de testeurs. Chaque testeur reçoit l'adresse de préproduction et le lien du questionnaire.
- **Consentement :** le testeur accepte la politique de confidentialité validée et sait qu'il s'agit d'une version de test dont les données peuvent être effacées.

## 3. Déroulement (environ 3 semaines)

| Phase | Durée | Testeurs | Objectif |
|---|---|---|---|
| 0. Recette interne | 2–3 jours | équipe | Tous les parcours de la liste de contrôle (section 5) sur la préproduction |
| 1. Vague restreinte | 1 semaine | 20–30 | Inscription, première partie, bugs bloquants |
| 2. Vague élargie | 2 semaines | 100–200 | Modes de jeu, rétention, qualité des questions |
| 3. Synthèse | 2–3 jours | équipe | Décision : corriger, prolonger ou préparer le lancement |

Entre deux vagues : corriger les problèmes bloquants, puis redéployer en préproduction (avec autorisation).

## 4. Ce qui est mesuré, et où

| Objectif | Mesure automatique (back-office → Statistiques) | Mesure déclarative (questionnaire) |
|---|---|---|
| Facilité d'inscription | Comptes créés, comptes vérifiés, profils terminés | Q1–Q2 |
| Compréhension du jeu | — | Q3–Q4 |
| Réussite de la première partie | Taux de réussite de la première partie, abandons | Q5 |
| Fluidité | Erreurs affichées (codes), écran de sortie | Q6–Q7, appareil et réseau |
| Qualité des questions | Questions signalées | Q8–Q9 |
| Intérêt des destinations | Parties par destination | Q10 |
| Utilisation des modes | Répartition par mode | Q11 |
| Satisfaction générale | — | Q12 |
| Problèmes techniques | Erreurs affichées, plantages (`js_error`, `js_unhandled`) | Q13 |
| Envie de rejouer | Retour à J1 / J7, séries en cours | Q14–Q15 |

Les statistiques n'enregistrent ni texte libre, ni adresse IP, ni identifiant d'appareil. Ce qui n'est pas mesuré est affiché « non mesuré ».

## 5. Liste de contrôle de recette (phase 0)

- **Nouveau joueur :** arrivée → inscription → e-mail reçu → confirmation → connexion → profil (pseudonyme, région) → règles « Comment jouer » et « Premiers pas » → carte → première destination → partie de 5 questions → résultat et progression.
- **Joueur régulier :** reconnexion → reprise d'une partie en cours → vies → Quiz Coins → aide 50/50 et indice → achat d'une vie → missions → récompense quotidienne → classements.
- **Joueur compétitif :** duel (deux comptes réels de l'équipe) → défi du jour → quiz par catégorie → tournoi → classement régional et national → ligue.
- **Administration :** connexion → destinations → questions → validation éditoriale → médias (aperçu d'un brouillon, publication après vérification des droits) → compétitions → récompenses → statistiques → modération.
- **Réseau :** couper puis rétablir la connexion pendant une partie (bandeau, reprise sans double perte de vie).
- **Appareils :** au moins 3 téléphones Android réels (petit écran 360 × 640 compris), un ordinateur.

## 6. Gestion des retours

- **Bug bloquant** (inscription impossible, partie impossible, perte de progression) : correction avant la vague suivante.
- **Contenu** (question fausse, ambiguë, source) : signalement dans le jeu → file de modération → correction éditoriale. Jamais de correction directe en base.
- **Suggestion** : notée, arbitrée en phase 3.

## 7. Ce qu'il ne faut pas faire

- Annoncer la bêta comme lancée avant l'envoi réel des invitations.
- Créer des comptes fictifs ou des réponses inventées pour « remplir » les résultats.
- Publier des questions d'origine IA en contournant la validation humaine.
- Présenter les 173 destinations candidates comme jouables.
