// Variante de publication du JEU en un seul fichier HTML autonome (Jouable.app).
// Usage : node scripts/build-jouable.mjs [production|staging]
//
// Même code et même configuration que le build web classique (apps/game/vite.config.ts, garde de
// build, JCC_DEPLOY_BUILD=1 : configuration Supabase de .env.<mode> obligatoire), avec en plus :
// - les modules chargés à la demande (scène 3D, chargeur glTF) regroupés dans le script principal ;
// - le CSS et le JavaScript intégrés dans index.html ;
// - aucun dossier public copié (les en-têtes _headers ne s'appliquent pas sur Jouable).
// Résultat : apps/game/dist-jouable/index.html, et rien d'autre. Le build classique (apps/game/dist)
// n'est pas touché. Ce script ne publie RIEN.
import { execSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inlineBuild } from './single-file.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const game = join(root, 'apps/game');
const outDir = join(game, 'dist-jouable');

const mode = process.argv[2] ?? 'production';
if (!['production', 'staging'].includes(mode)) {
  console.error('Mode attendu : production ou staging');
  process.exit(1);
}

// Une ressource de apps/game/public (sons, images…) ne serait PAS dans le fichier : refuser plutôt
// que livrer un jeu incomplet. À ce jour, le dossier ne contient que _headers.
const publicFiles = existsSync(join(game, 'public')) ? listFiles(join(game, 'public')).filter((f) => f !== '_headers') : [];
if (publicFiles.length) {
  console.error(`✗ Ressources publiques non intégrables automatiquement : ${publicFiles.join(', ')}\n  Les intégrer au code (import) ou les héberger à distance avant le build Jouable.`);
  process.exit(1);
}

process.env.JCC_DEPLOY_BUILD = '1';
execSync('npm run typecheck -w apps/game', { cwd: root, stdio: 'inherit' });

const tmp = mkdtempSync(join(tmpdir(), 'jcc-jouable-'));
try {
  const { build } = await import('vite');
  await build({
    root: game,
    configFile: join(game, 'vite.config.ts'),
    mode,
    publicDir: false,
    logLevel: 'warn',
    build: {
      outDir: tmp,
      emptyOutDir: true,
      modulePreload: false,
      cssCodeSplit: false,
      assetsInlineLimit: Number.MAX_SAFE_INTEGER,
      chunkSizeWarningLimit: 4096,
      rolldownOptions: { output: { codeSplitting: false } },
    },
  });
  const html = inlineBuild(readFileSync(join(tmp, 'index.html'), 'utf8'), (p) => readFileSync(join(tmp, p.replace(/^\//, '')), 'utf8'), {
    meta: `jouable-${mode}`,
  });
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, 'index.html'), html);
} catch (e) {
  const message = e instanceof Error ? e.message : String(e);
  console.error(`\n✗ Build Jouable (${mode}) arrêté.\n${message}`);
  if (/obligatoires/.test(message)) {
    console.error(`\nRenseigner VITE_SUPABASE_URL et VITE_SUPABASE_PUBLISHABLE_KEY (clé publique uniquement) dans apps/game/.env.${mode}.`);
  }
  process.exitCode = 1;
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

if (!process.exitCode) execSync('node scripts/check-jouable.mjs', { cwd: root, stdio: 'inherit' });

function listFiles(dir, prefix = '') {
  return readdirSync(dir).flatMap((e) => {
    const p = join(dir, e);
    return statSync(p).isDirectory() ? listFiles(p, `${prefix}${e}/`) : [`${prefix}${e}`];
  });
}
