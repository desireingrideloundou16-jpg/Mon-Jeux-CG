/**
 * Lecture de l'adresse de retour après un lien Supabase (e-mail de réinitialisation, etc.).
 * Flux « implicit » (valeur par défaut de supabase-js) : les paramètres sont dans le fragment
 * `#access_token=…&type=recovery`, ou `#error=…&error_code=otp_expired` si le lien est expiré.
 * On ne lit que le TYPE et le CODE D'ERREUR : les jetons sont traités par supabase-js lui-même.
 */
export interface AuthRedirect {
  /** Le joueur arrive d'un lien de réinitialisation du mot de passe. */
  recovery: boolean;
  /**
   * Retour en erreur, ramené à un code connu du jeu :
   * - reset_link_invalid : lien reçu par e-mail expiré ou déjà utilisé ;
   * - oauth_failed : connexion Google annulée par le joueur, refusée ou en échec.
   */
  error: 'reset_link_invalid' | 'oauth_failed' | null;
}

export function parseAuthRedirect(hash: string, search = ''): AuthRedirect {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  const query = new URLSearchParams(search.replace(/^\?/, ''));
  const get = (k: string) => params.get(k) ?? query.get(k);
  const recovery = get('type') === 'recovery';
  const code = get('error_code');
  // Liens e-mail (confirmation, réinitialisation) : codes de jeton ou type de lien connus.
  const emailLink = /^(otp_expired|flow_state_expired|flow_state_not_found)$/.test(code ?? '') || /^(recovery|signup|magiclink|email_change|invite)$/.test(get('type') ?? '');
  const error = get('error') || code ? (emailLink ? 'reset_link_invalid' : 'oauth_failed') : null;
  return { recovery: recovery && !error, error };
}

/** Vrai si l'adresse contient encore des paramètres de retour à effacer de la barre d'adresse. */
export function hasAuthParams(hash: string, search = ''): boolean {
  return /(^|[#&?])(error|error_code|error_description|type)=/.test(`${hash}&${search}`);
}
