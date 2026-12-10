import { beforeAll, describe, expect, it } from 'vitest';
import { batchPayload, loadLibrary } from '../../scripts/content/library.mjs';
import { createTestDb, type TestDb } from './support/db';

/**
 * Lot c01-pilote-ia-2026-12 : 21 questions rédigées par IA (10/12/2026). Import en brouillon,
 * contrôle de qualité du serveur, aucun doublon exact avec les autres lots de la bibliothèque.
 * Comptes de TEST ; contenu réel du dépôt.
 */
let t: TestDb;
let admin: string;
type Json = Record<string, any>;
const lib = loadLibrary(process.cwd());
const b = lib.batches.find((x: Json) => x.batch.key === 'c01-pilote-ia-2026-12')!;
const rpc = async (fn: string, args: unknown[]) => {
  const ph = args.map((_, i) => `$${i + 1}`).join(', ');
  return (await t.as(admin, () => t.db.query<{ r: Json }>(`select public.${fn}(${ph}) as r`, args))).rows[0]!.r;
};

beforeAll(async () => {
  t = await createTestDb();
  admin = await t.createUser('admin.lot-ia@example.test');
  await t.db.query(`insert into public.admin_members (user_id, role, status) values ($1, 'admin', 'active')`, [admin]);
  // Tous les lots de la bibliothèque : le lot pilote ne doit doubler aucune de leurs questions.
  for (const x of lib.batches) {
    const { batch, items } = batchPayload(lib.registry, x);
    await rpc('admin_import_questions', [batch, JSON.stringify(items), false]);
  }
}, 120_000);

describe('lot pilote IA du cycle 1', () => {
  it('21 questions QCM, origine IA, une seule bonne réponse, sources citées avec emplacement', () => {
    expect(b.batch.origin).toBe('ai_generated');
    expect(b.items).toHaveLength(21);
    for (const it of b.items) {
      expect(it.options).toHaveLength(4);
      expect(it.options.filter((o: Json) => o.correct)).toHaveLength(1);
      expect(new Set(it.options.map((o: Json) => o.fr)).size).toBe(4);
      expect(it.sources.every((s: Json) => s.locator)).toBe(true);
      expect(it.evidence).toBeTruthy();
    }
  });

  it('importé en brouillon, sans auteur humain', async () => {
    const rows = (
      await t.db.query<Json>(
        `select q.status, q.origin, q.author_id from public.questions q join public.content_batches c on c.id = q.batch_id
         where c.key = 'c01-pilote-ia-2026-12'`,
      )
    ).rows;
    expect(rows).toHaveLength(21);
    for (const r of rows) expect(r).toMatchObject({ status: 'draft', origin: 'ai_generated', author_id: null });
  });

  it('contrôle de qualité : aucun problème hors origine IA et proximités signalées', async () => {
    const r = await rpc('admin_content_quality', [null, 500]);
    const mine = (r.issues as Json[]).filter((i) => String(i.key ?? '').startsWith('c01-ia-'));
    expect(mine.filter((i) => !['ai_origin', 'similar'].includes(i.kind))).toEqual([]);
    expect(mine.filter((i) => i.kind === 'ai_origin')).toHaveLength(21);
  });
});
