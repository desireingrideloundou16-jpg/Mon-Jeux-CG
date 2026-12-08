// Sauvegarde du BACKEND LOCAL puis restauration d'essai automatique.
//   npm run local:backup         (arrêter d'abord le backend local : base sur disque à accès unique)
// 1. lit .localdb (données public + auth) et écrit .localdb-backups/<horodatage>.json (non versionné) ;
// 2. reconstruit une base NEUVE en mémoire avec les migrations du dépôt ;
// 3. y restaure la sauvegarde et vérifie empreintes et intégrité.
// La sauvegarde n'est déclarée fiable que si l'étape 3 réussit. Rien n'est supprimé.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { exportData, importData, verifyRestore } from './logical-backup.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const dataDir = join(root, '.localdb', 'pgdata');
if (!existsSync(dataDir)) {
  console.error('✗ Aucune base locale (.localdb) : rien à sauvegarder.');
  process.exit(1);
}
const migrationsDir = join(root, 'supabase', 'migrations');
const migrations = readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort();

const source = await PGlite.create(dataDir);
const applied = (await source.query('select name from devlocal.migrations order by name')).rows.map((r) => r.name);
if (applied.join() !== migrations.join()) {
  console.error('✗ La base locale n’est pas à jour des migrations du dépôt : démarrer le backend local une fois, puis recommencer.');
  process.exit(1);
}
const backup = await exportData(source, { migrations });
await source.close();

const outDir = join(root, '.localdb-backups');
mkdirSync(outDir, { recursive: true });
const file = join(outDir, `${backup.manifest.created_at.replace(/[:.]/g, '-')}.json`);
writeFileSync(file, JSON.stringify(backup));
const total = Object.values(backup.manifest.tables).reduce((n, t) => n + t.rows, 0);
console.log(`Sauvegarde écrite : ${file} (${Object.keys(backup.manifest.tables).length} tables, ${total} lignes).`);

// Restauration d'essai dans une base neuve.
const target = await PGlite.create();
await target.exec(readFileSync(join(root, 'supabase', 'tests', 'support', 'supabase-stub.sql'), 'utf8'));
for (const m of migrations) await target.exec(readFileSync(join(migrationsDir, m), 'utf8'));
await importData(target, JSON.parse(readFileSync(file, 'utf8')));
const problems = await verifyRestore(target, backup.manifest);
await target.close();
if (problems.length) {
  console.error(`✗ Restauration d'essai ÉCHOUÉE : la sauvegarde n'est pas fiable.\n - ${problems.join('\n - ')}`);
  process.exit(1);
}
console.log('✓ Restauration d’essai réussie : toutes les empreintes concordent, aucune référence orpheline.');
