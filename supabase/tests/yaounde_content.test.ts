import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import { DESTINATION_COLUMNS, toDestination, type DestinationRow } from '../../apps/admin/src/geography/repository';
import { SECTIONS, buildContentSql, geojsonContains, loadContent, validateContent } from '../../scripts/content-sql.mjs';
import { createTestDb, type TestDb } from './support/db';
import { TEST_BOUNDARY } from './support/playable';

/**
 * Destination pilote Yaoundé : contenu RÉEL (content/destinations/yaounde.json) et contour
 * RÉEL de la région du Centre (content/geo/centre-adm1.geojson, OCHA/INC, CC BY-IGO).
 * Importé dans une base PGlite par le SQL de scripts/content-sql.mjs, puis contrôlé contre
 * les règles de la base (migrations 0006 et 0010), sans les modifier.
 */
const root = join(fileURLToPath(new URL('.', import.meta.url)), '..', '..');
const content = loadContent(join(root, 'content', 'destinations', 'yaounde.json'));
const { fiche, boundary } = content;
const sql = buildContentSql(content);
type Json = Record<string, any>;

let t: TestDb;
let admin: string;
let player: string;
let id: string;
const one = async <T = Json>(q: string, p: unknown[] = []) => (await t.db.query<T>(q, p)).rows[0]!;
const exec = (uid: string, q: string, p: unknown[] = []) => t.as(uid, () => t.db.query(q, p));
const counts = () =>
  one(`select (select count(*) from public.content_sources)::int as sources, (select count(*) from public.departments)::int as departments,
              (select count(*) from public.arrondissements)::int as arrondissements, (select count(*) from public.localities)::int as localities,
              (select count(*) from public.destinations)::int as destinations, (select count(*) from public.destination_sources)::int as links`);
/** Exécute fn dans une transaction annulée ensuite (la base de test reste inchangée). */
async function rolledBack(fn: () => Promise<void>) {
  await t.db.exec('begin');
  try {
    await fn();
  } finally {
    await t.db.exec('rollback');
  }
}

beforeAll(async () => {
  t = await createTestDb();
  await t.db.exec(sql);
  id = (await one<{ id: string }>(`select id from public.destinations where slug = 'yaounde'`)).id;
  admin = await t.createUser('admin-yaounde@example.invalid');
  await t.db.query('insert into public.admin_members (user_id, role, status) values ($1, $2::public.admin_role, $3)', [admin, 'admin', 'active']);
  player = await t.createUser('joueur-yaounde@example.invalid');
});

describe('fiche Yaoundé : contenu', () => {
  it('le contenu est valide (rubriques, sources, contour, brouillon)', () => {
    expect(validateContent(fiche, boundary)).toEqual([]);
  });

  it('douze rubriques, chacune FR + EN ensemble ; toute rubrique remplie cite au moins une source', () => {
    expect(Object.keys(fiche.destination.sections)).toEqual(SECTIONS);
    for (const s of SECTIONS) {
      const r = fiche.destination.sections[s];
      expect(r.fr === null, s).toBe(r.en === null);
      if (r.fr !== null) expect(r.sources.length, s).toBeGreaterThan(0);
    }
  });

  it('rubriques insuffisamment documentées : laissées vides et signalées', () => {
    const empty = SECTIONS.filter((s) => fiche.destination.sections[s].fr === null);
    expect(empty).toEqual(['wildlife']);
    expect(fiche.toVerify.join('\n')).toMatch(/Faune et flore/);
  });

  it('un contenu invalide est refusé avant tout import', () => {
    const bad = structuredClone(fiche);
    bad.destination.status = 'published';
    bad.destination.coordinatesVerified = true;
    bad.destination.sections.history.sources = [];
    bad.destination.sections.relief.en = null;
    bad.locality.latitude = 10.6; // Extrême-Nord : hors du contour du Centre (valeur de test)
    bad.locality.longitude = 14.3;
    expect(validateContent(bad, boundary)).toEqual(expect.arrayContaining([
      expect.stringContaining('brouillon'), expect.stringContaining('vérification'), expect.stringContaining('history : texte sans source'),
      expect.stringContaining('relief : français et anglais'), expect.stringContaining('hors du contour'),
    ]));
  });

  it('contour du Centre : GeoJSON CRS84 non transformé, anneau fermé, Yaoundé dedans, autre région dehors', () => {
    expect(boundary.properties).toMatchObject({ region_code: 'CE', adm1_pcode: 'CM002', crs: 'urn:ogc:def:crs:OGC:1.3:CRS84', license: 'CC BY-IGO' });
    expect(boundary.geometry.type).toBe('Polygon');
    const ring = boundary.geometry.coordinates[0];
    expect(ring.length).toBeGreaterThan(1000);
    expect(ring[0]).toEqual(ring.at(-1));
    expect(geojsonContains(boundary.geometry, fiche.locality.latitude, fiche.locality.longitude)).toBe(true);
    expect(geojsonContains(boundary.geometry, 4.05, 9.7)).toBe(false); // point de test dans le Littoral
  });

  it('photos : seulement des candidates documentées (licence, crédit, auteur) ; aucune n’est importée', () => {
    for (const p of fiche.photoCandidates) {
      expect(p.file).toMatch(/^https:\/\/commons\.wikimedia\.org\/wiki\/File:/);
      expect(p).toMatchObject({ license: expect.any(String), credit: expect.any(String), author: expect.any(String) });
      expect(['candidate', 'blocked']).toContain(p.status);
      if (p.status === 'candidate') expect(p.altFr && p.altEn).toBeTruthy();
    }
    expect(sql).not.toMatch(/destination_photos/);
  });
});

describe('fiche Yaoundé : import dans la base (règles 0006 / 0010)', () => {
  it('la destination est en brouillon, sur la carte, coordonnées sourcées mais NON vérifiées', async () => {
    const d = await one(`select * from public.destinations where id = $1`, [id]);
    expect(d).toMatchObject({ status: 'draft', on_map: true, coordinates_verified: false, main_path_stage: null, region_code: 'CE', categories: ['city'] });
    expect([Number(d.latitude), Number(d.longitude)]).toEqual([3.86667, 11.51667]);
    expect(d.coordinates_source_id).not.toBeNull();
    for (const s of SECTIONS) {
      expect(d[`${s}_fr`], s).toBe(fiche.destination.sections[s].fr);
      expect(d[`${s}_en`], s).toBe(fiche.destination.sections[s].en);
    }
  });

  it('sources rattachées par rubrique, plus générale et coordonnées', async () => {
    const rows = (await t.db.query<{ topic: string; url: string }>(
      `select ds.topic, s.url from public.destination_sources ds join public.content_sources s on s.id = ds.source_id where ds.destination_id = $1`, [id])).rows;
    const topics = new Set(rows.map((r) => r.topic));
    for (const s of SECTIONS) if (fiche.destination.sections[s].fr !== null) expect(topics.has(s), s).toBe(true);
    expect(topics.has('wildlife')).toBe(false);
    expect(rows.find((r) => r.topic === 'coordinates')?.url).toBe('https://data.humdata.org/dataset/cod-ab-cmr');
    expect(topics.has('general')).toBe(true);
  });

  it('hiérarchie : Centre ⊃ Mfoundi (chef-lieu Yaoundé) ⊃ 7 arrondissements ; contour du Centre sourcé', async () => {
    const dept = await one(`select d.id, d.seat_locality_id, l.name_fr as seat from public.departments d left join public.localities l on l.id = d.seat_locality_id
                            where d.region_code = 'CE' and d.name_fr = 'Mfoundi'`);
    expect(dept.seat).toBe('Yaoundé');
    expect((await one(`select count(*)::int as n from public.arrondissements where department_id = $1`, [dept.id])).n).toBe(7);
    const region = await one(`select boundary_geojson, s.url from public.regions r join public.content_sources s on s.id = r.boundary_source_id where code = 'CE'`);
    expect(region.url).toBe('https://data.humdata.org/dataset/cod-ab-cmr');
    expect(region.boundary_geojson).toEqual(boundary.geometry);
    expect(await t.as(admin, () => t.db.query<{ r: string[] }>('select public.admin_regions_with_boundary() as r'))).toMatchObject({ rows: [{ r: ['CE'] }] });
  });

  it('point de Yaoundé dans le contour RÉEL du Centre selon la base ; Douala (test) dehors', async () => {
    const r = await one(`select public._geojson_contains(boundary_geojson, 3.86667, 11.51667) as yaounde,
                                public._geojson_contains(boundary_geojson, 4.05, 9.7) as littoral from public.regions where code = 'CE'`);
    expect(r).toEqual({ yaounde: true, littoral: false });
  });

  it('import idempotent ; un contour déjà présent n’est jamais remplacé', async () => {
    const before = await counts();
    await t.db.exec(sql);
    expect(await counts()).toEqual(before);
    await rolledBack(async () => {
      await t.db.query(`update public.regions set boundary_geojson = $1::jsonb where code = 'CE'`, [JSON.stringify(TEST_BOUNDARY)]);
      await t.db.exec(sql);
      expect((await one(`select boundary_geojson from public.regions where code = 'CE'`)).boundary_geojson).toEqual(TEST_BOUNDARY);
    });
  });

  it('publication REFUSÉE tant que les coordonnées ne sont pas vérifiées par une personne', async () => {
    await expect(exec(admin, `update public.destinations set status = 'published' where id = $1`, [id])).rejects.toThrow(/destination_coordinates_unverified/);
    expect((await one(`select status from public.destinations where id = $1`, [id])).status).toBe('draft');
  });

  it('après vérification humaine (simulée puis annulée), le point passe le contrôle du contour réel', async () => {
    await rolledBack(async () => {
      await exec(admin, `update public.destinations set coordinates_verified = true, status = 'published' where id = $1`, [id]);
      expect((await one(`select public._destination_playable(d) as p from public.destinations d where id = $1`, [id])).p).toBe(true);
    });
    // Hors transaction : l'instruction refusée n'est pas appliquée (point de test dans l'Extrême-Nord).
    await expect(exec(admin, `update public.destinations set latitude = 10.6, longitude = 14.3, coordinates_verified = true, status = 'published' where id = $1`, [id]))
      .rejects.toThrow(/destination_coordinates_outside_region/);
    expect(await one(`select status, coordinates_verified from public.destinations where id = $1`, [id])).toEqual({ status: 'draft', coordinates_verified: false });
  });

  it('moteur de jeu : brouillon non jouable, inaccessible au joueur', async () => {
    const r = await one(`select public._destination_playable(d) as playable, public._destination_accessible($2, d.id) as accessible
                         from public.destinations d where id = $1`, [id, player]);
    expect(r).toEqual({ playable: false, accessible: false });
  });

  it('back-office : la recherche et la lecture des colonnes restituent la fiche complète', async () => {
    const page = (await t.as(admin, () => t.db.query<{ r: Json }>(
      `select public.admin_search_destinations('yaounde', 'CE', null, null, null, null, 'draft', null, 25, 0) as r`))).rows[0]!.r;
    expect(page.total).toBe(1);
    expect(page.items[0]).toMatchObject({ slug: 'yaounde', status: 'draft', on_map: true, coordinates_verified: false });
    const row = (await t.as(admin, () => t.db.query<DestinationRow>(`select ${DESTINATION_COLUMNS} from public.destinations where id = $1`, [id]))).rows[0]!;
    const rec = toDestination(row);
    expect(rec).toMatchObject({ slug: 'yaounde', onMap: true, coordinatesVerified: false, coordinates: { latitude: 3.86667, longitude: 11.51667 } });
    for (const s of SECTIONS) expect(rec.sections[s as keyof typeof rec.sections]).toEqual({ fr: fiche.destination.sections[s].fr, en: fiche.destination.sections[s].en });
  });
});
