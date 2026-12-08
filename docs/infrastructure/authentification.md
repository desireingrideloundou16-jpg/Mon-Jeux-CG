# Authentification réelle : e-mail et Google

> Aucun identifiant n'est inventé ni stocké ici. Rien n'est configuré sur un projet distant
> sans l'accord du porteur du projet.

## E-mail et mot de passe (prêt dans le code)

| Étape | Code | Réglage du projet Supabase |
|---|---|---|
| Inscription | `signUp`, avec retour vers l'origine du jeu | Inscription e-mail activée |
| Confirmation de l'adresse | Le jeu attend la confirmation (`confirmation_required`) | **Confirm email activé**, `enable_confirmations = true` |
| Connexion / déconnexion | `signInWithPassword` / `signOut` | — |
| Mot de passe oublié | `resetPasswordForEmail`, retour à l'origine, écran dédié ; les autres appareils sont déconnectés après le changement | Modèle d'e-mail « Reset password » en français et en anglais *(à rédiger)* |
| Lien expiré ou déjà utilisé | Message clair et proposition d'un nouveau lien | `otp_expiry = 3600` |
| Session | Renouvellement automatique (supabase-js) ; session expirée traduite par « Ta session a expiré » et un bouton de reconnexion | `jwt_expiry = 3600`, rotation des jetons de renouvellement |
| Tentatives abusives | Messages « Trop de demandes » | Limites `[auth.rate_limit]`. **Activer aussi la protection CAPTCHA du tableau de bord** si des abus apparaissent (le fournisseur reste à choisir). |
| Mot de passe | 8 caractères minimum, côté écran et côté serveur | `minimum_password_length = 8` |

**E-mails de production :** le service d'envoi intégré de Supabase est limité. Il faut configurer un serveur SMTP réel **[AUTORISATION : choix du fournisseur]**.

## Google (prêt dans le code, non configuré)

Code :

- `signInWithGoogle()` redirige vers Google, puis revient à l'origine du jeu.
- La session persiste grâce à supabase-js.
- Après la première connexion, le joueur crée son profil (pseudonyme, région) par le même écran que pour l'e-mail, avec `create_my_profile`.
- **Annulation ou refus :** depuis cette étape, le jeu revient au formulaire de connexion avec le message « La connexion avec Google n'a pas abouti ». Avant, il ouvrait par erreur l'écran « mot de passe oublié ».
- **Compte existant avec la même adresse vérifiée :** Supabase associe automatiquement l'identité Google au compte existant. L'association manuelle (`enable_manual_linking`) reste désactivée.

### Configuration Google Cloud [AUTORISATION]

1. Dans Google Cloud Console, créer un projet ou en choisir un existant.
2. Écran de consentement OAuth :
   - type « Externe » ;
   - nom de l'application, adresse d'assistance et logo validés ;
   - domaines autorisés : le domaine du jeu ;
   - liens vers les pages de confidentialité et de conditions de la landing ;
   - portées `openid`, `email` et `profile` uniquement.
3. Identifiants :
   - créer un « ID client OAuth », de type « Application Web » ;
   - origines JavaScript autorisées : `https://jeu.<domaine>` ;
   - URI de redirection autorisé : `https://<référence-projet>.supabase.co/auth/v1/callback`. C'est l'adresse de Supabase, pas celle du jeu.
4. Publier l'écran de consentement, avec vérification Google si elle est demandée.

### Configuration Supabase [AUTORISATION]

1. Dans Authentication → Providers → Google, activer le fournisseur et coller l'ID client et le secret client. Ils sont saisis dans le tableau de bord uniquement, jamais dans un fichier versionné.
2. Dans Authentication → URL Configuration :
   - Site URL : l'adresse du jeu ;
   - Redirect URLs : les adresses du jeu et du back-office (préproduction et production).
3. Pour la pile locale (`supabase start`), renseigner `supabase/.env` à partir de `supabase/.env.example`, puis passer `[auth.external.google] enabled` à `true`.

### Recette à faire avec de vrais identifiants

- première connexion Google, puis création du profil ;
- reconnexion, puis retour direct au jeu ;
- annulation sur l'écran Google, avec le message attendu ;
- même adresse qu'un compte e-mail existant, avec association et sans doublon ;
- déconnexion ;
- session expirée.

**Tant que ces essais n'ont pas été faits avec des identifiants autorisés, l'intégration Google n'est PAS considérée comme testée.**
