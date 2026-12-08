import type { MessageKey } from '../i18n';

/**
 * Erreur métier levée par les fonctions SQL (`raise exception 'pseudonym_taken'`, etc.)
 * ou par l'adaptateur simulé. Le code est traduit en message FR/EN par `errorMessageKey`.
 */
export class AccountError extends Error {
  constructor(readonly code: string) {
    super(code);
    this.name = 'AccountError';
  }
}

const KNOWN: Record<string, MessageKey> = {
  pseudonym_invalid: 'error.pseudonym_invalid',
  pseudonym_reserved: 'error.pseudonym_reserved',
  pseudonym_taken: 'error.pseudonym_taken',
  invalid_region: 'error.invalid_region',
  invalid_locale: 'error.invalid_locale',
  profile_already_exists: 'error.profile_already_exists',
  not_authenticated: 'error.not_authenticated',
  invalid_credentials: 'error.invalid_credentials',
  weak_password: 'error.weak_password',
  email_taken: 'error.email_taken',
  email_not_confirmed: 'error.email_not_confirmed',
  requires_supabase: 'error.requires_supabase',
  rate_limited: 'error.rate_limited',
  same_password: 'error.same_password',
  password_mismatch: 'error.password_mismatch',
  reset_link_invalid: 'error.reset_link_invalid',
  oauth_failed: 'error.oauth_failed',
};

/**
 * Retrouve un code connu dans un message d'erreur serveur.
 * Les messages bruts ne sont jamais affichés : ils peuvent être techniques ou en anglais seul.
 */
export function errorCode(error: unknown): string {
  if (error instanceof AccountError) return error.code;
  // Les erreurs PostgREST peuvent arriver comme objets simples { message, code } et non comme Error.
  const raw = (error as { message?: unknown } | null)?.message;
  const message = typeof raw === 'string' ? raw : String(error ?? '');
  for (const code of Object.keys(KNOWN)) if (message.includes(code)) return code;
  // Codes renvoyés par Supabase Auth (champ `code` de AuthApiError).
  const authCode = (error as { code?: unknown } | null)?.code;
  if (authCode === 'user_already_exists' || authCode === 'email_exists') return 'email_taken';
  if (authCode === 'weak_password') return 'weak_password';
  if (authCode === 'email_not_confirmed') return 'email_not_confirmed';
  if (authCode === 'invalid_credentials') return 'invalid_credentials';
  if (authCode === 'over_email_send_rate_limit' || authCode === 'over_request_rate_limit') return 'rate_limited';
  if (authCode === 'same_password') return 'same_password';
  if (authCode === 'otp_expired' || authCode === 'flow_state_expired' || authCode === 'flow_state_not_found') return 'reset_link_invalid';
  // Session absente ou expirée (ex. lien de réinitialisation ouvert trop tard).
  if (/jwt expired|invalid jwt|PGRST30[13]/i.test(message)) return 'not_authenticated';
  if (authCode === 'session_not_found' || (error as { name?: unknown } | null)?.name === 'AuthSessionMissingError') return 'not_authenticated';
  return 'unknown';
}

export function errorMessageKey(error: unknown): MessageKey {
  return KNOWN[errorCode(error)] ?? 'error.unknown';
}
