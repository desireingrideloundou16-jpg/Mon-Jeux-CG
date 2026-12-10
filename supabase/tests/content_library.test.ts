import { resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { batchPayload, catalogSql, loadLibrary, type Library } from '../../scripts/content/library.mjs';
import { createTestDb, type TestDb } from './support/db';

/**
 * Bibliothèque de contenu RÉELLE du dépôt (étape 4) : registre des sources, catalogue des destinations
 * et lots de questions. Vérifie qu'ils passent les contrôles de la base sans erreur bloquante, que
 * l'import est idempotent, et que rien n'en devient jouable ou publiable.
 */
let t: TestDb;
let lib: Library;
let admin: string;
let player: string;
type Json = Record<string, any>;
const priv = <T = Json>(sql: string, params: unknown[] = []) => t.db.query<T>(sql, params).then((r) => r.rows);
const rpc = async (uid: string, fn: string, args: unknown[]) => {
  const ph = args.map((_, i) => `$${i + 1}`).join(', ');
  return (await t.as(uid, () => t.db.query<{ r: Json }>(`select public.${fn}(${ph}) as r`, args))).rows[0]!.r;
};

beforeAll(async () => {
  lib = loadLibrary(resolve(__dirname, '..', '..'));
  t = await createTestDb();
  admin = await t.createUser('admin.library@example.test');
  await t.db.query(`insert into public.admin_members (user_id, role, status) values ($1, 'admin', 'active')`, [admin]);
  player = await t.createUser('joueur.library@example.test');
}, 60_000);

describe('fichiers de la bibliothèque', () => {
  it('sont cohérents (clés, régions, sources du registre)', () => {
    expect(lib.problems).toEqual([]);
  });

  it('catalogue : ~170 candidates réparties sur les 10 régions, sans doublon', () => {
    const d = lib.catalog.destinations;
    expect(d.length).toBeGreaterThanOrEqual(170);
    expect(new Set(d.map((x: Json) => x.key)).size).toBe(d.length);
    expect(new Set(d.map((x: Json) => x.region)).size).toBe(10);
    // Chaque ligne sans source porte une justification explicitement « à sourcer ».
    for (const x of d.filter((x: Json) => !x.source)) expect(x.basis).toMatch(/à sourcer/);
  });

  it('les lots déclarent leur origine ; aucun lot IA ne se présente comme humain', () => {
    for (const b of lib.batches) {
      expect(['human', 'ai_generated']).toContain(b.batch.origin);
      if (/IA/.test(b.$comment ?? '')) expect(b.batch.origin).toBe('ai_generated');
    }
  });
});

describe('chargement en base', () => {
  it('catalogue : idempotent, invisible aux joueurs', async () => {
    const sql = catalogSql(lib);
    await t.db.exec(sql);
    await t.db.exec(sql);
    const [{ n, sourced }] = await priv<{ n: number; sourced: number }>(
      `select count(*)::int as n, count(basis_source_id)::int as sourced from public.destination_plan`,
    );
    expect(n).toBe(lib.catalog.destinations.length);
    expect(sourced).toBe(lib.catalog.destinations.filter((d: Json) => d.source).length);
    const seen = await t.as(player, () => t.db.query('select * from public.destination_plan').then((r) => r.rows, (e: Error) => e.message));
    expect(Array.isArray(seen) ? seen.length : 0).toBe(0);
    // Aucune destination n'a été créée ni publiée par le catalogue.
    const [{ pub }] = await priv<{ pub: number }>(`select count(*)::int as pub from public.destinations where status = 'published' and slug not like 'demo-locale-%'`);
    expect(pub).toBe(0);
  });

  it('lots : aperçu sans erreur bloquante, import en brouillon, réimport ignoré', async () => {
    let total = 0;
    for (const b of lib.batches) {
      const { batch, items } = batchPayload(lib.registry, b);
      const dry = await rpc(admin, 'admin_import_questions', [batch, JSON.stringify(items), true]);
      expect(dry.items.filter((i: Json) => i.errors.length)).toEqual([]);
      expect(dry.ok).toBe(true);
      const done = await rpc(admin, 'admin_import_questions', [batch, JSON.stringify(items), false]);
      expect(done.imported).toBe(items.length);
      const again = await rpc(admin, 'admin_import_questions', [batch, JSON.stringify(items), false]);
      expect(again.imported).toBe(0);
      expect(again.batch_exists).toBe(true);
      total += items.length;
    }
    const rows = await priv<{ status: string; origin: string; n: number }>(
      `select q.status::text as status, q.origin::text as origin, count(*)::int as n
       from public.questions q join public.content_batches b on b.id = q.batch_id group by 1, 2`,
    );
    expect(rows.reduce((s, r) => s + r.n, 0)).toBe(total);
    for (const r of rows) expect(r.status).toBe('draft');
    // Chaque question importée cite une source avec un emplacement précis.
    const [{ unsourced }] = await priv<{ unsourced: number }>(
      `select count(*)::int as unsourced from public.questions q where q.batch_id is not null
       and not exists (select 1 from public.question_sources s where s.question_id = q.id and coalesce(s.locator, '') <> '')`,
    );
    expect(unsourced).toBe(0);
  });

  it('les questions IA importées ne sont pas validées sans avis humains ; origine définitive (0032)', async () => {
    const [q] = await priv<{ id: string }>(`select id from public.questions where origin = 'ai_generated' and batch_id is not null limit 1`);
    expect(q).toBeTruthy();
    await t.as(admin, () => t.db.query(`update public.questions set status = 'in_review' where id = $1`, [q!.id]));
    const r = await t
      .as(admin, () => t.db.query(`update public.questions set status = 'validated' where id = $1`, [q!.id]))
      .then(() => 'ok', (e: Error) => e.message);
    expect(r).toMatch(/question_validator_not_allowed|question_factual_review_missing/);
    const r2 = await t
      .as(admin, () => t.db.query(`update public.questions set origin = 'human' where id = $1`, [q!.id]))
      .then(() => 'ok', (e: Error) => e.message);
    expect(r2).toContain('question_origin_immutable');
  });
});
