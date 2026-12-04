import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from './support/db';
import { TEST_BOUNDARY, TEST_POINT, loadTestBoundaries } from './support/playable';

/**
 * Migration 0010 : douze rubriques bilingues, coordonnées des destinations cartographiées ou
 * jouables, protection serveur des photographies publiées. Toutes les données sont des
 * données de TEST (le contour de région utilisé n'est pas une frontière réelle).
 */
let t: TestDb;
let admin: string;
let superAdmin: string;
let moderator: string;
let player: string;
let src: string;
let seq = 0;
const n = () => ++seq;
type Json = Record<string, any>;

const one = async <T = Json>(uid: string | null, sql: string, params: unknown[] = []) => (await t.as(uid, () => t.db.query<T>(sql, params))).rows[0]!;
const exec = (uid: string | null, sql: string, params: unknown[] = []) => t.as(uid, () => t.db.query(sql, params));
const rpc = async (uid: string | null, fn: string, args: unknown[] = []) => {
  const ph = args.map((_, i) => `$${i + 1}`).join(', ');
  return (await one<{ r: Json }>(uid, `select public.${fn}(${ph}) as r`, args)).r;
};
async function member(email: string, role: string) {
  const id = await t.createUser(email);
  await t.db.query('insert into public.admin_members (user_id, role, status) values ($1, $2::public.admin_role, $3)', [id, role, 'active']);
  return id;
}

export const SECTIONS = ['overview', 'history', 'geography', 'relief', 'climate', 'environment', 'wildlife', 'culture', 'languages', 'heritage', 'tourism', 'places'];

interface D {
  region?: string;
  stage?: number | null;
  onMap?: boolean;
  lat?: number | null;
  lng?: number | null;
  coordSource?: string | null;
  verified?: boolean;
}
async function newDestination(o: D = {}) {
  const id = (
    await one<{ id: string }>(
      admin,
      `insert into public.destinations (slug, region_code, categories, name_fr, name_en, summary_fr, summary_en,
         main_path_stage, on_map, latitude, longitude, coordinates_source_id, coordinates_verified)
       values ($1, $2, '{tourist_site}', 'Destination test', 'Test destination', 'Résumé de test.', 'Test summary.',
         $3, $4, $5, $6, $7, $8) returning id`,
      [`rubriques-${n()}`, o.region ?? 'CE', o.stage ?? null, o.onMap ?? false, o.lat ?? null, o.lng ?? null,
        'coordSource' in o ? o.coordSource : o.lat != null ? src : null, o.verified ?? false],
    )
  ).id;
  await exec(admin, 'insert into public.destination_sources (destination_id, source_id) values ($1, $2)', [id, src]);
  return id;
}
const publish = (id: string, uid = admin) => exec(uid, `update public.destinations set status = 'published' where id = $1`, [id]);

beforeAll(async () => {
  t = await createTestDb();
  admin = await member('admin.rub@example.test', 'admin');
  superAdmin = await member('super.rub@example.test', 'super_admin');
  moderator = await member('modo.rub@example.test', 'moderator');
  player = await t.createUser('joueur.rub@example.test');
  await t.as(player, () => t.db.query(`select public.create_my_profile('Joueur_RUB', 'CE', 'fr', 'dev_starter_a')`));
  src = (await one<{ id: string }>(admin, `insert into public.content_sources (kind, title) values ('book', 'Source de test') returning id`)).id;
  // Contour de TEST chargé dans la région CE seulement (LT reste sans contour).
  await loadTestBoundaries(t, src, ['CE', 'SU']);
}, 60_000);

// =========================================================================================
describe('douze rubriques bilingues', () => {
  it('chaque rubrique a deux colonnes indépendantes, lisibles par le back-office', async () => {
    const cols = await t.db.query<{ column_name: string }>(
      `select column_name from information_schema.columns where table_schema = 'public' and table_name = 'destinations'`,
    );
    const names = new Set(cols.rows.map((r) => r.column_name));
    for (const s of SECTIONS) for (const l of ['fr', 'en']) expect(names.has(`${s}_${l}`), `${s}_${l}`).toBe(true);
  });

  it('enregistrement et modification : une langue n’écrase jamais l’autre ; journal des champs', async () => {
    const d = await newDestination();
    const set = SECTIONS.map((s, i) => `${s}_fr = $${i + 2}`).join(', ');
    await exec(admin, `update public.destinations set ${set} where id = $1`, [d, ...SECTIONS.map((s) => `Texte FR de test (${s}).`)]);
    await exec(admin, `update public.destinations set relief_en = 'EN test text (relief).' where id = $1`, [d]);
    const row = await one(moderator, `select ${SECTIONS.flatMap((s) => [`${s}_fr`, `${s}_en`]).join(', ')} from public.destinations where id = $1`, [d]);
    for (const s of SECTIONS) expect(row[`${s}_fr`]).toBe(`Texte FR de test (${s}).`);
    expect(row.relief_en).toBe('EN test text (relief).');
    expect(SECTIONS.filter((s) => s !== 'relief').every((s) => row[`${s}_en`] === null)).toBe(true);
    const log = await t.db.query<{ details: Json }>(
      `select details from public.audit_logs where target_id = $1 and action = 'destinations.update' order by created_at, id`,
      [d],
    );
    expect(log.rows.at(-1)!.details.fields).toEqual(['relief_en']);
  });

  it('rubriques facultatives ; textes contrôlés (longueur, vide, caractères)', async () => {
    const d = await newDestination();
    await publish(d); // aucune rubrique remplie : publication possible (règles S6 inchangées)
    await expect(exec(admin, `update public.destinations set climate_fr = '   ' where id = $1`, [d])).rejects.toThrow('check constraint');
    await expect(exec(admin, `update public.destinations set wildlife_en = $2 where id = $1`, [d, 'x'.repeat(5001)])).rejects.toThrow('check constraint');
    await exec(admin, `update public.destinations set wildlife_en = $2 where id = $1`, [d, 'x'.repeat(5000)]);
  });

  it('visiteur : lit les nouvelles rubriques d’une destination publiée seulement', async () => {
    const pub = await newDestination();
    await exec(admin, `update public.destinations set heritage_fr = 'Patrimoine (test).' where id = $1`, [pub]);
    await publish(pub);
    const draft = await newDestination();
    const rows = await t.as(null, () => t.db.query<Json>('select id, heritage_fr, on_map from public.destinations where id = any ($1)', [[pub, draft]]));
    expect(rows.rows).toEqual([{ id: pub, heritage_fr: 'Patrimoine (test).', on_map: false }]);
  });

  it('sources : chaque rubrique peut avoir sa source', async () => {
    const d = await newDestination();
    for (const s of SECTIONS) await exec(admin, 'insert into public.destination_sources (destination_id, source_id, topic) values ($1, $2, $3)', [d, src, s]);
    await expect(exec(admin, 'insert into public.destination_sources (destination_id, source_id, topic) values ($1, $2, $3)', [d, src, 'autre'])).rejects.toThrow(
      'check constraint',
    );
  });

  it('modérateur : aucune écriture ; joueur : rien hors publié', async () => {
    const d = await newDestination();
    await exec(moderator, `update public.destinations set overview_fr = 'Interdit.' where id = $1`, [d]);
    expect((await one(admin, 'select overview_fr from public.destinations where id = $1', [d])).overview_fr).toBeNull();
    expect((await t.as(player, () => t.db.query('select 1 from public.destinations where id = $1', [d]))).rows).toHaveLength(0);
  });
});

// =========================================================================================
describe('coordonnées', () => {
  it('destination ordinaire : coordonnées facultatives ; si présentes, sourcées, vérifiées, dans le pays', async () => {
    await publish(await newDestination());
    await expect(newDestination({ lat: 5, lng: 12, coordSource: null })).rejects.toThrow('destinations_coordinates_sourced');
    await expect(newDestination({ lat: 40, lng: 12 })).rejects.toThrow('destinations_coordinates_bbox');
    const u = await newDestination({ lat: 5, lng: 12 });
    await expect(publish(u)).rejects.toThrow('destination_coordinates_unverified');
    const v = await newDestination({ lat: 5, lng: 12, verified: true, region: 'LT' }); // pas de contour : non cartographiée, donc accepté
    await publish(v);
  });

  it('cartographiée : coordonnées obligatoires, vérifiées, sourcées, dans le contour de la région', async () => {
    const none = await newDestination({ onMap: true });
    await expect(publish(none)).rejects.toThrow('destination_map_coordinates_required');
    const unverified = await newDestination({ onMap: true, lat: 5, lng: 12 });
    await expect(publish(unverified)).rejects.toThrow(/destination_coordinates_unverified|destination_map_coordinates_required/);
    const noBoundary = await newDestination({ onMap: true, lat: 5, lng: 12, verified: true, region: 'LT' });
    await expect(publish(noBoundary)).rejects.toThrow('destination_region_boundary_missing');
    const outside = await newDestination({ onMap: true, lat: 13, lng: 9, verified: true });
    await t.db.query(`update public.regions set boundary_geojson = $1::jsonb where code = 'SU'`, [
      JSON.stringify({ type: 'Polygon', coordinates: [[[9, 2], [10, 2], [10, 3], [9, 3], [9, 2]]] }),
    ]);
    const outsideSU = await newDestination({ onMap: true, lat: 5, lng: 12, verified: true, region: 'SU' });
    await expect(publish(outsideSU)).rejects.toThrow('destination_coordinates_outside_region');
    await loadTestBoundaries(t, src, ['SU']);
    await publish(outsideSU);
    await publish(outside); // dans le contour de TEST de CE
    const ok = await newDestination({ onMap: true, lat: TEST_POINT.latitude, lng: TEST_POINT.longitude, verified: true });
    await publish(ok);
  });

  it('parcours jouable (étape) : mêmes exigences ; une fois publiée, plus de retour en arrière silencieux', async () => {
    const d = await newDestination({ stage: 1 });
    await expect(publish(d)).rejects.toThrow('destination_map_coordinates_required');
    const ordinary = await newDestination();
    await publish(ordinary);
    await expect(exec(admin, 'update public.destinations set main_path_stage = 2 where id = $1', [ordinary])).rejects.toThrow('destination_map_coordinates_required');
    await expect(exec(admin, 'update public.destinations set on_map = true where id = $1', [ordinary])).rejects.toThrow('destination_map_coordinates_required');
    const mapped = await newDestination({ stage: 1, lat: 5, lng: 12, verified: true });
    await publish(mapped);
    await expect(exec(admin, 'update public.destinations set coordinates_verified = false where id = $1', [mapped])).rejects.toThrow(
      /destination_coordinates_unverified|destination_map_coordinates_required/,
    );
    await expect(exec(admin, 'update public.destinations set latitude = 13, longitude = 9 where id = $1', [mapped])).resolves.toBeDefined(); // reste dans le contour de TEST
    // Brouillon : étape et carte librement préparées, contrôle à la publication.
    const draft = await newDestination();
    await exec(admin, 'update public.destinations set main_path_stage = 3, on_map = true where id = $1', [draft]);
    // Dépublier reste toujours possible.
    await exec(admin, `update public.destinations set status = 'unpublished' where id = $1`, [mapped]);
  });

  it('contour : Polygon avec trou et MultiPolygon', async () => {
    const hole = { type: 'Polygon', coordinates: [[[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]], [[4, 4], [6, 4], [6, 6], [4, 6], [4, 4]]] };
    const multi = { type: 'MultiPolygon', coordinates: [[[[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]], [[[5, 5], [6, 5], [6, 6], [5, 6], [5, 5]]]] };
    const c = async (g: unknown, lat: number, lng: number) =>
      (await t.db.query<{ r: boolean }>('select public._geojson_contains($1::jsonb, $2, $3) as r', [JSON.stringify(g), lat, lng])).rows[0]!.r;
    expect(await c(hole, 2, 2)).toBe(true);
    expect(await c(hole, 5, 5)).toBe(false);
    expect(await c(hole, 11, 5)).toBe(false);
    expect(await c(multi, 5.5, 5.5)).toBe(true);
    expect(await c(multi, 3, 3)).toBe(false);
    expect(await c(TEST_BOUNDARY, TEST_POINT.latitude, TEST_POINT.longitude)).toBe(true);
    expect(await c({ type: 'Point', coordinates: [1, 1] }, 1, 1)).toBe(false);
  });

  it('jeu : seule une destination cartographiée ou du parcours, coordonnées vérifiées, est proposée', async () => {
    const ordinary = await newDestination();
    await publish(ordinary);
    await expect(
      t.as(player, () => t.db.query('select public.quiz_start_adventure($1, gen_random_uuid())', [ordinary])),
    ).rejects.toThrow('destination_locked');
    const accessible = async (d: string) =>
      (await t.db.query<{ r: boolean }>('select public._destination_accessible($1, $2) as r', [player, d])).rows[0]!.r;
    expect(await accessible(ordinary)).toBe(false);
    const mapped = await newDestination({ onMap: true, lat: 5, lng: 12, verified: true });
    await publish(mapped);
    expect(await accessible(mapped)).toBe(true);
  });

  it('back-office : filtre « carte », indicateurs, contours chargés ; rôles', async () => {
    const m = await newDestination({ onMap: true });
    const page = await rpc(moderator, 'admin_search_destinations', [null, null, null, null, null, null, null, 'map', 100, 0]);
    expect(page.items.map((i: Json) => i.id)).toContain(m);
    expect(page.items.every((i: Json) => i.on_map === true)).toBe(true);
    const s = await newDestination({ stage: 7 });
    const path = (await rpc(moderator, 'admin_main_path_overview')) as unknown as Json[];
    expect(path.find((e) => e.id === s)).toMatchObject({ main_path_stage: 7, coordinates_verified: false });
    expect(await rpc(moderator, 'admin_regions_with_boundary')).toEqual(expect.arrayContaining(['CE', 'SU']));
    await expect(rpc(player, 'admin_regions_with_boundary')).rejects.toThrow('forbidden');
    await expect(rpc(null, 'admin_regions_with_boundary')).rejects.toThrow('permission denied');
  });
});

// =========================================================================================
describe('photographies publiées', () => {
  async function photo(d: string, publish = true) {
    const p = (
      await one<{ id: string }>(
        admin,
        `insert into public.destination_photos (destination_id, storage_path, alt_fr, alt_en, credit, license, rights_verified)
         values ($1, $2, 'Alt', 'Alt', 'Crédit de test', 'Licence de test', true) returning id`,
        [d, `destinations/test-photos/p${n()}.webp`],
      )
    ).id;
    if (publish) await exec(admin, `update public.destination_photos set status = 'published' where id = $1`, [p]);
    return p;
  }

  it('suppression refusée par la base, même pour un super administrateur ; dépublier puis supprimer', async () => {
    const d = await newDestination();
    const p = await photo(d);
    for (const uid of [admin, superAdmin]) {
      await expect(exec(uid, 'delete from public.destination_photos where id = $1', [p])).rejects.toThrow('photo_published');
    }
    await exec(admin, `update public.destination_photos set status = 'unpublished' where id = $1`, [p]);
    await exec(admin, 'delete from public.destination_photos where id = $1', [p]);
    const log = await t.db.query<{ action: string }>(`select action from public.audit_logs where target_id = $1 order by created_at, id`, [p]);
    expect(log.rows.map((r) => r.action)).toEqual(['destination_photos.insert', 'destination_photos.update', 'destination_photos.update', 'destination_photos.delete']);
  });

  it('modérateur : ne supprime rien ; brouillon de destination supprimé avec ses photos', async () => {
    const d = await newDestination();
    const p = await photo(d, false);
    await exec(moderator, 'delete from public.destination_photos where id = $1', [p]);
    expect((await one(admin, 'select count(*)::int as c from public.destination_photos where id = $1', [p])).c).toBe(1);
    await photo(d); // photo publiée d'une destination brouillon
    await exec(admin, 'delete from public.destinations where id = $1', [d]);
    expect((await one(admin, 'select count(*)::int as c from public.destination_photos where destination_id = $1', [d])).c).toBe(0);
  });
});

// =========================================================================================
describe('migration sur une base existante (0001 → 0009 puis 0010)', () => {
  it('aucune perte : les quatre rubriques S6 restent en place ; anciennes lignes publiées tolérées', async () => {
    const here = fileURLToPath(new URL('.', import.meta.url));
    const dir = join(here, '..', 'migrations');
    const files = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
    const before = files.filter((f) => f < '20261204001000');
    const after = files.filter((f) => f >= '20261204001000');
    expect(after[0]).toBe('20261204001000_destination_sections.sql');
    const db = await PGlite.create();
    await db.exec(readFileSync(join(here, 'support', 'supabase-stub.sql'), 'utf8'));
    for (const f of before) await db.exec(readFileSync(join(dir, f), 'utf8'));
    const s = (await db.query<{ id: string }>(`insert into public.content_sources (kind, title) values ('book', 'Source de test') returning id`)).rows[0]!.id;
    const d = (
      await db.query<{ id: string }>(
        `insert into public.destinations (slug, region_code, categories, name_fr, name_en, summary_fr, summary_en,
           history_fr, history_en, culture_fr, culture_en, tourism_fr, tourism_en, environment_fr, environment_en, main_path_stage)
         values ('ancienne', 'CE', '{city}', 'A', 'A', 'R', 'S', 'H fr', 'H en', 'C fr', 'C en', 'T fr', 'T en', 'E fr', 'E en', 1) returning id`,
      )
    ).rows[0]!.id;
    await db.query(`insert into public.destination_sources (destination_id, source_id, topic) values ($1, $2, 'culture')`, [d, s]);
    await db.query(`update public.destinations set status = 'published' where id = $1`, [d]);
    for (const f of after) await db.exec(readFileSync(join(dir, f), 'utf8'));
    const row = (await db.query<Json>('select * from public.destinations where id = $1', [d])).rows[0]!;
    expect(row).toMatchObject({
      status: 'published', main_path_stage: 1, on_map: false,
      history_fr: 'H fr', history_en: 'H en', culture_fr: 'C fr', culture_en: 'C en',
      tourism_fr: 'T fr', tourism_en: 'T en', environment_fr: 'E fr', environment_en: 'E en',
      overview_fr: null, geography_fr: null, relief_fr: null, climate_fr: null, wildlife_fr: null, languages_fr: null, heritage_fr: null, places_fr: null,
    });
    expect((await db.query('select topic from public.destination_sources where destination_id = $1', [d])).rows).toEqual([{ topic: 'culture' }]);
    // Ancienne ligne non conforme : textes modifiables, mais pas l'étape sans coordonnées vérifiées.
    await db.query(`update public.destinations set overview_fr = 'Présentation (test).' where id = $1`, [d]);
    await expect(db.query('update public.destinations set main_path_stage = 2 where id = $1', [d])).rejects.toThrow('destination_map_coordinates_required');
    await db.query(`update public.destinations set status = 'unpublished' where id = $1`, [d]);
    await db.close();
  });
});
