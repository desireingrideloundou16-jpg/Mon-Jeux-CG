import { beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from './support/db';

/**
 * Gestion des destinations par le back-office (migration 0009 + règles de la migration 0006
 * telles que l'interface les utilise). Toutes les données sont des données de TEST.
 */
let t: TestDb;
let admin: string;
let moderator: string;
let suspended: string;
let player: string;
let seq = 0;
const n = () => ++seq;
type Json = Record<string, any>;

const one = async <T = Json>(uid: string | null, sql: string, params: unknown[] = []) => (await t.as(uid, () => t.db.query<T>(sql, params))).rows[0]!;
const exec = (uid: string | null, sql: string, params: unknown[] = []) => t.as(uid, () => t.db.query(sql, params));
const rpc = async (uid: string | null, fn: string, args: unknown[] = []) => {
  const ph = args.map((_, i) => `$${i + 1}`).join(', ');
  return (await one<{ r: Json }>(uid, `select public.${fn}(${ph}) as r`, args)).r;
};

async function member(email: string, role: string, status = 'active') {
  const id = await t.createUser(email);
  await t.db.query('insert into public.admin_members (user_id, role, status) values ($1, $2::public.admin_role, $3)', [id, role, status]);
  return id;
}

const newSource = async () => (await one<{ id: string }>(admin, `insert into public.content_sources (kind, title) values ('book', $1) returning id`, [`Source test ${n()}`])).id;
const newDepartment = async (region = 'CE') =>
  (await one<{ id: string }>(admin, `insert into public.departments (region_code, name_fr, name_en) values ($1, $2, $2) returning id`, [region, `Département test ${n()}`])).id;
const newArrondissement = async (dep: string) =>
  (await one<{ id: string }>(admin, `insert into public.arrondissements (department_id, name_fr, name_en) values ($1, $2, $2) returning id`, [dep, `Arrondissement test ${n()}`])).id;
const newLocality = async (region: string, arr: string | null = null) =>
  (await one<{ id: string }>(admin, `insert into public.localities (kind, region_code, arrondissement_id, name_fr, name_en) values ('town', $1, $2, $3, $3) returning id`, [region, arr, `Localité test ${n()}`])).id;

interface D {
  slug?: string;
  region?: string;
  locality?: string | null;
  categories?: string[];
  name_fr?: string | null;
  name_en?: string | null;
  stage?: number | null;
  sort?: number;
}
const newDestination = async (o: D = {}, uid = admin) => {
  const i = n();
  return (
    await one<{ id: string }>(
      uid,
      `insert into public.destinations (slug, region_code, locality_id, categories, name_fr, name_en, summary_fr, summary_en, main_path_stage, sort_order)
       values ($1, $2, $3, $4, $5, $6, 'Résumé de test.', 'Test summary.', $7, $8) returning id`,
      [o.slug ?? `dest-admin-${i}`, o.region ?? 'CE', o.locality ?? null, o.categories ?? ['tourist_site'],
        'name_fr' in o ? o.name_fr : `Destination admin ${i}`, 'name_en' in o ? o.name_en : `Admin destination ${i}`, o.stage ?? null, o.sort ?? 0],
    )
  ).id;
};
const link = (d: string, s: string, topic = 'general') =>
  exec(admin, 'insert into public.destination_sources (destination_id, source_id, topic) values ($1, $2, $3)', [d, s, topic]);
const setStatus = (d: string, status: string, uid = admin) => exec(uid, 'update public.destinations set status = $2 where id = $1', [d, status]);
const search = (uid: string | null, f: Json = {}) =>
  rpc(uid, 'admin_search_destinations', [
    f.query ?? null, f.region ?? null, f.department ?? null, f.arrondissement ?? null, f.locality ?? null,
    f.category ?? null, f.status ?? null, f.stage ?? null, f.limit ?? 25, f.offset ?? 0,
  ]);

let dep: string;
let arr: string;
let loc: string;
let locOther: string;

beforeAll(async () => {
  t = await createTestDb();
  admin = await member('admin.dest@example.test', 'admin');
  moderator = await member('modo.dest@example.test', 'moderator');
  suspended = await member('suspendu.dest@example.test', 'admin', 'suspended');
  player = await t.createUser('joueur.dest@example.test');
  await t.as(player, () => t.db.query(`select public.create_my_profile('Joueur_Dest', 'CE', 'fr', 'dev_starter_a')`));
  dep = await newDepartment('OU');
  arr = await newArrondissement(dep);
  loc = await newLocality('OU', arr);
  locOther = await newLocality('OU');
  // Jeu de recherche : 12 destinations « Zeta » dans l'Ouest.
  for (let i = 0; i < 12; i++) {
    await newDestination({
      slug: `zeta-${i}`, region: 'OU', name_fr: `Zeta lieu ${i}`, name_en: `Zeta place ${i}`,
      locality: i < 3 ? loc : i < 5 ? locOther : null,
      categories: i % 2 ? ['monument', 'heritage_site'] : ['natural_site'],
      stage: i < 4 ? 1 : i < 6 ? 2 : null, sort: i,
    });
  }
});

// =========================================================================================
describe('recherche, filtres et pagination', () => {
  it('par nom français, anglais ou identifiant ; insensible à la casse', async () => {
    expect((await search(admin, { query: 'ZETA LIEU' })).total).toBe(12);
    expect((await search(admin, { query: 'zeta place 11' })).total).toBe(1);
    expect((await search(admin, { query: 'zeta-7' })).items[0]).toMatchObject({ slug: 'zeta-7', region_code: 'OU' });
    expect((await search(admin, { query: '%' })).total).toBe(0);
  });

  it('filtres : région, département, arrondissement, localité, catégorie, statut, étape', async () => {
    const z = { query: 'zeta' };
    expect((await search(admin, { ...z, region: 'OU' })).total).toBe(12);
    expect((await search(admin, { ...z, region: 'CE' })).total).toBe(0);
    expect((await search(admin, { ...z, department: dep })).total).toBe(3);
    expect((await search(admin, { ...z, arrondissement: arr })).total).toBe(3);
    expect((await search(admin, { ...z, locality: locOther })).total).toBe(2);
    expect((await search(admin, { ...z, category: 'monument' })).total).toBe(6);
    expect((await search(admin, { ...z, status: 'draft' })).total).toBe(12);
    expect((await search(admin, { ...z, stage: '1' })).total).toBe(4);
    expect((await search(admin, { ...z, stage: 'any' })).total).toBe(6);
    expect((await search(admin, { ...z, stage: 'none' })).total).toBe(6);
    await expect(search(admin, { stage: 'abc' })).rejects.toThrow('invalid_filter');
    await expect(search(admin, { status: 'deleted' })).rejects.toThrow('invalid_filter');
  });

  it('chaque ligne : nom, région, catégories, statut, étape, localité, compteurs', async () => {
    const item = (await search(admin, { query: 'zeta-1', stage: '1' })).items[0];
    expect(item).toMatchObject({
      slug: 'zeta-1', name_fr: 'Zeta lieu 1', region_code: 'OU', categories: ['monument', 'heritage_site'], status: 'draft',
      main_path_stage: 1, department_id: dep, arrondissement_id: arr, has_coordinates: false, source_count: 0, photo_count: 0,
    });
    expect(item.locality_name_fr).toMatch(/^Localité test/);
  });

  it('pagination : pages disjointes, total exact, ordre région → étape → ordre, taille plafonnée', async () => {
    const p1 = await search(admin, { query: 'zeta', limit: 5 });
    const p3 = await search(admin, { query: 'zeta', limit: 5, offset: 10 });
    expect(p1).toMatchObject({ total: 12, limit: 5, offset: 0 });
    expect(p1.items.map((d: Json) => d.slug)).toEqual(['zeta-0', 'zeta-1', 'zeta-2', 'zeta-3', 'zeta-4']);
    expect(p3.items).toHaveLength(2);
    expect((await search(admin, { limit: 1000 })).limit).toBe(100);
  });
});

// =========================================================================================
describe('création, modification, publication (règles S6 inchangées)', () => {
  it('champs bilingues et sections : enregistrés tels quels ; modification journalisée avec les champs changés', async () => {
    const d = await newDestination();
    await exec(admin, `update public.destinations set history_fr = 'Histoire de test.', history_en = 'Test history.', culture_fr = 'Culture.' where id = $1`, [d]);
    const row = await one(moderator, 'select history_fr, history_en, culture_fr, culture_en from public.destinations where id = $1', [d]);
    expect(row).toEqual({ history_fr: 'Histoire de test.', history_en: 'Test history.', culture_fr: 'Culture.', culture_en: null });
    const log = (await t.db.query<Json>(`select action, actor_id, details from public.audit_logs where target_id = $1 order by id`, [d])).rows;
    expect(log.at(-1)).toMatchObject({ action: 'destinations.update', actor_id: admin, details: { fields: ['culture_fr', 'history_en', 'history_fr'] } });
  });

  it('publication : deux langues, source, coordonnées vérifiées ; jamais de retour au brouillon', async () => {
    const d = await newDestination({ name_en: null });
    await expect(setStatus(d, 'published')).rejects.toThrow('destination_incomplete');
    await exec(admin, `update public.destinations set name_en = 'Named' where id = $1`, [d]);
    await expect(setStatus(d, 'published')).rejects.toThrow('destination_unsourced');
    const s = await newSource();
    await link(d, s);
    await exec(admin, `update public.destinations set latitude = 5.5, longitude = 10.4, coordinates_source_id = $2 where id = $1`, [d, s]);
    await expect(setStatus(d, 'published')).rejects.toThrow('destination_coordinates_unverified');
    await exec(admin, `update public.destinations set coordinates_verified = true where id = $1`, [d]);
    await setStatus(d, 'published');
    await expect(setStatus(d, 'draft')).rejects.toThrow('destination_invalid_status');
    await setStatus(d, 'unpublished');
    const logs = (await t.db.query<Json>(`select details from public.audit_logs where target_id = $1 and details ? 'to' order by id`, [d])).rows;
    expect(logs.map((l) => l.details.to)).toEqual(['published', 'unpublished']);
  });

  it('coordonnées : jamais sans source, hors Cameroun, ni vérifiées sans valeur', async () => {
    const d = await newDestination();
    await expect(exec(admin, `update public.destinations set latitude = 5.5, longitude = 10.4 where id = $1`, [d])).rejects.toThrow('destinations_coordinates_sourced');
    await expect(exec(admin, `update public.destinations set latitude = 48.8, longitude = 2.3, coordinates_source_id = $2 where id = $1`, [d, await newSource()])).rejects.toThrow(
      'destinations_coordinates_bbox',
    );
    await expect(exec(admin, `update public.destinations set coordinates_verified = true where id = $1`, [d])).rejects.toThrow('destinations_verified_needs_coordinates');
  });

  it('photos : téléversée ≠ publiable ; droits vérifiés, textes alternatifs, crédit et licence exigés', async () => {
    const d = await newDestination({ slug: `photo-dest-${n()}` });
    const p = (await one<{ id: string }>(admin, `insert into public.destination_photos (destination_id, storage_path) values ($1, 'destinations/photo-test/a1.webp') returning id`, [d])).id;
    await expect(exec(admin, `update public.destination_photos set status = 'published' where id = $1`, [p])).rejects.toThrow('destination_photos_publishable');
    await exec(admin, `update public.destination_photos set alt_fr = 'Texte', alt_en = 'Text', credit = 'Crédit test', license = 'CC BY 4.0' where id = $1`, [p]);
    await expect(exec(admin, `update public.destination_photos set status = 'published' where id = $1`, [p])).rejects.toThrow('destination_photos_publishable');
    await exec(admin, `update public.destination_photos set rights_verified = true, status = 'published' where id = $1`, [p]);
    const item = (await search(admin, { query: (await one<{ slug: string }>(admin, 'select slug from public.destinations where id = $1', [d])).slug })).items[0];
    expect(item).toMatchObject({ photo_count: 1, photo_unverified_count: 0 });
  });

  it('suppression : brouillon uniquement ; une destination liée à des questions est protégée', async () => {
    const draft = await newDestination();
    await exec(admin, 'delete from public.destinations where id = $1', [draft]);
    expect((await t.db.query('select 1 from public.destinations where id = $1', [draft])).rows).toHaveLength(0);
    const pub = await newDestination();
    await link(pub, await newSource());
    await setStatus(pub, 'published');
    const del = await exec(admin, 'delete from public.destinations where id = $1 returning id', [pub]);
    expect(del.rows).toHaveLength(0); // RLS : aucune ligne supprimée
  });
});

// =========================================================================================
describe('parcours principal', () => {
  it('vue d’ensemble : destinations avec étape, triées par étape puis ordre ; plusieurs par étape (choix libre)', async () => {
    const all = (await rpc(admin, 'admin_main_path_overview')) as unknown as Json[];
    const zeta = all.filter((d) => d.slug.startsWith('zeta-'));
    expect(zeta.map((d) => [d.main_path_stage, d.slug])).toEqual([
      [1, 'zeta-0'], [1, 'zeta-1'], [1, 'zeta-2'], [1, 'zeta-3'], [2, 'zeta-4'], [2, 'zeta-5'],
    ]);
  });

  it('affectation et ordre : modification par un administrateur, journalisée ; étape hors bornes refusée', async () => {
    const d = await newDestination();
    await exec(admin, 'update public.destinations set main_path_stage = 3, sort_order = 20 where id = $1', [d]);
    const log = (await t.db.query<Json>(`select details from public.audit_logs where target_id = $1 order by id desc limit 1`, [d])).rows[0]!;
    expect(log.details.fields).toEqual(['main_path_stage', 'sort_order']);
    await expect(exec(admin, 'update public.destinations set main_path_stage = 0 where id = $1', [d])).rejects.toThrow();
    await exec(moderator, 'update public.destinations set main_path_stage = 9 where id = $1', [d]);
    expect((await one<{ s: number }>(admin, 'select main_path_stage as s from public.destinations where id = $1', [d])).s).toBe(3);
  });
});

// =========================================================================================
describe('utilisation d’une destination', () => {
  it('questions et progression des joueurs comptées', async () => {
    const d = await newDestination();
    await link(d, await newSource());
    await setStatus(d, 'published');
    await exec(player, 'select public.record_destination_discovery($1)', [d]);
    await exec(admin, `insert into public.questions (format, difficulty, category_key, destination_id, prompt_fr) values ('mcq', 'easy', 'geography', $1, 'Question de test ?')`, [d]);
    expect(await rpc(moderator, 'admin_destination_usage', [d])).toEqual({ questions: 1, published_questions: 0, discoveries: 1, completions: 0, attempts: 0 });
    await expect(rpc(admin, 'admin_destination_usage', ['00000000-0000-0000-0000-000000000000'])).rejects.toThrow('destination_not_found');
  });
});

// =========================================================================================
describe('permissions', () => {
  it('modérateur : recherche, parcours et utilisation lisibles ; écriture refusée', async () => {
    expect((await search(moderator, { query: 'zeta' })).total).toBe(12);
    expect(Array.isArray(await rpc(moderator, 'admin_main_path_overview'))).toBe(true);
    await expect(newDestination({}, moderator)).rejects.toThrow('row-level security');
  });

  it('joueur et administrateur suspendu : refus ; visiteur : fonctions inaccessibles', async () => {
    for (const uid of [player, suspended]) {
      await expect(search(uid)).rejects.toThrow('forbidden');
      await expect(rpc(uid, 'admin_main_path_overview')).rejects.toThrow('forbidden');
      await expect(rpc(uid, 'admin_destination_usage', ['00000000-0000-0000-0000-000000000000'])).rejects.toThrow('forbidden');
    }
    await expect(search(null)).rejects.toThrow('permission denied');
    await expect(rpc(null, 'admin_main_path_overview')).rejects.toThrow('permission denied');
  });
});
