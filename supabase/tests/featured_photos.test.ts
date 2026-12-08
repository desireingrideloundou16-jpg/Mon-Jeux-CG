import { beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from './support/db';

/**
 * Migration 0023 : photographies mises en avant. Données de TEST uniquement (aucune photo réelle).
 * Une photo n'est servie que publiée, droits vérifiés, destination publiée ; l'affectation d'une
 * photo aux droits non vérifiés est refusée ; seuls les administrateurs remplacent les photos.
 */
let t: TestDb;
let admin: string;
let moderator: string;
let player: string;
type Json = Record<string, any>;
const one = async <T = Json>(uid: string | null, sql: string, params: unknown[] = []) => (await t.as(uid, () => t.db.query<T>(sql, params))).rows[0]!;
const rpc = async (uid: string | null, fn: string, args: unknown[] = []) => {
  const ph = args.map((_, i) => `$${i + 1}`).join(', ');
  return (await one<{ r: any }>(uid, `select public.${fn}(${ph}) as r`, args)).r;
};
const err = (p: Promise<unknown>) => p.then(() => 'ok', (e: Error) => e.message);
let seq = 0;

async function member(email: string, role: string) {
  const id = await t.createUser(email);
  await t.db.query(`insert into public.admin_members (user_id, role, status) values ($1, $2::public.admin_role, 'active')`, [id, role]);
  return id;
}
async function destination(published: boolean) {
  const i = ++seq;
  const { id } = await one<{ id: string }>(
    admin,
    `insert into public.destinations (slug, region_code, categories, name_fr, name_en, summary_fr, summary_en)
     values ($1, 'CE', '{tourist_site}', $2, $2, 'Résumé de test.', 'Test summary.') returning id`,
    [`destination-photo-test-${i}`, `Destination photo test ${i}`],
  );
  const src = await one<{ id: string }>(admin, `insert into public.content_sources (kind, title, url) values ('official', $1, 'https://example.test/doc') returning id`, [`Source ${i}`]);
  await t.as(admin, () => t.db.query(`insert into public.destination_sources (destination_id, source_id, topic) values ($1, $2, 'general')`, [id, src.id]));
  if (published) await t.as(admin, () => t.db.query(`update public.destinations set status = 'published' where id = $1`, [id]));
  return id;
}
async function photo(destinationId: string, o: { verified: boolean; published: boolean }) {
  const i = ++seq;
  const { id } = await one<{ id: string }>(
    admin,
    `insert into public.destination_photos (destination_id, storage_path, alt_fr, alt_en, credit, license, rights_verified)
     values ($1, $2, 'Texte alternatif', 'Alt text', 'Auteur de test', 'CC BY 4.0', $3) returning id`,
    [destinationId, `destinations/photo-test-${i}/image-${i}.webp`, o.verified],
  );
  if (o.published) await t.as(admin, () => t.db.query(`update public.destination_photos set status = 'published' where id = $1`, [id]));
  return id;
}

beforeAll(async () => {
  t = await createTestDb();
  admin = await member('admin.featured@example.test', 'admin');
  moderator = await member('modo.featured@example.test', 'moderator');
  player = await t.createUser('joueur.featured@example.test');
}, 60_000);

describe('photos mises en avant', () => {
  it('seuls les administrateurs affectent ; droits non vérifiés refusés ; emplacement contrôlé', async () => {
    const d = await destination(true);
    const unverified = await photo(d, { verified: false, published: false });
    const ok = await photo(d, { verified: true, published: true });
    expect(await err(rpc(moderator, 'admin_featured_set', ['home', [ok]]))).toContain('forbidden');
    expect(await err(rpc(player, 'admin_featured_set', ['home', [ok]]))).toContain('forbidden');
    expect(await err(rpc(admin, 'admin_featured_set', ['home', [unverified]]))).toContain('photo_rights_unverified');
    expect(await err(rpc(admin, 'admin_featured_set', ['accueil', [ok]]))).toContain('invalid_slot');
    const set = await rpc(admin, 'admin_featured_set', ['home', [ok]]);
    expect(set).toHaveLength(1);
    expect(set[0].served).toBe(true);
  });

  it('servies aux joueurs et visiteurs avec crédit, licence, textes alternatifs et lieu', async () => {
    const list = await rpc(null, 'featured_photos', ['home']);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ credit: 'Auteur de test', license: 'CC BY 4.0', alt_fr: 'Texte alternatif', alt_en: 'Alt text' });
    expect(list[0].destination.region).toBe('CE');
    expect(await rpc(player, 'featured_photos', ['home'])).toHaveLength(1);
    // Lecture directe de la table refusée aux joueurs.
    const direct = await t.as(player, () => t.db.query('select * from public.featured_photos')).then((r) => r.rows.length, () => -1);
    expect(direct).toBeLessThanOrEqual(0);
  });

  it('photo dépubliée ou destination non publiée : plus servie, motif visible au back-office', async () => {
    const draftDest = await destination(false);
    const p = await photo(draftDest, { verified: true, published: false });
    await rpc(admin, 'admin_featured_set', ['loading', [p]]);
    expect(await rpc(null, 'featured_photos', ['loading'])).toEqual([]);
    const state = (await rpc(moderator, 'admin_featured_photos')).filter((x: Json) => x.slot === 'loading');
    expect(state[0]).toMatchObject({ served: false, reason: 'photo_unpublished' });
    // Candidats : seules les photos publiables sont proposées au choix.
    const candidates = await rpc(moderator, 'admin_featured_candidates');
    expect(candidates.some((c: Json) => c.photo_id === p)).toBe(false);
    expect(candidates.length).toBeGreaterThanOrEqual(1);
    expect(await err(rpc(player, 'admin_featured_candidates'))).toContain('forbidden');
    // Remplacement : liste vide = emplacement vidé.
    expect(await rpc(admin, 'admin_featured_set', ['loading', []])).toEqual([]);
  });
});
