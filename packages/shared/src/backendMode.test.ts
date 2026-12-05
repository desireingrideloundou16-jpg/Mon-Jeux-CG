import { describe, expect, it } from 'vitest';
import { isLocalBackendUrl, isLocalHostname, resolveBackendMode, validatePseudonym } from './index';

describe('resolveBackendMode : le mode simulé ne sort jamais de la machine locale', () => {
  it('autorise le mode simulé en développement sur localhost uniquement', () => {
    for (const h of ['localhost', '127.0.0.1', '[::1]', 'jeu.localhost']) {
      expect(resolveBackendMode({ DEV: true }, h).mode, h).toBe('mock');
    }
  });
  it('refuse le mode simulé sur un vrai domaine, même si DEV vaut true (build NODE_ENV=development)', () => {
    for (const h of ['app.jouable.app', 'example.com', '192.168.1.20', 'localhost.evil.example', '10.0.0.1']) {
      expect(resolveBackendMode({ DEV: true }, h).mode, h).toBe('misconfigured');
    }
  });
  it('refuse le mode simulé en production, même sur localhost', () => {
    expect(resolveBackendMode({ DEV: false }, 'localhost').mode).toBe('misconfigured');
  });
  it('une configuration Supabase partielle ne retombe jamais sur le mode simulé', () => {
    expect(resolveBackendMode({ DEV: true, VITE_SUPABASE_URL: 'https://x.supabase.co' }, 'localhost').mode).toBe('misconfigured');
    expect(resolveBackendMode({ DEV: true, VITE_SUPABASE_PUBLISHABLE_KEY: 'k' }, 'localhost').mode).toBe('misconfigured');
    expect(resolveBackendMode({ DEV: true, VITE_SUPABASE_URL: '  ', VITE_SUPABASE_PUBLISHABLE_KEY: 'k' }, 'localhost').mode).toBe('misconfigured');
  });
  it('backend local (http://localhost) : développement sur la machine locale uniquement, jamais en production', () => {
    const local = { VITE_SUPABASE_URL: 'http://127.0.0.1:54329', VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_local_dev_only' };
    expect(resolveBackendMode({ DEV: true, ...local }, 'localhost').mode).toBe('local');
    expect(resolveBackendMode({ DEV: true, ...local, VITE_SUPABASE_URL: 'http://localhost:54321' }, '127.0.0.1').mode).toBe('local');
    expect(resolveBackendMode({ DEV: false, ...local }, 'localhost')).toEqual({ mode: 'misconfigured', reason: 'Backend local refusé dans un build de production' });
    expect(resolveBackendMode({ DEV: true, ...local }, 'jeu.example.com').mode).toBe('misconfigured');
    expect(resolveBackendMode({ DEV: false, VITE_SUPABASE_URL: 'https://x.supabase.co', VITE_SUPABASE_PUBLISHABLE_KEY: 'k' }, 'jeu.example.com').mode).toBe('supabase');
    expect(isLocalBackendUrl('http://localhost.attacker.example')).toBe(false);
  });
  it('isLocalHostname ne se laisse pas tromper par un préfixe', () => {
    expect(isLocalHostname('localhost.attacker.example')).toBe(false);
    expect(isLocalHostname('LOCALHOST')).toBe(true);
  });
});

describe('validatePseudonym : alphabet latin seulement (aligné sur la base)', () => {
  it.each([
    ['аdmin', 'a cyrillique'],
    ['ｓｕｐｐｏｒｔ', 'pleine chasse'],
    ['١٢٣abc', 'chiffres arabes'],
    ['admińx', 'accent combinant'],
  ])('refuse %s (%s)', (value) => expect(validatePseudonym(value)).toBe('invalid_characters'));
  it.each(['Mbappé_237', 'Ɓɔŋgɛ_ɗə', 'Ngozi.K', 'Éloïse-237'])('accepte %s', (value) => expect(validatePseudonym(value)).toBeNull());
});
