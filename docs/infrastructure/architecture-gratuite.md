# Architecture à 0 FCFA par mois pour la bêta

> Décision du porteur du projet : budget d'infrastructure de la bêta = **0 FCFA par mois**, sans
> abonnement, sans essai exigeant une carte bancaire. Offres vérifiées le **08/12/2026** sur les pages
> officielles (liens en fin de document) ; elles peuvent changer : les revérifier à l'inscription.
> Rien n'a été créé ni payé. Complète [preproduction-supabase.md](preproduction-supabase.md).

## 1. Schéma

| Rôle | Solution gratuite | Adresse |
|---|---|---|
| Jeu | **Jouable** (fichier HTML autonome, `npm run build:jouable:staging`) | `https://<nom>.jouable.app` |
| Backend, base, Auth, Storage | **Supabase Free** (un projet de préproduction) | `https://<ref>.supabase.co` |
| E-mails d'authentification | **Brevo Free** en SMTP (secours : Gmail SMTP) | — |
| Landing | **Cloudflare Pages Free** (`apps/landing/dist`, `_headers` appliqué) | `https://<projet>.pages.dev` |
| Back-office | Option A : **local** sur le poste de l'administrateur · Option B : Cloudflare Pages Free | A : `http://localhost:<port>` · B : `https://<projet>.pages.dev` |
| Connexion Google (facultative) | Google Cloud, client OAuth (gratuit) | — |
| Maintien en activité (facultatif) | GitHub Actions (dépôt public) : `.github/workflows/supabase-keepalive.yml` | — |

Aucun nom de domaine : un domaine coûte de l'argent (environ 10 $/an), donc hors budget.

## 2. Ce qui n'est PAS gratuit ou pas couvert — à décider

| Point | Constat | Options |
|---|---|---|
| **Jouable** | **5 $ une seule fois** (Mobile Money), pas d'offre gratuite affichée. Respecte « 0 FCFA par mois » mais c'est un paiement. | Accepter ce paiement unique **ou** autoriser l'hébergement du même jeu sur Cloudflare Pages Free (build web classique, déjà compatible). Je ne remplace pas Jouable sans votre accord. |
| **Restriction d'accès au back-office** | Cloudflare Access (Zero Trust Free) **exige une carte bancaire** à l'inscription. Netlify : protection par mot de passe payante. La documentation demandait un contrôle d'accès en plus des droits de la base. | **A** (recommandé) : back-office lancé en local par l'administrateur, jamais publié. **B** : publié sur Pages sans barrière ; la sécurité repose alors uniquement sur l'authentification et les rôles vérifiés par la base (déjà le cas pour chaque requête), plus `noindex`. |
| **Sauvegardes automatiques** | Non incluses dans Supabase Free (ni quotidiennes, ni PITR). | Export manuel hebdomadaire et avant chaque opération (section 6). |
| **Délivrabilité des e-mails** | Sans domaine, l'expéditeur ne peut pas être authentifié (DKIM/DMARC). Brevo remplace une adresse Gmail par `@brevosend.com` (solution temporaire de Brevo). | Prévenir les testeurs de vérifier les indésirables ; compte Brevo à faire approuver avant envoi. |
| **Google Play** (hors périmètre de cette étape) | Compte développeur Google Play payant (paiement unique). | À traiter à l'étape Android. |

## 3. Limites gratuites et effet sur nos fonctionnalités

| Service | Limite (offre gratuite) | Notre usage bêta (100 à 200 testeurs) | Risque |
|---|---|---|---|
| Supabase — utilisateurs | 50 000 MAU | ≤ 200 | Nul |
| Supabase — requêtes API | Illimitées | Quiz, duels, classements par requêtes HTTPS | Nul |
| Supabase — base | 500 Mo | Backend local : 75 tables, ~1 500 lignes ; objectif 10 000 questions ≈ quelques dizaines de Mo | Faible |
| Supabase — fichiers | 1 Go | Photos des destinations et collections | **Moyen** : compresser (≈ 200 à 300 Ko par photo ⇒ ~3 000 photos) |
| Supabase — sortie réseau | 5 Go + 5 Go en cache / mois | Le jeu lui-même est servi par Jouable (0). Restent les réponses JSON et les photos (liens signés). Duels en direct : 4 requêtes toutes les 2 s, **seulement** pendant une invitation ou un duel en direct en cours (au plus 300 s d'attente + 240 s de partie) | **Moyen** : photos et duels en direct. Suivre « Usage » chaque semaine ; seuil d'alerte 3,5 Go |
| Supabase — temps réel | 200 connexions, 2 M messages | **Non utilisé** (duels par requêtes) | Nul |
| Supabase — fonctions Edge | 500 000 appels | Publicité (désactivée) | Nul |
| Supabase — pause | Projet mis en pause après **1 semaine** d'inactivité ; 2 projets actifs | Bêta active ; pause possible entre deux phases | **Moyen** : réactivation manuelle gratuite, ou tâche de maintien (section 5) |
| Supabase — journaux | 1 jour | Diagnostic | Faible : consulter le jour même ; statistiques du back-office |
| Supabase — e-mails sans SMTP | **Uniquement aux membres de l'équipe**, 2 / heure | Inscriptions et mots de passe oubliés | **Bloquant sans SMTP** → Brevo |
| Brevo Free | 300 e-mails / jour, sans carte, compte approuvé avant envoi | 1 e-mail par inscription + réinitialisations | Faible (au-delà : envois du lendemain) |
| Gmail SMTP (secours) | ~100 messages / jour (chiffre communautaire, non publié par Google) | Secours seulement | Moyen |
| Cloudflare Pages Free | 500 builds / mois, 20 000 fichiers, 25 Mo par fichier | Landing (5 pages), back-office (option B) | Nul |
| Jouable | Mises à jour illimitées ; taille maximale non publiée (confirmée possible par le support) | Fichier de 1,19 Mo | Faible |

Aucune fonctionnalité de la V1.0 n'est retirée ni dégradée. Les deux points qui peuvent bloquer sont
les **e-mails** (résolu par le SMTP gratuit) et un **dépassement de sortie réseau** (surveillance).

## 4. E-mails : Brevo en SMTP

1. Créer un compte Brevo gratuit (sans carte) avec une adresse dédiée au jeu ; attendre l'approbation
   d'envoi.
2. Brevo → Settings → SMTP & API : noter le **Login** SMTP et créer une **clé SMTP** (affichée une fois).
3. Supabase → Authentication → Emails → SMTP Settings :
   hôte `smtp-relay.brevo.com`, port `587`, utilisateur = Login Brevo, mot de passe = clé SMTP,
   expéditeur = adresse dédiée, nom = nom du jeu (provisoire).
4. Supabase → Authentication → Rate Limits : e-mails envoyés **30 par heure** (au lieu de 2).
5. Envoyer un e-mail d'inscription et un de réinitialisation à deux adresses de test (dont une hors
   Gmail) ; vérifier la réception et les indésirables.

Secours Gmail : compte dédié, validation en deux étapes, « mot de passe d'application » ;
hôte `smtp.gmail.com`, port 587.

La clé SMTP est un **secret** : saisie dans le tableau de bord uniquement (ou `supabase/.env` local,
jamais versionné). Pour la CLI : section `[auth.email.smtp]` de `supabase/config.toml` (désactivée par
défaut) et variables `SUPABASE_AUTH_SMTP_*` de `supabase/.env.example`.

## 5. Maintien en activité (facultatif)

`.github/workflows/supabase-keepalive.yml` appelle `quiz_rules` (lecture publique) tous les 3 jours.
Inactif tant que les secrets GitHub `SUPABASE_PREPROD_URL` et `SUPABASE_PREPROD_PUBLISHABLE_KEY` ne
sont pas créés ; refuse une clé secrète. Limites : GitHub désactive les tâches planifiées d'un dépôt
sans activité depuis 60 jours ; le critère exact d'inactivité de Supabase n'est pas publié (à
vérifier). Sans cette tâche : réactiver le projet depuis le tableau de bord (gratuit).

## 6. Sauvegarde sans offre payante

- Chaque semaine et avant toute opération (paramètres, migrations, import de contenu) : export
  `pg_dump` (outils PostgreSQL, gratuits, à installer avec accord) avec la chaîne de connexion saisie
  par le porteur du projet ; fichier conservé **hors du dépôt** (données personnelles).
- Médias : copie des compartiments depuis le tableau de bord (Storage) ou l'API.
- Restauration d'essai dans le **second projet gratuit** autorisé, puis contrôle
  `verification-preproduction.sql` et comparaison des comptages ([sauvegardes.md](sauvegardes.md)).
- Ne jamais placer une sauvegarde dans GitHub (dépôt public, artefacts publics).

## 7. Back-office

- **Option A (recommandée)** : sur le poste de l'administrateur, avec `apps/admin/.env.staging`
  rempli : `npm run build -w apps/admin -- --mode staging`, puis
  `npm run preview -w apps/admin -- --port 5176 --strictPort`. Ajouter
  `http://localhost:5176` aux Redirect URLs du projet de **préproduction** uniquement (liens
  d'invitation des modérateurs). Chaque modérateur doit faire de même : prévoir l'aide nécessaire.
- **Option B** : `npm run build:staging`, puis publication de `apps/admin/dist` sur Cloudflare Pages ;
  ajouter l'adresse `pages.dev` aux Redirect URLs.

## 8. Landing

`npm run build:staging` (ou `build:deploy`), puis `apps/landing/dist` sur Cloudflare Pages Free.
`VITE_GAME_URL` = adresse Jouable ; `VITE_SITE_URL` = adresse `pages.dev` (active l'indexation).

## 9. Sources (consultées le 08/12/2026)

- Supabase, offres : https://supabase.com/pricing
- Supabase, SMTP personnalisé : https://supabase.com/docs/guides/auth/auth-smtp
- Brevo, offres : https://www.brevo.com/pricing/ ; SMTP : https://developers.brevo.com/docs/smtp-integration ;
  expéditeur sur domaine gratuit : https://help.brevo.com/hc/en-us/articles/17286219877778
- Cloudflare Pages, limites : https://developers.cloudflare.com/pages/platform/limits/
- Cloudflare Zero Trust, inscription (carte requise) : https://dash.cloudflare.com/sign-up/zero-trust
- Gmail, limites d'envoi : https://support.google.com/mail/answer/22839
- Jouable : https://app.jouable.app/
