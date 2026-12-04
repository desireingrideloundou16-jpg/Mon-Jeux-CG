// Vérifie qu'aucun code du MODE SIMULÉ n'est livré dans les builds de production.
// Lancé automatiquement par `npm run build`. Échoue (code 1) si un marqueur est trouvé,
// par exemple après un build lancé par erreur avec NODE_ENV=development.
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';

// Chaînes qui n'existent QUE dans les adaptateurs simulés.
const MARKERS = {
  'apps/game/dist': ['mock-avatar-1', 'mock-player', 'Exemple du mode simul', 'retireCharacter'],
  'apps/admin/dist': ['mock-user', 'Exemple du mode simul', 'MockCharacterCatalog', 'avatar.status_changed', 'Question fictive du mode simul', 'Source fictive du mode simul', 'Destination fictive du mode simul', 'Localité fictive'],
};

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
