// Contrôle du fichier autonome pour Jouable.app (apps/game/dist-jouable/index.html).
// Usage : node scripts/check-jouable.mjs   (lancé aussi à la fin de build-jouable.mjs)
// Vérifie : un seul fichier, aucune dépendance JS/CSS locale, aucun module chargé à la demande,
// aucun code du mode simulé ni du backend local, aucun code publicitaire, aucun secret, et la
// présence de l'adresse Supabase de l'environnement indiqué dans le fichier.
// N'affiche jamais une valeur de configuration.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEnv } from 'vite';
import { buildMode, singleFileProblems } from './single-file.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const game = join(root, 'apps/game');
const dir = join(game, 'dist-jouable');
const file = join(dir, 'index.html');

if (!existsSync(file)) {
  console.error('✗ apps/game/dist-jouable/index.html introuvable : lancer `npm run build:jouable` d’abord.');
  process.exit(1);
}
const html = readFileSync(file, 'utf8');
const mode = buildMode(html);
const problems = [];
if (!mode) problems.push('environnement de build absent du fichier (meta jcc-build)');
const env = mode ? loadEnv(mode, game, 'VITE_') : {};
problems.push(...singleFileProblems(html, { files: readdirSync(dir), supabaseUrl: env.VITE_SUPABASE_URL?.trim() ?? '' }));

if (problems.length) {
  console.error(`✗ Fichier Jouable : ${problems.length} problème(s)\n - ${problems.join('\n - ')}`);
  process.exit(1);
}
const size = statSync(file).size;
console.log(`✓ Fichier Jouable (${mode}) : apps/game/dist-jouable/index.html, ${(size / 1024).toFixed(0)} Ko (${(size / 1048576).toFixed(2)} Mo), 1 fichier, aucune dépendance locale, aucun secret.`);
