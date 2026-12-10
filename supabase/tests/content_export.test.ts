import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { parseBatchFile } from '../../apps/admin/src/content/admin';
import { loadLibrary } from '../../scripts/content/library.mjs';
import { createTestDb, type TestDb } from './support/db';

/**
 * npm run content:export : les fichiers produits sont acceptés par l'import du back-office
 * (sources décrites en entier) et passent l'aperçu du serveur sans erreur bloquante.
 * Comptes de TEST ; contenu réel du dépôt.
 */
const root = process.cwd();
const lib = loadLibrary(root);
let t: TestDb;
let admin: string;

beforeAll(async () => {
  execFileSync(process.execPath, [join(root, 'scripts', 'content', 'export-batches.mjs')], { cwd: root, stdio: 'pipe' });
  t = await createTestDb();
  admin = await t.createUser('admin.export@example.test');
  await t.db.query(`insert into public.admin_members (user_id, role, status) values ($1, 'admin', 'active')`, [admin]);
}, 120_000);

describe('export des lots pour le back-office', () => {
  it('un fichier par lot, lisible par le back-office, aperçu serveur sans erreur', async () => {
    for (const b of lib.batches) {
      const text = readFileSync(join(root, 'exports', 'lots-import', `${b.batch.key}.json`), 'utf8');
      const file = parseBatchFile(text);
      expect(file.items).toHaveLength(b.items.length);
      expect(file.batch.origin).toBe(b.batch.origin);
      for (const s of Object.values(file.batch.sources as Record<string, { url: string; title: string }>)) {
        expect(s.url).toMatch(/^https:\/\//);
        expect(s.title).toBeTruthy();
      }
      const dry = (
        await t.as(admin, () =>
          t.db.query<{ r: Record<string, any> }>('select public.admin_import_questions($1, $2, true) as r', [file.batch, JSON.stringify(file.items)]),
        )
      ).rows[0]!.r;
      expect(dry.ok).toBe(true);
    }
  });
});
