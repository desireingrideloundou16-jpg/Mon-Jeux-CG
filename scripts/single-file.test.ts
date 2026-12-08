import { describe, expect, it } from 'vitest';
import { buildMode, inlineBuild, singleFileProblems } from './single-file.mjs';

const VITE_HTML = `<!doctype html>
<html lang="fr">
  <head>
    <title>Jeu</title>
    <script type="module" crossorigin src="/assets/index-abc.js"></script>
    <link rel="modulepreload" crossorigin href="/assets/three-def.js">
    <link rel="stylesheet" crossorigin href="/assets/style-123.css">
  </head>
  <body><div id="app"></div></body>
</html>`;

const FILES: Record<string, string> = {
  '/assets/index-abc.js': 'const s = "</script>"; const r = "$&$1"; console.log(s, r);',
  '/assets/style-123.css': 'body{color:red}',
};
const read = (p: string) => {
  if (!(p in FILES)) throw new Error(`absent : ${p}`);
  return FILES[p];
};
const SUPA = 'https://exemple-projet.supabase.co';

describe('inlineBuild', () => {
  const out = inlineBuild(VITE_HTML, read, { meta: 'jouable-staging' });

  it('intègre le script et la feuille de style, retire les préchargements', () => {
    expect(out).toContain('<script type="module">const s = "<\\/script>"');
    expect(out).toContain('<style>body{color:red}</style>');
    expect(out).not.toMatch(/src=|href=|modulepreload/);
  });

  it('conserve le code tel quel (aucun motif de remplacement interprété)', () => {
    expect(out).toContain('const r = "$&$1"');
  });

  it('indique la variante et l’environnement', () => {
    expect(buildMode(out)).toBe('staging');
  });

  it('refuse un script distant ou un code qui casserait l’intégration', () => {
    expect(() => inlineBuild('<script type="module" src="https://cdn.example/x.js"></script>', read)).toThrow(/distant/);
    expect(() => inlineBuild('<script type="module" src="/a.js"></script>', () => 'a<!--b')).toThrow(/<!--/);
  });
});

describe('singleFileProblems', () => {
  const ok = inlineBuild(VITE_HTML, read, { meta: 'jouable-production' }).replace('console.log', `fetch("${SUPA}");console.log`);

  it('accepte un fichier autonome complet', () => {
    expect(singleFileProblems(ok, { files: ['index.html'], supabaseUrl: SUPA })).toEqual([]);
  });

  it('signale toute dépendance locale restante', () => {
    expect(singleFileProblems(VITE_HTML).join('\n')).toMatch(/script externe : \/assets\/index-abc\.js/);
    expect(singleFileProblems(VITE_HTML).join('\n')).toMatch(/ressource liée : \/assets\/style-123\.css/);
    expect(singleFileProblems(ok.replace('console.log', 'import("./assets/scene.js");console.log'))).toContainEqual(expect.stringMatching(/à la demande/));
    expect(singleFileProblems(ok.replace('console.log', 'x="/assets/a.png";console.log'))).toContainEqual(expect.stringMatching(/\/assets\//));
  });

  it('exige un seul fichier', () => {
    expect(singleFileProblems(ok, { files: ['index.html', 'autre.js'] })).toContainEqual(expect.stringMatching(/un seul fichier/));
  });

  it('refuse le mode simulé, le backend local, la publicité et les secrets', () => {
    expect(singleFileProblems(ok.replace('console.log', '"http://127.0.0.1:54329";console.log'))).toContainEqual(expect.stringMatching(/backend local/));
    expect(singleFileProblems(ok.replace('console.log', '"mock-player";console.log'))).toContainEqual(expect.stringMatching(/mode simulé/));
    expect(singleFileProblems(ok.replace('</head>', '<script>adsbygoogle</script></head>'))).toContainEqual(expect.stringMatching(/publicitaire/));
    const secret = `sb_secret_${'a'.repeat(24)}`;
    expect(singleFileProblems(ok.replace('console.log', `"${secret}";console.log`))).toContainEqual(expect.stringMatching(/secret/));
  });

  it('exige l’adresse Supabase de l’environnement', () => {
    expect(singleFileProblems(ok, { supabaseUrl: '' })).toContainEqual(expect.stringMatching(/Supabase/));
    expect(singleFileProblems(ok, { supabaseUrl: 'https://autre.supabase.co' })).toContainEqual(expect.stringMatching(/Supabase/));
  });
});
