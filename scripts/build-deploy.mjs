// Build de DÉPLOIEMENT (préproduction ou production) : même build que `npm run build`, mais la
// garde exige une configuration Supabase complète (JCC_DEPLOY_BUILD=1).
// Usage : node scripts/build-deploy.mjs [production|staging]
// Les variables viennent de apps/<app>/.env.<mode> (jamais versionnés) ou de l'environnement
// de la plateforme d'hébergement. Ce script ne publie RIEN : il produit seulement les dossiers dist.
import { execSync } from 'node:child_process';

const mode = process.argv[2] ?? 'production';
if (!['production', 'staging'].includes(mode)) {
  console.error('Mode attendu : production ou staging');
  process.exit(1);
}
const env = { ...process.env, JCC_DEPLOY_BUILD: '1' };
const run = (cmd) => execSync(cmd, { stdio: 'inherit', env });
for (const app of ['apps/game', 'apps/admin', 'apps/landing']) run(`npm run build -w ${app} -- --mode ${mode}`);
run('node scripts/verify-prod-bundle.mjs');
run('node scripts/check-secrets.mjs');
