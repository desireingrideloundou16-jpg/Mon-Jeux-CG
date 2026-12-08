import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from './support/db';

/**
 * Reconstruction complète d'une base NEUVE à partir des migrations, dans l'ordre, avec le
 * schéma Storage émulé (compartiments et politiques réellement créés). Inventaire et
 * invariants de structure valables pour un vrai projet Supabase.
 */
const here = fileURLToPath(new URL('.', import.meta.url));
const migrationsDir = join(here, '..', 'migrations');
const files = readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort();

describe('reconstruction d’une base neuve', () => {
  it('les migrations sont numérotées sans trou ni doublon', () => {
    expect(files.length).toBeGreaterThanOrEqual(26);
    files.forEach((f, i) => expect(f, f).toMatch(new RegExp(`^20261204${String(i + 1).padStart(4, '0')}00_[a-z0-9_]+\\.sql$`)));
  });

  it('chaque migration s’applique dans l’ordre, sur une base neuve, avec Storage', async () => {
    const db = await PGlite.create();
    await db.exec(readFileSync(join(here, 'support', 'supabase-stub.sql'), 'utf8'));
    await db.exec(readFileSync(join(here, 'support', 'storage-stub.sql'), 'utf8'));
    const applied: string[] = [];
    for (const f of files) {
      await db.exec(readFileSync(join(migrationsDir, f), 'utf8')).catch((e: Error) => {
        throw new Error(`${f} : ${e.message}`);
      });
      applied.push(f);
    }
    expect(applied).toEqual(files);
    await db.close();
  }, 120_000);
});

let t: TestDb;
type Json = Record<string, any>;
const rows = <T = Json>(sql: string, params: unknown[] = []) => t.db.query<T>(sql, params).then((r) => r.rows);
const as = (uid: string | null, sql: string, params: unknown[] = []) => t.as(uid, () => t.db.query(sql, params));
const err = (p: Promise<unknown>) => p.then(() => 'ok', (e: Error) => e.message);
let seq = 0;
let admin: string;
let superAdmin: string;
let moderator: string;
let player: string;

async function member(email: string, role: string) {
  const id = await t.createUser(email);
  await t.db.query(`insert into public.admin_members (user_id, role, status) values ($1, $2::public.admin_role, 'active')`, [id, role]);
  return id;
}

beforeAll(async () => {
  t = await createTestDb({ storage: true });
  admin = await member('infra-admin@example.test', 'admin');
  superAdmin = await member('infra-super@example.test', 'super_admin');
  moderator = await member('infra-mod@example.test', 'moderator');
  player = await t.createUser('infra-player@example.test');
  await t.as(player, () => t.db.query(`select public.create_my_profile('Infra_Joueur', 'CE', 'fr')`));
}, 120_000);

describe('inventaire et invariants de structure', () => {
  it('inventaire : tables, fonctions, politiques, déclencheurs, index', async () => {
    const [c] = await rows<Record<string, number>>(`
      select (select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r') as tables,
             (select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public') as functions,
             (select count(*)::int from pg_policies where schemaname = 'public') as policies,
             (select count(*)::int from pg_policies where schemaname = 'storage') as storage_policies,
             (select count(*)::int from pg_trigger tg join pg_class c on c.oid = tg.tgrelid join pg_namespace n on n.oid = c.relnamespace
                where n.nspname = 'public' and not tg.tgisinternal) as triggers,
             (select count(*)::int from pg_indexes where schemaname = 'public') as indexes`);
    // Inventaire relevé sur la base reconstruite (0001 à 0025) : planchers, une baisse signalerait
    // une migration incomplète. Les politiques Storage sont comptées exactement (3 par compartiment
    // éditorial : destinations, questions, collections ; celles des avatars ont été retirées).
    expect(c!.tables).toBeGreaterThanOrEqual(70);
    expect(c!.functions).toBeGreaterThanOrEqual(282);
    expect(c!.policies).toBeGreaterThanOrEqual(86);
    expect(c!.triggers).toBeGreaterThanOrEqual(81);
    expect(c!.indexes).toBeGreaterThanOrEqual(132);
    expect(c!.storage_policies).toBe(11);
  });

  it('toutes les clés étrangères pointent vers des tables existantes et sont validées', async () => {
    const bad = await rows(`select conname from pg_constraint where contype = 'f' and (not convalidated or confrelid = 0)`);
    expect(bad).toEqual([]);
  });

  it('toutes les fonctions SECURITY DEFINER fixent leur search_path (pas de détournement)', async () => {
    const bad = await rows(`
      select p.oid::regprocedure::text as f from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.prosecdef
        and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%')`);
    expect(bad).toEqual([]);
  });

  it('aucune table publique n’accorde d’écriture directe aux visiteurs anonymes', async () => {
    const bad = await rows(`
      select c.relname, pol.polname from pg_policy pol join pg_class c on c.oid = pol.polrelid
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and pol.polcmd in ('a', 'w', 'd', '*')
        and (pol.polroles = '{0}' or 'anon'::regrole::oid = any(pol.polroles))`);
    expect(bad).toEqual([]);
  });

  it('chaque fonction admin_* vérifie elle-même le rôle (jamais l’interface seule)', async () => {
    const bad = await rows(`
      select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname like 'admin%'
        and p.prosrc !~ '(has_admin_role|_require_role|_require_admin|current_admin_role)'`);
    expect(bad).toEqual([]);
  });

  it('aucune vue ne contourne la RLS (le schéma ne contient aucune vue publique)', async () => {
    expect(await rows(`select viewname from pg_views where schemaname = 'public'`)).toEqual([]);
  });

  it('la clé service_role ne peut pas amorcer un super-administrateur (fonction réservée à la console SQL)', async () => {
    const [r] = await rows<{ ok: boolean }>(`select has_function_privilege('service_role', 'public.bootstrap_super_admin(text)', 'execute') as ok`);
    expect(r!.ok).toBe(false);
  });
});

describe('Storage : compartiments et droits', () => {
  it('compartiments créés avec taille maximale et types de fichiers autorisés', async () => {
    const b = await rows(`select id, public, file_size_limit::int as size, allowed_mime_types as mime from storage.buckets order by id`);
    expect(b).toEqual([
      { id: 'avatars', public: true, size: 1048576, mime: ['image/webp', 'image/png', 'image/jpeg', 'model/gltf-binary'] },
      { id: 'collections', public: false, size: 1048576, mime: ['image/webp', 'image/jpeg', 'image/png'] },
      { id: 'destinations', public: false, size: 524288, mime: ['image/webp', 'image/jpeg', 'image/png'] },
      { id: 'questions', public: false, size: 524288, mime: ['image/webp', 'image/jpeg', 'image/png'] },
    ]);
  });

  it('le compartiment « avatars » (fonction retirée) n’accepte plus aucun envoi, même d’un administrateur', async () => {
    expect(await err(as(superAdmin, `insert into storage.objects (bucket_id, name) values ('avatars', 'starters/x.webp')`))).toContain('row-level security');
  });

  const upload = (uid: string | null, bucket: string, name: string) => as(uid, `insert into storage.objects (bucket_id, name, owner) values ($1, $2, auth.uid())`, [bucket, name]);

  it.each(['destinations', 'questions', 'collections'])('%s : joueur, visiteur et modérateur ne peuvent rien envoyer', async (bucket) => {
    for (const uid of [null, player, moderator]) {
      expect(await err(upload(uid, bucket, `${bucket}/essai-${++seq}.webp`))).toContain('row-level security');
    }
  });

  it.each(['destinations', 'questions', 'collections'])('%s : un administrateur envoie seulement sous le préfixe prévu', async (bucket) => {
    expect(await err(upload(admin, bucket, `${bucket}/essai-${++seq}.webp`))).toBe('ok');
    expect(await err(upload(admin, bucket, `ailleurs/essai-${++seq}.webp`))).toContain('row-level security');
  });

  it('brouillons privés : ni visiteur ni joueur ne lisent un fichier non publié ; l’équipe éditoriale le lit', async () => {
    const name = `destinations/brouillon-${++seq}.webp`;
    await upload(admin, 'destinations', name);
    for (const uid of [null, player]) {
      expect((await as(uid, `select name from storage.objects where name = $1`, [name])).rows, String(uid)).toEqual([]);
    }
    for (const uid of [moderator, admin]) {
      expect((await as(uid, `select name from storage.objects where name = $1`, [name])).rows, String(uid)).toHaveLength(1);
    }
  });

  it('un joueur ne peut ni modifier ni supprimer un fichier éditorial', async () => {
    const name = `destinations/protege-${++seq}.webp`;
    await upload(admin, 'destinations', name);
    await as(player, `update storage.objects set name = 'destinations/x.webp' where name = $1`, [name]);
    await as(player, `delete from storage.objects where name = $1`, [name]);
    expect(await rows(`select name from storage.objects where name = $1`, [name])).toHaveLength(1);
  });

  it('une photo PUBLIÉE ne peut être ni remplacée ni supprimée, même par un administrateur', async () => {
    const i = ++seq;
    const dest = (await as(admin, `insert into public.destinations (slug, region_code, categories, name_fr, name_en, summary_fr, summary_en)
      values ($1, 'CE', '{tourist_site}', $2, $2, 'Résumé de test.', 'Test summary.') returning id`, [`infra-dest-${i}`, `Infra ${i}`])).rows[0] as Json;
    const path = `destinations/infra-${i}/photo.webp`;
    await upload(admin, 'destinations', path);
    const ph = (await as(admin, `insert into public.destination_photos (destination_id, storage_path, alt_fr, alt_en, credit, license, rights_verified)
      values ($1, $2, 'Texte', 'Text', 'Auteur', 'CC BY 4.0', true) returning id`, [dest.id, path])).rows[0] as Json;
    expect((await as(null, `select name from storage.objects where name = $1`, [path])).rows).toEqual([]);
    await as(admin, `update public.destination_photos set status = 'published' where id = $1`, [ph.id]);
    for (const uid of [null, player]) {
      expect((await as(uid, `select name from storage.objects where name = $1`, [path])).rows, String(uid)).toHaveLength(1);
    }
    await as(admin, `update storage.objects set updated_at = now() - interval '1 day' where name = $1`, [path]);
    await as(admin, `delete from storage.objects where name = $1`, [path]);
    const [o] = await rows<{ age: boolean }>(`select updated_at > now() - interval '1 hour' as age from storage.objects where name = $1`, [path]);
    expect(o).toEqual({ age: true });
  });
});
