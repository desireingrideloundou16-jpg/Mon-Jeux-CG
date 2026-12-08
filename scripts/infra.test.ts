import { describe, expect, it } from 'vitest';
import { exampleValueProblems, findSecrets } from './check-secrets.mjs';
import { buildProblems } from './vite-build-guard.mjs';

// Fausses valeurs assemblées à l'exécution (le fichier lui-même ne contient aucune clé).
const fake = (prefix: string, n = 32) => prefix + 'x'.repeat(n);
const jwt = (payload: object) =>
  ['eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9', Buffer.from(JSON.stringify(payload)).toString('base64url'), 'y'.repeat(43)].join('.');

describe('détection des secrets', () => {
  it('reconnaît les clés secrètes, jamais la clé publique', () => {
    expect(findSecrets(`KEY=${fake('sb_' + 'secret_')}`)).toEqual([{ line: 1, kind: 'clé secrète Supabase' }]);
    expect(findSecrets(`a\nb ${jwt({ role: 'service_role', iss: 'supabase' })}`)).toEqual([{ line: 2, kind: 'jeton JWT service_role' }]);
    expect(findSecrets(jwt({ role: 'anon', iss: 'supabase' }))).toEqual([]);
    expect(findSecrets(fake('GOCSPX-'))).toHaveLength(1);
    expect(findSecrets('-----BEGIN ' + 'PRIVATE KEY-----')).toHaveLength(1);
    expect(findSecrets("'sb_secret_abc' (exemple court de test)")).toEqual([]);
  });

  it('.env.example : seules des valeurs d’exemple sont acceptées', () => {
    expect(exampleValueProblems('VITE_SUPABASE_URL=https://votre-projet.supabase.co\nVITE_SUPABASE_PUBLISHABLE_KEY=cle-publique')).toEqual([]);
    expect(exampleValueProblems(`VITE_SUPABASE_PUBLISHABLE_KEY=${fake('sb_publishable_')}`)).toEqual([{ line: 1, name: 'VITE_SUPABASE_PUBLISHABLE_KEY' }]);
    expect(exampleValueProblems(`X=${jwt({ role: 'anon' })}`)).toHaveLength(1);
  });
});

describe('garde de build', () => {
  const ok = { VITE_SUPABASE_URL: 'https://projet.supabase.co', VITE_SUPABASE_PUBLISHABLE_KEY: 'cle-publique' };
  const run = (mode: string, env: Record<string, string>, requireBackend = false) => buildProblems({ mode, env, requireBackend, needsBackend: true });

  it('build de production correct accepté', () => expect(run('production', ok, true)).toEqual([]));
  it('mode localdb refusé', () => expect(run('localdb', ok)).toHaveLength(1));
  it('backend local refusé', () => expect(run('production', { ...ok, VITE_SUPABASE_URL: 'http://127.0.0.1:54329' })).toContainEqual(expect.stringContaining('backend local')));
  it('clé secrète refusée dans une variable publique', () => {
    expect(run('production', { ...ok, VITE_SUPABASE_PUBLISHABLE_KEY: fake('sb_' + 'secret_') })).toHaveLength(1);
    expect(run('production', { ...ok, VITE_SERVICE_ROLE_KEY: 'x' })).toHaveLength(1);
  });
  it('build de déploiement : configuration complète obligatoire', () => {
    expect(run('production', {}, true)).toHaveLength(1);
    expect(run('production', {}, false)).toEqual([]);
    expect(buildProblems({ mode: 'production', env: {}, requireBackend: true, needsBackend: false })).toEqual([]);
  });
});
