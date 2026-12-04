/**
 * Lecture de l'adresse de retour après un lien Supabase (e-mail de réinitialisation, etc.).
 * Flux « implicit » (valeur par défaut de supabase-js) : les paramètres sont dans le fragment
 * `#access_token=…&type=recovery`, ou `#error=…&error_code=otp_expired` si le lien est expiré.
 * On ne lit que le TYPE et le CODE D'ERREUR : les jetons sont traités par supabase-js lui-même.
 */
export interface AuthRedirect {
  /** Le joueur arrive d'un lien de réinitialisation du mot de passe. */
  recovery: boolean;
  /** Lien refusé par Supabase (expiré, déjà utilisé…), ramené à un code connu du jeu. */
  error: 'reset_link_invalid' | null;
}

export function parseAuthRedirect(hash: string, search = ''): AuthRedirect {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  const query = new URLSearchParams(search.replace(/^\?/, ''));
  const get = (k: string) => params.get(k) ?? query.get(k);
  const recovery = get('type') === 'recovery';
  const error = get('error') || get('error_code') ? 'reset_link_invalid' : null;
  return { recovery: recovery && !error, error };
}

/** Vrai si l'adresse contient encore des paramètres de retour à effacer de la barre d'adresse. */
export function hasAuthParams(hash: string, search = ''): boolean {
  return /(^|[#&?])(error|error_code|error_description|type)=/.test(`${hash}&${search}`);
}
