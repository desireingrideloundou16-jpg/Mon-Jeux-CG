import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import { exportData, importData, integrityProblems, verifyRestore } from '../../scripts/backup/logical-backup.mjs';
import { createTestDb, type TestDb } from './support/db';

/**
 * Test de restauration reproductible : base « source » avec de vraies opérations du jeu
 * (comptes, profils, destinations, sources, récompenses, inventaire, administrateurs),
 * sauvegarde logique, base NEUVE reconstruite par les migrations, restauration, contrôles.
 */
const migrations = readdirSync(join(fileURLToPath(new URL('.', import.meta.url)), '..', 'migrations')).filter((f) => f.endsWith('.sql')).sort();
type Json = Record<string, any>;
let src: TestDb;
let dst: TestDb;
let player: string;
let admin: string;
let backup: Awaited<ReturnType<typeof exportData>>;
const rpc = async (t: TestDb, uid: string, fn: string) => ((await t.as(uid, () => t.db.query<{ r: Json }>(`select public.${fn}() as r`))).rows[0]!).r;

beforeAll(async () => {
  src = await createTestDb();
  admin = await src.createUser('backup-admin@example.test');
  await src.db.query(`insert into public.admin_members (user_id, role, status) values ($1, 'admin', 'active')`, [admin]);
  player = await src.createUser('backup-player@example.test');
  await src.as(player, () => src.db.query(`select public.create_my_profile('Sauvegarde_1', 'LT', 'fr')`));
  const other = await src.createUser('backup-other@example.test', false);
  void other;
  const { id: dest } = (await src.as(admin, () => src.db.query<{ id: string }>(
    `insert into public.destinations (slug, region_code, categories, name_fr, name_en, summary_fr, summary_en)
     values ('sauvegarde-test', 'LT', '{tourist_site}', 'Destination sauvegarde', 'Backup destination', 'Résumé.', 'Summary.') returning id`))).rows[0]!;
  const { id: source } = (await src.as(admin, () => src.db.query<{ id: string }>(
    `insert into public.content_sources (kind, title, url) values ('official', 'Source sauvegarde', 'https://example.test/s') returning id`))).rows[0]!;
  await src.as(admin, () => src.db.query(`insert into public.destination_sources (destination_id, source_id, topic) values ($1, $2, 'general')`, [dest, source]));
  await src.db.query(`select public._grant($1, 40, 25, '{"hint": 2}', 'mission_reward', 'test', 'b1', 'test:backup-1')`, [player]);
  await src.as(player, () => src.db.query(`select public.activity_ping()`));
  backup = await exportData(src.db, { migrations });

  dst = await createTestDb();
  await importData(dst.db, JSON.parse(JSON.stringify(backup)));
}, 180_000);

describe('sauvegarde et restauration', () => {
  it('le manifeste décrit la version du schéma et chaque table (nombre de lignes, empreinte)', () => {
    expect(backup.manifest.migrations).toEqual(migrations);
    expect(backup.manifest.tables['public.profiles']!.rows).toBe(1);
    expect(backup.manifest.tables['auth.users']!.rows).toBe(3);
    expect(backup.manifest.tables['public.reward_ledger']!.sha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it('restauration identique : toutes les empreintes concordent, aucune référence orpheline', async () => {
    expect(await verifyRestore(dst.db, backup.manifest)).toEqual([]);
  });

  it('après restauration, le joueur retrouve sa progression et la RLS s’applique toujours', async () => {
    const { server_now: _a, ...restored } = await rpc(dst, player, 'get_my_progress');
    const { server_now: _b, ...original } = await rpc(src, player, 'get_my_progress');
    expect(restored).toEqual(original);
    expect(restored.coins).toBeGreaterThanOrEqual(25);
    expect((await dst.as(player, () => dst.db.query(`select pseudonym from public.profiles`))).rows).toEqual([{ pseudonym: 'Sauvegarde_1' }]);
    await expect(dst.as(null, () => dst.db.query(`select * from public.profiles`))).rejects.toThrow('permission denied');
  });

  it('les compteurs reprennent après la restauration (nouvelles écritures possibles, pas de doublon)', async () => {
    await dst.db.query(`select public._grant($1, 0, 5, null, 'mission_reward', 'test', 'b2', 'test:backup-2')`, [player]);
    const [r] = (await dst.db.query<{ n: number }>(`select count(distinct id)::int as n from public.reward_ledger`)).rows;
    const [c] = (await dst.db.query<{ n: number }>(`select count(*)::int as n from public.reward_ledger`)).rows;
    expect(r!.n).toBe(c!.n);
  });

  it('une sauvegarde altérée est détectée', async () => {
    const bad = await createTestDb();
    const tampered = JSON.parse(JSON.stringify(backup));
    tampered.data['public.reward_ledger'][0].amount = 999999;
    await importData(bad.db, tampered);
    expect(await verifyRestore(bad.db, backup.manifest)).toContainEqual('public.reward_ledger : contenu différent (empreinte)');
  }, 120_000);

  it('les références orphelines sont détectées', async () => {
    const bad = await createTestDb();
    const broken = JSON.parse(JSON.stringify(backup));
    broken.data['auth.users'] = broken.data['auth.users'].filter((u: Json) => u.id !== player);
    await importData(bad.db, broken);
    expect((await integrityProblems(bad.db)).some((p: string) => p.includes('orpheline'))).toBe(true);
  }, 120_000);
});
