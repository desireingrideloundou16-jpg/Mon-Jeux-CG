// Vérifie qu'aucun code du MODE SIMULÉ ni la configuration du BACKEND LOCAL n'est livré dans les builds de production.
// Lancé automatiquement par `npm run build`. Échoue (code 1) si un marqueur est trouvé,
// par exemple après un build lancé par erreur avec NODE_ENV=development.
// Les marqueurs du jeu sont aussi utilisés par le contrôle du fichier autonome (scripts/single-file.mjs).
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Chaînes qui n'existent QUE dans les adaptateurs simulés ou le backend local.
const LOCAL = ['sb_publishable_local_dev_only', '127.0.0.1:54329', 'demo-locale-fictive', 'admin-demo@local.invalid', '@local.test'];
// Backend local (scripts/local-backend) : clé et adresse injectées par `vite --mode localdb`,
// données de démonstration (préfixes réservés). Jamais dans un build de production.
export const GAME_MARKERS = ['mock-player', 'Exemple du mode simul', ...LOCAL];
const MARKERS = {
  'apps/game/dist': GAME_MARKERS,
  // Landing : aucune connexion Supabase, aucun code du backend local.
  'apps/landing/dist': [...LOCAL, 'supabase'],
  'apps/admin/dist': ['mock-user', 'Exemple du mode simul', 'Question fictive du mode simul', 'Source fictive du mode simul', 'Destination fictive du mode simul', 'Localité fictive', ...LOCAL],
};

function main() {
  let failed = false;
  for (const [dir, markers] of Object.entries(MARKERS)) {
    if (!existsSync(dir)) {
      console.error(`✗ ${dir} introuvable : lancer le build d'abord.`);
      failed = true;
      continue;
    }
    const files = readdirSync(join(dir, 'assets')).filter((f) => f.endsWith('.js'));
    for (const file of files) {
      const content = readFileSync(join(dir, 'assets', file), 'utf8');
      for (const marker of markers) {
        if (content.includes(marker)) {
          console.error(`✗ Code du mode simulé (« ${marker} ») trouvé dans ${dir}/assets/${file}`);
          failed = true;
        }
      }
    }
  }
  if (failed) process.exit(1);
  console.log('✓ Aucun code du mode simulé dans les builds de production.');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
