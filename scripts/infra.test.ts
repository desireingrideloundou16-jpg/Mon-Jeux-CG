import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { exampleValueProblems, findSecrets } from './check-secrets.mjs';
import { buildProblems } from './vite-build-guard.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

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
  it('build de déploiement : préproduction et production indépendantes', () => {
    const p = (sharedEnv: Record<string, string>, otherEnv: Record<string, string>) =>
      buildProblems({ mode: 'production', env: ok, requireBackend: true, needsBackend: true, sharedEnv, otherEnv });
    expect(p({}, { VITE_SUPABASE_URL: 'https://preprod.supabase.co', VITE_SUPABASE_PUBLISHABLE_KEY: 'autre' })).toEqual([]);
    // Même projet ou même clé que la préproduction : refusé.
    expect(p({}, ok)).toHaveLength(2);
    // Configuration venue de .env / .env.local (commune à tous les modes) : refusée.
    expect(p({ VITE_SUPABASE_URL: ok.VITE_SUPABASE_URL }, {})).toContainEqual(expect.stringContaining('.env.production'));
    // Build local ordinaire : aucune de ces exigences.
    expect(buildProblems({ mode: 'production', env: ok, requireBackend: false, needsBackend: true, sharedEnv: ok, otherEnv: ok })).toEqual([]);
  });
});

describe('configuration Supabase (supabase/config.toml)', () => {
  const toml = readFileSync(join(root, 'supabase', 'config.toml'), 'utf8');
  it('aucune adresse locale dans les redirections (fichier poussable vers un vrai projet)', () => {
    expect(toml).not.toMatch(/https?:\/\/(localhost|127\.0\.0\.1)/);
  });
  it('identifiants Google lus dans l’environnement, jamais écrits dans le fichier', () => {
    expect(toml).toMatch(/client_id = "env\(/);
    expect(toml).toMatch(/secret = "env\(/);
  });
});
