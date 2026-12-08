import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from './support/db';

/**
 * Contrôle de lecture seule à exécuter sur le projet de préproduction
 * (docs/infrastructure/verification-preproduction.sql), exécuté tel quel sur une base PGlite
 * TEMPORAIRE reconstruite depuis les 30 migrations, avec l'émulation Supabase et Storage.
 */
const here = fileURLToPath(new URL('.', import.meta.url));
const SCRIPT = readFileSync(join(here, '..', '..', 'docs', 'infrastructure', 'verification-preproduction.sql'), 'utf8');

interface Row { ordre: number; niveau: string; controle: string; ok: boolean; detail: string }
const run = async (t: TestDb) => (await t.db.query<Row>(SCRIPT)).rows;

describe('contrôle de la préproduction (lecture seule)', () => {
  let t: TestDb;
  beforeAll(async () => {
    t = await createTestDb({ storage: true });
  });

  it('base neuve : tous les contrôles bloquants passent', async () => {
    const rows = await run(t);
    expect(rows).toHaveLength(9);
    const failed = rows.filter((r) => r.niveau === 'bloquant' && !r.ok);
    expect(failed, JSON.stringify(failed)).toEqual([]);
  });

  it('informations : aucun super-administrateur avant bootstrap, puis un après', async () => {
    expect((await run(t)).find((r) => r.ordre === 8)!.ok).toBe(false);
    await t.createUser('premier-admin@example.test');
    await t.db.query(`select public.bootstrap_super_admin('premier-admin@example.test')`);
    expect((await run(t)).find((r) => r.ordre === 8)!.ok).toBe(true);
  });

  it('détecte une table sans RLS, une fonction privilégiée ouverte et un compartiment rendu public', async () => {
    await t.db.exec('begin');
    try {
      await t.db.exec(`create table public.oubli (id int);
        create function public._interne() returns int language sql security definer set search_path = '' as $$ select 1 $$;
        grant execute on function public._interne() to anon, authenticated;
        update storage.buckets set public = true where id = 'questions';`);
      const rows = await run(t);
      const ko = rows.filter((r) => !r.ok).map((r) => r.ordre);
      expect(ko).toEqual(expect.arrayContaining([1, 2, 3, 5]));
      expect(rows.find((r) => r.ordre === 1)!.detail).toContain('oubli');
    } finally {
      await t.db.exec('rollback');
    }
  });

  it('ne modifie rien (lecture seule)', () => {
    expect(SCRIPT).not.toMatch(/\b(insert|update|delete|alter|drop|create|grant|revoke|truncate)\s/i);
  });
});
