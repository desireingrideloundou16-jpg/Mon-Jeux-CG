import { expect, it } from 'vitest';
import { createTestDb } from './support/db';

/**
 * Garde-fou du banc de test : vérifie que l'émulation reproduit bien les privilèges
 * larges de Supabase. Sans cela, les tests « permission denied » pourraient passer
 * pour de mauvaises raisons.
 */
it('une table nouvelle est ouverte par défaut, puis RLS et nos révocations la ferment', async () => {
  const t = await createTestDb();
  await t.db.exec('create table public.temoin (id int); insert into public.temoin values (1);');
  const open = await t.as(null, () => t.db.query('select * from public.temoin'));
  expect(open.rows).toHaveLength(1); // privilèges par défaut « à la Supabase »

  await t.db.exec('alter table public.temoin enable row level security;');
  const rls = await t.as(null, () => t.db.query('select * from public.temoin'));
  expect(rls.rows).toHaveLength(0); // RLS sans politique : rien n'est visible

  const priv = await t.db.query<{ anon: boolean; auth: boolean }>(
    `select has_table_privilege('anon', 'public.profiles', 'select') anon,
            has_table_privilege('authenticated', 'public.admin_members', 'insert') auth`,
  );
  expect(priv.rows[0]).toEqual({ anon: false, auth: false });
});

it('toutes les tables du schéma public ont la RLS activée', async () => {
  const t = await createTestDb();
  const res = await t.db.query<{ relname: string }>(
    `select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity`,
  );
  expect(res.rows).toEqual([]);
});
