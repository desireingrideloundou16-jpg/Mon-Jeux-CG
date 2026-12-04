import { beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from './support/db';

/**
 * Modèle géographique (migration 0006) : hiérarchie administrative, destinations,
 * sources, photos, publication, droits et progression du joueur.
 * Toutes les données ci-dessous sont des données de TEST (aucune destination réelle).
 */
let t: TestDb;
let admin: string;
let moderator: string;
let suspended: string;
let player: string;
let noProfile: string;
let seq = 0;

const one = async <T>(uid: string | null, sql: string, params: unknown[] = []) =>
  (await t.as(uid, () => t.db.query<T>(sql, params))).rows[0]!;
const rows = async <T>(uid: string | null, sql: string, params: unknown[] = []) =>
  (await t.as(uid, () => t.db.query<T>(sql, params))).rows;
const exec = (uid: string | null, sql: string, params: unknown[] = []) => t.as(uid, () => t.db.query(sql, params));
const n = () => ++seq;

async function member(email: string, role: string, status = 'active') {
  const id = await t.createUser(email);
  await t.db.query('insert into public.admin_members (user_id, role, status) values ($1, $2::public.admin_role, $3)', [id, role, status]);
  return id;
}

// --- Fabriques (exécutées en tant qu'administrateur, comme le back-office) -----------------
const newSource = async (title = `Source de test ${n()}`) =>
  (await one<{ id: string }>(admin, `insert into public.content_sources (kind, title, url) values ('official', $1, 'https://example.test/doc') returning id`, [title])).id;
const newDepartment = async (region = 'CE', name = `Département test ${n()}`) =>
  (await one<{ id: string }>(admin, `insert into public.departments (region_code, name_fr, name_en) values ($1, $2, $2) returning id`, [region, name])).id;
const newArrondissement = async (departmentId: string, name = `Arrondissement test ${n()}`) =>
  (await one<{ id: string }>(admin, `insert into public.arrondissements (department_id, name_fr, name_en) values ($1, $2, $2) returning id`, [departmentId, name])).id;
const newLocality = async (o: { region?: string; department?: string | null; arrondissement?: string | null; name?: string } = {}) =>
  (
    await one<{ id: string }>(
      admin,
      `insert into public.localities (kind, region_code, department_id, arrondissement_id, name_fr, name_en)
       values ('town', $1, $2, $3, $4, $4) returning id`,
      [o.region ?? 'CE', o.department ?? null, o.arrondissement ?? null, o.name ?? `Localité test ${n()}`],
    )
  ).id;

interface DestInput {
  slug?: string;
  region?: string;
  locality?: string | null;
  categories?: string[];
  name_fr?: string | null;
  name_en?: string | null;
  summary_fr?: string | null;
  summary_en?: string | null;
  lat?: number | null;
  lng?: number | null;
  coordSource?: string | null;
  verified?: boolean;
  stage?: number | null;
}
const newDestination = async (o: DestInput = {}, uid = admin) => {
  const i = n();
  return (
    await one<{ id: string; slug: string }>(
      uid,
      `insert into public.destinations (slug, region_code, locality_id, categories, name_fr, name_en, summary_fr, summary_en,
         latitude, longitude, coordinates_source_id, coordinates_verified, main_path_stage)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) returning id, slug`,
      [
        o.slug ?? `destination-test-${i}`,
        o.region ?? 'CE',
        o.locality ?? null,
        o.categories ?? ['tourist_site'],
        'name_fr' in o ? o.name_fr : `Destination test ${i}`,
        'name_en' in o ? o.name_en : `Test destination ${i}`,
        'summary_fr' in o ? o.summary_fr : 'Résumé de test.',
        'summary_en' in o ? o.summary_en : 'Test summary.',
        o.lat ?? null,
        o.lng ?? null,
        o.coordSource ?? null,
        o.verified ?? false,
        o.stage ?? null,
      ],
    )
  ).id;
};
const link = (destinationId: string, sourceId: string, topic = 'general') =>
  exec(admin, 'insert into public.destination_sources (destination_id, source_id, topic) values ($1, $2, $3)', [destinationId, sourceId, topic]);
const setStatus = (destinationId: string, status: string, uid = admin) =>
  exec(uid, 'update public.destinations set status = $2 where id = $1', [destinationId, status]);
/** Destination complète, sourcée et publiée. */
async function publishedDestination(o: DestInput = {}) {
  const id = await newDestination(o);
  await link(id, await newSource());
  await setStatus(id, 'published');
  return id;
}
const visibleDestinations = async (uid: string | null) =>
  (await rows<{ id: string }>(uid, 'select id from public.destinations')).map((r) => r.id);
const status = async (id: string) => (await t.db.query<{ status: string }>('select status from public.destinations where id = $1', [id])).rows[0]?.status;
const audit = (targetId: string) =>
  t.db
    .query<{ action: string; actor_id: string; details: Record<string, unknown> }>(
      'select action, actor_id, details from public.audit_logs where target_id = $1 order by id',
      [targetId],
    )
    .then((r) => r.rows);

beforeAll(async () => {
  t = await createTestDb();
  admin = await member('admin.geo@example.test', 'admin');
  moderator = await member('modo.geo@example.test', 'moderator');
  suspended = await member('suspendu.geo@example.test', 'super_admin', 'suspended');
  player = await t.createUser('joueur.geo@example.test');
  noProfile = await t.createUser('sansprofil.geo@example.test');
  await t.as(player, () => t.db.query(`select public.create_my_profile('Voyageur_1', 'CE', 'fr', 'dev_starter_a')`));
});

describe('régions (référence existante)', () => {
  it('les 10 régions restent présentes, avec leurs noms bilingues', async () => {
    const r = await rows<{ code: string; name_fr: string; name_en: string }>(null, 'select code, name_fr, name_en from public.regions order by code');
    expect(r).toHaveLength(10);
    expect(r.every((x) => x.name_fr && x.name_en)).toBe(true);
  });

  it('un administrateur modifie la présentation par admin_update_region ; c’est journalisé', async () => {
    const before = await one<{ name_fr: string; name_en: string }>(null, `select name_fr, name_en from public.regions where code = 'LT'`);
    await exec(admin, 'select public.admin_update_region($1, $2, $3, $4, $5, $6, null, null)', [
      'LT', before.name_fr, before.name_en, '  Présentation de test.  ', 'Test overview.', 4,
    ]);
    const r = await one<{ summary_fr: string; sort_order: number }>(null, `select summary_fr, sort_order from public.regions where code = 'LT'`);
    expect(r).toEqual({ summary_fr: 'Présentation de test.', sort_order: 4 });
    const log = await audit('LT');
    expect(log.at(-1)).toMatchObject({ action: 'regions.update', actor_id: admin });
    expect(log.at(-1)!.details.fields).toEqual(expect.arrayContaining(['summary_fr', 'summary_en', 'sort_order']));
  });

  it('refus : joueur, modérateur, admin suspendu, visiteur ; région inconnue ; nom vide', async () => {
    const call = (uid: string | null, code = 'LT', name = 'Littoral') =>
      exec(uid, 'select public.admin_update_region($1, $2, $3, null, null, 0, null, null)', [code, name, 'Littoral']);
    await expect(call(player)).rejects.toThrow('forbidden');
    await expect(call(moderator)).rejects.toThrow('forbidden');
    await expect(call(suspended)).rejects.toThrow('forbidden');
    await expect(call(null)).rejects.toThrow('permission denied');
    await expect(call(admin, 'ZZ')).rejects.toThrow('region_not_found');
    await expect(call(admin, 'LT', '   ')).rejects.toThrow('geo_invalid_name');
  });

  it('un contour sans source est refusé ; le code est immuable', async () => {
    await expect(
      exec(admin, `select public.admin_update_region('LT', 'Littoral', 'Littoral', null, null, 0, '{"type":"Polygon","coordinates":[]}', null)`),
    ).rejects.toThrow('regions_boundary_sourced');
    await expect(
      exec(admin, `select public.admin_update_region('LT', 'Littoral', 'Littoral', null, null, 0, '{"type":"Point"}', $1)`, [await newSource()]),
    ).rejects.toThrow('check constraint');
    await expect(t.db.query(`update public.regions set code = 'LX' where code = 'LT'`)).rejects.toThrow('region_code_immutable');
  });
});

describe('hiérarchie administrative', () => {
  it('région → département → arrondissement → localité ; le département est déduit de l’arrondissement', async () => {
    const dep = await newDepartment('CE');
    const arr = await newArrondissement(dep);
    const loc = await newLocality({ region: 'CE', arrondissement: arr });
    const r = await one<{ department_id: string }>(null, 'select department_id from public.localities where id = $1', [loc]);
    expect(r.department_id).toBe(dep);
  });

  it('incohérences refusées : arrondissement d’un autre département, département d’une autre région', async () => {
    const depCE = await newDepartment('CE');
    const depOU = await newDepartment('OU');
    const arrOU = await newArrondissement(depOU);
    await expect(newLocality({ region: 'CE', department: depCE, arrondissement: arrOU })).rejects.toThrow('geo_hierarchy_mismatch');
    await expect(newLocality({ region: 'CE', department: depOU })).rejects.toThrow('geo_hierarchy_mismatch');
    await expect(newDepartment('XX')).rejects.toThrow('foreign key');
  });

  it('noms uniques par parent (sans tenir compte de la casse), mais permis ailleurs', async () => {
    const dep = await newDepartment('NO');
    await newArrondissement(dep, 'Arrondissement Double');
    await expect(newArrondissement(dep, 'arrondissement double')).rejects.toThrow('duplicate key');
    await newArrondissement(await newDepartment('NO'), 'Arrondissement Double');
  });

  it('chef-lieu : uniquement une localité du département', async () => {
    const dep = await newDepartment('AD');
    const inside = await newLocality({ region: 'AD', department: dep });
    const outside = await newLocality({ region: 'AD' });
    await exec(admin, 'update public.departments set seat_locality_id = $2 where id = $1', [dep, inside]);
    await expect(exec(admin, 'update public.departments set seat_locality_id = $2 where id = $1', [dep, outside])).rejects.toThrow(
      'geo_hierarchy_mismatch',
    );
  });

  it('un parent qui a des localités ne change plus de rattachement ; suppression bloquée', async () => {
    const dep = await newDepartment('ES');
    const arr = await newArrondissement(dep);
    await newLocality({ region: 'ES', arrondissement: arr });
    await expect(exec(admin, `update public.departments set region_code = 'SU' where id = $1`, [dep])).rejects.toThrow('geo_hierarchy_locked');
    await expect(exec(admin, 'update public.arrondissements set department_id = $2 where id = $1', [arr, await newDepartment('ES')])).rejects.toThrow(
      'geo_hierarchy_locked',
    );
    await expect(exec(admin, 'delete from public.departments where id = $1', [dep])).rejects.toThrow('foreign key');
  });

  it('une localité liée à une destination ne change pas de région', async () => {
    const loc = await newLocality({ region: 'SW' });
    await newDestination({ region: 'SW', locality: loc });
    await expect(exec(admin, `update public.localities set region_code = 'NW' where id = $1`, [loc])).rejects.toThrow('geo_hierarchy_locked');
  });

  it('coordonnées de localité : par paire, au Cameroun, sourcées', async () => {
    const ins = (lat: number | null, lng: number | null, src: string | null) =>
      exec(
        admin,
        `insert into public.localities (kind, region_code, name_fr, name_en, latitude, longitude, coordinates_source_id)
         values ('village', 'CE', $1, $1, $2, $3, $4)`,
        [`Village test ${n()}`, lat, lng, src],
      );
    const src = await newSource();
    await expect(ins(3.9, null, src)).rejects.toThrow('localities_coordinates_pair');
    await expect(ins(48.85, 2.35, src)).rejects.toThrow('localities_coordinates_bbox');
    await expect(ins(11.5, 3.9, src)).rejects.toThrow('localities_coordinates_bbox'); // latitude et longitude inversées
    await expect(ins(3.9, 11.5, null)).rejects.toThrow('localities_coordinates_sourced');
    await ins(3.9, 11.5, src);
  });
});

describe('destinations : données invalides ou incomplètes', () => {
  it('slug : format, longueur, unicité', async () => {
    for (const slug of ['Avec-Majuscule', 'espace interdit', '-tiret', 'ab', 'a'.repeat(61), 'accentué']) {
      await expect(newDestination({ slug })).rejects.toThrow('check constraint');
    }
    await newDestination({ slug: 'slug-unique-test' });
    await expect(newDestination({ slug: 'slug-unique-test' })).rejects.toThrow('duplicate key');
  });

  it('catégories : 1 à 4, dans la liste fermée', async () => {
    await expect(newDestination({ categories: [] })).rejects.toThrow('check constraint');
    await expect(newDestination({ categories: ['casino'] })).rejects.toThrow('check constraint');
    await expect(newDestination({ categories: ['city', 'monument', 'natural_site', 'cultural_site', 'heritage_site'] })).rejects.toThrow(
      'check constraint',
    );
    await newDestination({ categories: ['historical_site', 'heritage_site'] });
  });

  it('au moins un nom ; textes vides, trop longs ou avec caractères de contrôle refusés', async () => {
    await expect(newDestination({ name_fr: null, name_en: null })).rejects.toThrow('destinations_named');
    await expect(newDestination({ name_fr: '   ' })).rejects.toThrow('check constraint');
    await expect(newDestination({ name_fr: 'x'.repeat(81) })).rejects.toThrow('check constraint');
    await expect(newDestination({ summary_en: 'abc\u0000def'.replace('\u0000', '\u0007') })).rejects.toThrow('check constraint');
    // Un brouillon peut n'avoir qu'une langue : il se complète avant publication.
    await newDestination({ name_en: null, summary_en: null });
  });

  it('coordonnées : jamais sans source, hors Cameroun, ou « vérifiées » sans valeur', async () => {
    const src = await newSource();
    await expect(newDestination({ lat: 4.05, lng: null })).rejects.toThrow('destinations_coordinates_pair');
    await expect(newDestination({ lat: 4.05, lng: 9.7 })).rejects.toThrow('destinations_coordinates_sourced');
    await expect(newDestination({ lat: -4.05, lng: 9.7, coordSource: src })).rejects.toThrow('destinations_coordinates_bbox');
    await expect(newDestination({ verified: true })).rejects.toThrow('destinations_verified_needs_coordinates');
    await newDestination({ lat: 4.05, lng: 9.7, coordSource: src });
  });

  it('région inconnue ; localité d’une autre région refusée, même en brouillon', async () => {
    await expect(newDestination({ region: 'ZZ' })).rejects.toThrow('foreign key');
    const loc = await newLocality({ region: 'OU' });
    await expect(newDestination({ region: 'CE', locality: loc })).rejects.toThrow('geo_hierarchy_mismatch');
    const d = await newDestination({ region: 'OU', locality: loc });
    await expect(exec(admin, `update public.destinations set region_code = 'CE' where id = $1`, [d])).rejects.toThrow('geo_hierarchy_mismatch');
  });

  it('parcours principal : étape 1 à 999 ou hors parcours', async () => {
    await expect(newDestination({ stage: 0 })).rejects.toThrow('check constraint');
    await newDestination({ stage: 1 });
    await newDestination({ stage: null });
  });
});

describe('publication et dépublication', () => {
  it('publier exige les deux langues (nom et résumé)', async () => {
    const d = await newDestination({ summary_en: null });
    await link(d, await newSource());
    await expect(setStatus(d, 'published')).rejects.toThrow('destination_incomplete');
    await exec(admin, `update public.destinations set summary_en = 'Test summary.' where id = $1`, [d]);
    await setStatus(d, 'published');
    expect(await status(d)).toBe('published');
  });

  it('publier exige au moins une source', async () => {
    const d = await newDestination();
    await expect(setStatus(d, 'published')).rejects.toThrow('destination_unsourced');
    // Création directe à l'état publié : impossible (pas encore de source liée).
    await expect(
      exec(admin, `insert into public.destinations (slug, region_code, categories, name_fr, name_en, summary_fr, summary_en, status)
                   values ('publie-direct', 'CE', '{city}', 'A', 'A', 'B', 'B', 'published')`),
    ).rejects.toThrow('destination_unsourced');
  });

  it('des coordonnées présentes doivent être vérifiées pour publier', async () => {
    const src = await newSource();
    const d = await newDestination({ lat: 5.47, lng: 10.42, coordSource: src });
    await link(d, src, 'coordinates');
    await expect(setStatus(d, 'published')).rejects.toThrow('destination_coordinates_unverified');
    await exec(admin, 'update public.destinations set coordinates_verified = true where id = $1', [d]);
    await setStatus(d, 'published');
  });

  it('published_at est fixé à la publication et conservé lors des modifications suivantes', async () => {
    const d = await publishedDestination();
    const first = await one<{ published_at: Date }>(admin, 'select published_at from public.destinations where id = $1', [d]);
    expect(first.published_at).toBeInstanceOf(Date);
    await exec(admin, `update public.destinations set summary_fr = 'Résumé révisé.' where id = $1`, [d]);
    const after = await one<{ published_at: Date }>(admin, 'select published_at from public.destinations where id = $1', [d]);
    expect(after.published_at.getTime()).toBe(first.published_at.getTime());
  });

  it('une destination publiée ne peut pas devenir incomplète', async () => {
    const d = await publishedDestination();
    await expect(exec(admin, 'update public.destinations set name_en = null where id = $1', [d])).rejects.toThrow('destination_incomplete');
  });

  it('dépublier, republier ; jamais de retour au brouillon', async () => {
    const d = await publishedDestination();
    await setStatus(d, 'unpublished');
    expect(await visibleDestinations(null)).not.toContain(d);
    await expect(setStatus(d, 'draft')).rejects.toThrow('destination_invalid_status');
    await setStatus(d, 'published');
    expect(await visibleDestinations(null)).toContain(d);
  });

  it('une destination publiée garde au moins une source', async () => {
    const d = await newDestination();
    const [s1, s2] = [await newSource(), await newSource()];
    await link(d, s1);
    await link(d, s2, 'history');
    await setStatus(d, 'published');
    await exec(admin, 'delete from public.destination_sources where destination_id = $1 and source_id = $2', [d, s2]);
    await expect(exec(admin, 'delete from public.destination_sources where destination_id = $1', [d])).rejects.toThrow('destination_unsourced');
  });

  it('suppression : seulement un brouillon ; une source citée ne peut pas être supprimée', async () => {
    const draft = await newDestination();
    const src = await newSource();
    await link(draft, src);
    await expect(exec(admin, 'delete from public.content_sources where id = $1', [src])).rejects.toThrow('foreign key');
    await exec(admin, 'delete from public.destinations where id = $1', [draft]);
    expect(await status(draft)).toBeUndefined();

    const pub = await publishedDestination();
    const res = await exec(admin, 'delete from public.destinations where id = $1', [pub]);
    expect(res.affectedRows).toBe(0);
    await setStatus(pub, 'unpublished');
    expect((await exec(admin, 'delete from public.destinations where id = $1', [pub])).affectedRows).toBe(0);
    expect(await status(pub)).toBe('unpublished');
  });

  it('statut inconnu refusé', async () => {
    const d = await newDestination();
    await expect(setStatus(d, 'archived')).rejects.toThrow('check constraint');
  });
});

describe('photos', () => {
  const addPhoto = (destinationId: string, o: Record<string, unknown> = {}) =>
    exec(
      admin,
      `insert into public.destination_photos (destination_id, storage_path, alt_fr, alt_en, credit, license, rights_verified, is_cover, status)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9) returning id`,
      [
        destinationId,
        o.path ?? `destinations/test-${n()}/photo-1.webp`,
        'alt_fr' in o ? o.alt_fr : 'Texte alternatif',
        'alt_en' in o ? o.alt_en : 'Alt text',
        'credit' in o ? o.credit : 'Crédit de test',
        'license' in o ? o.license : 'CC BY 4.0',
        o.rights ?? true,
        o.cover ?? false,
        o.status ?? 'draft',
      ],
    ).then((r) => (r.rows[0] as { id: string }).id);

  it('chemin de stockage contrôlé (jamais d’URL externe)', async () => {
    const d = await newDestination();
    for (const path of ['https://exemple.test/a.webp', 'destinations/../secret.webp', 'avatars/x/a.webp', 'destinations/abc/photo.gif']) {
      await expect(addPhoto(d, { path })).rejects.toThrow('check constraint');
    }
  });

  it('publication : droits vérifiés, textes alternatifs bilingues, crédit et licence', async () => {
    const d = await newDestination();
    await expect(addPhoto(d, { status: 'published', rights: false })).rejects.toThrow('destination_photos_publishable');
    await expect(addPhoto(d, { status: 'published', alt_en: null })).rejects.toThrow('destination_photos_publishable');
    await expect(addPhoto(d, { status: 'published', credit: null })).rejects.toThrow('destination_photos_publishable');
    await expect(addPhoto(d, { status: 'published', license: null })).rejects.toThrow('destination_photos_publishable');
    await addPhoto(d, { status: 'published' });
    // Brouillon incomplet : permis.
    await addPhoto(d, { rights: false, alt_fr: null, alt_en: null, credit: null, license: null });
  });

  it('une seule photo de couverture par destination', async () => {
    const d = await newDestination();
    await addPhoto(d, { cover: true });
    await expect(addPhoto(d, { cover: true })).rejects.toThrow('duplicate key');
  });

  it('visible du public seulement si la photo ET la destination sont publiées', async () => {
    const d = await newDestination();
    await link(d, await newSource());
    const pub = await addPhoto(d, { status: 'published' });
    const draft = await addPhoto(d);
    const seen = async (uid: string | null) =>
      (await rows<{ id: string }>(uid, 'select id from public.destination_photos where destination_id = $1', [d])).map((r) => r.id);
    expect(await seen(null)).toEqual([]);
    await setStatus(d, 'published');
    expect(await seen(null)).toEqual([pub]);
    expect(await seen(player)).toEqual([pub]);
    expect((await seen(moderator)).sort()).toEqual([pub, draft].sort());
  });
});

describe('droits', () => {
  it('lecture : visiteurs et joueurs voient le publié ; modérateurs et admins voient tout', async () => {
    const draft = await newDestination();
    const pub = await publishedDestination();
    for (const uid of [null, player, suspended]) {
      const v = await visibleDestinations(uid);
      expect(v).toContain(pub);
      expect(v).not.toContain(draft);
    }
    for (const uid of [moderator, admin]) expect(await visibleDestinations(uid)).toEqual(expect.arrayContaining([pub, draft]));
  });

  it('écriture refusée : joueur, modérateur (lecture seule), admin suspendu, visiteur', async () => {
    for (const uid of [player, moderator, suspended]) {
      await expect(newDestination({}, uid)).rejects.toThrow('row-level security');
      await expect(exec(uid, `insert into public.content_sources (kind, title) values ('book', 'X')`)).rejects.toThrow('row-level security');
      await expect(exec(uid, `insert into public.departments (region_code, name_fr, name_en) values ('CE', 'X', 'X')`)).rejects.toThrow(
        'row-level security',
      );
    }
    await expect(newDestination({}, null as unknown as string)).rejects.toThrow('permission denied');
  });

  it('modification et dépublication refusées hors admin (aucune ligne touchée)', async () => {
    const d = await publishedDestination();
    for (const uid of [player, moderator, suspended]) {
      const r = await exec(uid, `update public.destinations set status = 'unpublished' where id = $1`, [d]);
      expect(r.affectedRows).toBe(0);
      expect((await exec(uid, 'delete from public.destination_sources where destination_id = $1', [d])).affectedRows).toBe(0);
    }
    expect(await status(d)).toBe('published');
  });

  it('colonnes internes illisibles par les clients (auteurs, notes des sources)', async () => {
    for (const uid of [null, player, admin]) {
      await expect(exec(uid, 'select created_by from public.destinations')).rejects.toThrow('permission denied');
      await expect(exec(uid, 'select notes from public.content_sources')).rejects.toThrow('permission denied');
      await expect(exec(uid, 'select updated_by from public.localities')).rejects.toThrow('permission denied');
    }
  });

  it('auteur et dates fixés par la base (valeurs du client ignorées)', async () => {
    const d = await newDestination();
    await exec(admin, `update public.destinations set summary_fr = 'Modifié.' where id = $1`, [d]);
    const r = await t.db.query<{ created_by: string; updated_by: string }>('select created_by, updated_by from public.destinations where id = $1', [d]);
    expect(r.rows[0]).toEqual({ created_by: admin, updated_by: admin });
    // Tentative d'usurpation : la valeur fournie est remplacée par la base.
    await exec(admin, 'update public.destinations set created_by = $2, updated_by = $2 where id = $1', [d, player]);
    const again = await t.db.query<{ created_by: string; updated_by: string }>('select created_by, updated_by from public.destinations where id = $1', [d]);
    expect(again.rows[0]).toEqual({ created_by: admin, updated_by: admin });
  });

  it('sources : visibles du public seulement si elles appuient un contenu publié', async () => {
    const hidden = await newSource('Source non publiée');
    const d = await newDestination();
    await link(d, hidden);
    const titles = async (uid: string | null) => (await rows<{ id: string }>(uid, 'select id from public.content_sources')).map((r) => r.id);
    expect(await titles(null)).not.toContain(hidden);
    expect(await titles(player)).not.toContain(hidden);
    expect(await titles(moderator)).toContain(hidden);
    await setStatus(d, 'published');
    expect(await titles(null)).toContain(hidden);
  });

  it('URL de source : https uniquement', async () => {
    for (const url of ['javascript:alert(1)', 'http://exemple.test', 'data:text/html,x', 'https://a b']) {
      await expect(exec(admin, `insert into public.content_sources (kind, title, url) values ('website', 'T', $1)`, [url])).rejects.toThrow(
        'check constraint',
      );
    }
  });

  it('hiérarchie administrative lisible par tous, sans écriture', async () => {
    const dep = await newDepartment('SU');
    expect((await rows(null, 'select id from public.departments where id = $1', [dep])).length).toBe(1);
    expect((await exec(player, `update public.departments set name_fr = 'X' where id = $1`, [dep])).affectedRows).toBe(0);
  });
});

describe('journal d’audit', () => {
  it('création, modification (champs changés) et changement de statut, avec l’auteur', async () => {
    const d = await newDestination();
    await link(d, await newSource());
    await exec(admin, `update public.destinations set summary_fr = 'Autre résumé.', sort_order = 3 where id = $1`, [d]);
    await setStatus(d, 'published');
    const log = await audit(d);
    expect(log.map((l) => l.action)).toEqual(['destinations.insert', 'destinations.update', 'destinations.update']);
    expect(log.every((l) => l.actor_id === admin)).toBe(true);
    expect(log[1]!.details.fields).toEqual(['sort_order', 'summary_fr']);
    expect(log[2]!.details).toMatchObject({ from: 'draft', to: 'published' });
  });

  it('le lien avec une source est journalisé', async () => {
    const d = await newDestination();
    const s = await newSource();
    await link(d, s, 'history');
    expect((await audit(`${d}:${s}:history`))[0]).toMatchObject({ action: 'destination_sources.insert', actor_id: admin });
  });
});

describe('progression du joueur', () => {
  it('découverte d’une destination publiée : enregistrée une seule fois (idempotent)', async () => {
    const d = await publishedDestination();
    const a = await one<{ discovered_at: Date; completed_at: Date | null }>(player, 'select * from public.record_destination_discovery($1)', [d]);
    const b = await one<{ discovered_at: Date }>(player, 'select * from public.record_destination_discovery($1)', [d]);
    expect(a.completed_at).toBeNull();
    expect(b.discovered_at.getTime()).toBe(a.discovered_at.getTime());
    expect(await rows(player, 'select destination_id from public.player_destination_progress')).toHaveLength(1);
  });

  it('refus : brouillon, dépubliée, inconnue, sans profil, visiteur', async () => {
    const draft = await newDestination();
    const off = await publishedDestination();
    await setStatus(off, 'unpublished');
    const call = (uid: string | null, id: string) => exec(uid, 'select public.record_destination_discovery($1)', [id]);
    await expect(call(player, draft)).rejects.toThrow('destination_not_available');
    await expect(call(player, off)).rejects.toThrow('destination_not_available');
    await expect(call(player, '00000000-0000-0000-0000-000000000000')).rejects.toThrow('destination_not_available');
    await expect(call(noProfile, await publishedDestination())).rejects.toThrow('profile_not_found');
    await expect(call(null, draft)).rejects.toThrow('permission denied');
  });

  it('aucune écriture directe ; chacun ne lit que sa progression', async () => {
    const d = await publishedDestination();
    await expect(
      exec(player, 'insert into public.player_destination_progress (player_id, destination_id, completed_at) values ($1, $2, now())', [player, d]),
    ).rejects.toThrow('permission denied');
    await expect(exec(player, 'update public.player_destination_progress set best_score = 100')).rejects.toThrow('permission denied');
    expect(await rows(moderator, 'select * from public.player_destination_progress')).toEqual([]);
    await expect(exec(null, 'select * from public.player_destination_progress')).rejects.toThrow('permission denied');
  });

  it('une destination déjà découverte ne peut pas être supprimée', async () => {
    const d = await publishedDestination();
    await exec(player, 'select public.record_destination_discovery($1)', [d]);
    await setStatus(d, 'unpublished');
    // Ni suppression (politique : brouillon seulement), ni perte de la progression.
    expect((await exec(admin, 'delete from public.destinations where id = $1', [d])).affectedRows).toBe(0);
    expect(await rows(player, 'select 1 from public.player_destination_progress where destination_id = $1', [d])).toHaveLength(1);
  });
});
