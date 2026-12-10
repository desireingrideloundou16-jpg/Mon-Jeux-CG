#!/usr/bin/env node
/**
 * Prépare les lots de la bibliothèque pour l'import par le BACK-OFFICE (Production de contenu →
 * Import de lots) : sources résolues depuis le registre (le back-office refuse les sources citées
 * par simple clé). Écrit exports/lots-import/<clé du lot>.json — fichiers dérivés, jamais versionnés.
 *
 * Ne se connecte à aucune base. Usage : npm run content:export [-- <clé du lot> …]
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { batchPayload, loadLibrary } from './library.mjs';

const root = process.cwd();
const lib = loadLibrary(root);
if (lib.problems.length) {
  console.error('Bibliothèque invalide :\n- ' + lib.problems.join('\n- '));
  process.exit(1);
}
const wanted = process.argv.slice(2);
const chosen = wanted.length ? lib.batches.filter((b) => wanted.includes(b.batch.key)) : lib.batches;
const unknown = wanted.filter((k) => !lib.batches.some((b) => b.batch.key === k));
if (unknown.length) {
  console.error(`Lot inconnu : ${unknown.join(', ')}`);
  process.exit(1);
}

const dir = join(root, 'exports', 'lots-import');
mkdirSync(dir, { recursive: true });
for (const b of chosen) {
  const { batch, items } = batchPayload(lib.registry, b);
  const file = join(dir, `${b.batch.key}.json`);
  const comment = `Fichier généré par npm run content:export depuis content/questions/batches/${b.file} : à importer dans le back-office (aperçu d'abord). Ne pas modifier ici.`;
  writeFileSync(file, JSON.stringify({ $comment: comment, batch, items }, null, 2) + '\n');
  console.log(`${b.batch.key} : ${items.length} questions, origine ${batch.origin} → exports/lots-import/${b.batch.key}.json`);
}
