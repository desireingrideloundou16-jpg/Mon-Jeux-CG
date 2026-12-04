// La règle de choix du backend est commune au jeu et au back-office (packages/shared).
export { resolveBackendMode as resolveAuthMode, type EnvLike } from '@jcc/shared';

/** Lit le jeton d'invitation dans le fragment d'URL (#token=…), jamais envoyé au serveur web. */
export function parseInvitationToken(hash: string): string | null {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  const token = params.get('token');
  return token && /^[A-Za-z0-9_-]{32,128}$/.test(token) ? token : null;
}
