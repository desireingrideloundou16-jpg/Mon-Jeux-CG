# Décision technique — Réinitialisation du mot de passe (joueurs)

- **Date :** 4 décembre 2026
- **Statut :** implémentée dans `apps/game`, vérifiée en mode simulé et par tests ; **non testée sur un vrai projet Supabase**
- **Référence :** cahier des charges §17.3 et §19.3 ; feuille de route, phase 2 (bloc S3)

## Parcours

1. Écran de connexion → « Mot de passe oublié ? ». L'adresse déjà saisie est conservée, et le mot de passe est effacé de la mémoire.
2. Le joueur saisit son adresse. Le jeu appelle `supabase.auth.resetPasswordForEmail(adresse, { redirectTo: location.origin })`.
3. Le jeu affiche un message **neutre**, quelle que soit l'adresse : « Si un compte existe pour …, un e-mail … vient d'être envoyé ».
4. Le joueur ouvre le lien. Supabase le renvoie sur le jeu avec `#…type=recovery` et ouvre une session de réinitialisation.
5. Le jeu affiche l'écran « Choisis un nouveau mot de passe », avec saisie et confirmation. Cet écran passe avant tout le reste, y compris la création de profil.
6. `updateUser({ password })` enregistre le nouveau mot de passe, puis `signOut({ scope: 'others' })` déconnecte les autres appareils.
7. Le parcours continue normalement : accueil, ou création du profil s'il n'existe pas encore.

## Décisions prises (et pourquoi)

| # | Décision | Raison |
|---|---|---|
| P1 | Message de confirmation identique que le compte existe ou non | Ne pas permettre de découvrir quels e-mails ont un compte. Supabase répond aussi de façon identique. |
| P2 | Délai de 60 s entre deux demandes depuis l'écran, et erreurs `over_email_send_rate_limit` / `over_request_rate_limit` traduites en « Trop de demandes » | Limiter les envois répétés. La vraie limite est côté serveur (Supabase) ; le délai côté client sert seulement au confort. |
| P3 | Minimum de 8 caractères et confirmation obligatoire | Même règle qu'à l'inscription. Supabase applique sa propre politique en plus (`weak_password`). |
| P4 | Déconnexion des autres sessions après le changement | Si le compte avait été compromis, l'intrus perd l'accès. Si cette étape échoue, le changement de mot de passe reste valable et le joueur n'est pas bloqué. |
| P5 | Lien expiré ou déjà utilisé (`#error=…&error_code=otp_expired`) : l'écran « Mot de passe oublié » s'ouvre avec un message clair, et l'erreur est retirée de la barre d'adresse | Le joueur peut redemander un lien tout de suite. |
| P6 | Session expirée pendant la saisie : message « Ce lien n'est plus valable », saisie conservée | Aucune perte de saisie (exigence de la revue du 4/12). |
| P7 | « Annuler » ferme la session de réinitialisation (déconnexion) | Une session ouverte par un lien e-mail ne doit pas rester active si le joueur abandonne. |
| P8 | Les mots de passe restent en mémoire uniquement, jamais dans le HTML ni dans un stockage du navigateur, et sont effacés après la réussite | Même règle que l'écran de connexion. |
| P9 | Flux Supabase « implicit » (valeur par défaut) conservé, et non PKCE | Avec PKCE, le lien ne fonctionne que dans le navigateur qui a fait la demande. Or les joueurs ouvrent souvent l'e-mail dans une autre application (navigateur intégré de Gmail…). À réévaluer avec l'équipe sécurité avant la production. |
| P10 | Mode simulé : bouton « Simuler l'ouverture du lien reçu », affiché seulement en mode simulé | Permet de vérifier l'écran sans projet Supabase. Le code simulé reste absent des builds de production (vérifié). |

## Limites et éléments à configurer sur Supabase (avec accord)

- **URL de redirection autorisée :** dans Authentication → URL Configuration, ajouter l'adresse du jeu (développement, puis production). Sinon, Supabase renvoie vers la Site URL par défaut.
- **Envoi d'e-mails :** le service intégré de Supabase est très limité en débit. Pour la production, configurer un SMTP (fournisseur à choisir) et traduire le modèle d'e-mail « Reset password » en français et en anglais.
- **Compte créé uniquement avec Google :** la réinitialisation lui ajoute un mot de passe. C'est le comportement standard de Supabase ; à revoir avec la liaison des méthodes de connexion (bloc suivant).
- **Joueur qui ferme l'onglet avant de choisir son mot de passe :** au retour, la session est traitée comme une connexion normale, comme le fait Supabase par défaut.
- **Back-office :** pas encore d'écran « mot de passe oublié » pour les administrateurs. À faire avec la sécurisation de leur connexion (2FA prévue).
