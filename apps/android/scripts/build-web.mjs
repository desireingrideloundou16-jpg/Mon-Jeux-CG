// Construit le jeu (apps/game) pour l'application Android et le copie dans apps/android/www.
// Usage : node scripts/build-web.mjs <staging|production>
//   staging    → apps/game/.env.staging    (préproduction : build Android de DÉVELOPPEMENT / test)
//   production → apps/game/.env.production (build Android de PRODUCTION)
// Même garde que le build web de déploiement (configuration complète, aucune clé secrète, jamais
// le backend local), puis copie avec `cap sync` (aucun téléchargement).
import { execSync } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../..');
const mode = process.argv[2];
if (!['staging', 'production'].includes(mode)) {
  console.error('Mode attendu : staging (développement / test) ou production');
  process.exit(1);
}
const www = resolve(here, '../www');
if (existsSync(www)) rmSync(www, { recursive: true, force: true });
const env = { ...process.env, JCC_DEPLOY_BUILD: '1' };
const run = (cmd, cwd = root) => execSync(cmd, { stdio: 'inherit', env, cwd });
run(`npm run build -w apps/game -- --mode ${mode} --outDir "${www}" --emptyOutDir`);
run('node scripts/check-secrets.mjs');
run('npx cap sync android', resolve(here, '..'));
