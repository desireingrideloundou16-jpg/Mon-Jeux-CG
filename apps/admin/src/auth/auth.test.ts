import { describe, expect, it } from 'vitest';
import { parseInvitationToken, resolveAuthMode } from './config';
import { routeAccess } from './guard';

describe('resolveAuthMode', () => {
  const url = 'https://abcd.supabase.co';
  it('utilise Supabase quand il est configuré', () => {
    expect(resolveAuthMode({ DEV: false, VITE_SUPABASE_URL: url, VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_x' }, 'localhost')).toEqual({ mode: 'supabase' });
  });
  it('autorise le mode simulé uniquement en développement', () => {
    expect(resolveAuthMode({ DEV: true }, 'localhost')).toEqual({ mode: 'mock' });
    expect(resolveAuthMode({ DEV: false }, 'localhost').mode).toBe('misconfigured');
  });
  it('refuse une configuration incomplète, même en développement', () => {
    expect(resolveAuthMode({ DEV: true, VITE_SUPABASE_URL: url }, 'localhost').mode).toBe('misconfigured');
  });
  it('refuse une clé secrète dans le client', () => {
    expect(resolveAuthMode({ DEV: true, VITE_SUPABASE_URL: url, VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_secret_abc' }, 'localhost').mode).toBe('misconfigured');
    expect(resolveAuthMode({ DEV: true, VITE_SUPABASE_URL: url, VITE_SUPABASE_PUBLISHABLE_KEY: 'xx-service_role-xx' }, 'localhost').mode).toBe('misconfigured');
  });
  it('refuse une URL non HTTPS hors localhost', () => {
    expect(resolveAuthMode({ DEV: true, VITE_SUPABASE_URL: 'http://evil.example', VITE_SUPABASE_PUBLISHABLE_KEY: 'k' }, 'localhost').mode).toBe('misconfigured');
    expect(resolveAuthMode({ DEV: true, VITE_SUPABASE_URL: 'http://127.0.0.1:54321', VITE_SUPABASE_PUBLISHABLE_KEY: 'k' }, 'localhost').mode).toBe('supabase');
  });
});

describe('parseInvitationToken', () => {
  const token = 'a'.repeat(64);
  it('lit le jeton du fragment', () => expect(parseInvitationToken(`#token=${token}`)).toBe(token));
  it('rejette un jeton absent ou malformé', () => {
    expect(parseInvitationToken('')).toBeNull();
    expect(parseInvitationToken('#token=court')).toBeNull();
    expect(parseInvitationToken(`#token=${'a'.repeat(40)}<script>`)).toBeNull();
  });
});

describe('routeAccess', () => {
  const s = (role: 'moderator' | 'admin' | 'super_admin' | null) => ({ userId: 'u', email: 'e@x', role });
  it('renvoie vers la connexion sans session', () => expect(routeAccess(null, 'moderator')).toBe('login'));
  it('bloque un compte non membre', () => expect(routeAccess(s(null), 'moderator')).toBe('forbidden'));
  it('bloque un modérateur sur une page admin', () => expect(routeAccess(s('moderator'), 'admin')).toBe('forbidden'));
  it('autorise le super admin partout', () => expect(routeAccess(s('super_admin'), 'super_admin')).toBe('allowed'));
});
