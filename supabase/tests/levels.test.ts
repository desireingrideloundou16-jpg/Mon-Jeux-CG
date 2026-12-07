import { randomUUID } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from './support/db';

/**
 * Migration 0014 : 50 niveaux, titres et récompenses de niveau. Base de test sans `devlocal`.
 * Seuils et récompenses utilisés ici : valeurs de TEST, pas des valeurs validées.
 */
let t: TestDb;
let moderator: string;
let seq = 0;
type Json = Record<string, any>;
const priv = <T = Json>(sql: string, params: unknown[] = []) => t.db.query<T>(sql, params).then((r) => r.rows);
const rpc = async (uid: string, fn: string) => (await t.as(uid, () => t.db.query<{ r: Json }>(`select public.${fn}() as r`))).rows[0]!.r;
const setting = (key: string, value: unknown) => priv('update public.app_settings set value = $2 where key = $1', [key, JSON.stringify(value)]);
const giveXp = (uid: string, amount: number) =>
  priv(`insert into public.reward_ledger (player_id, kind, amount, reason, source_type, source_id, idempotency_key) values ($1, 'xp', $2, 'test_reward', 'test', 'x', $3)`, [
    uid, amount, randomUUID(),
  ]);
async function newPlayer() {
  const i = ++seq;
  const id = await t.createUser(`niveau${i}@example.test`);
  await t.as(id, () => t.db.query(`select public.create_my_profile($1, 'CE', 'fr')`, [`Niveau_${i}`]));
  return id;
}
const inventory = async (uid: string) => Object.fromEntries(((await rpc(uid, 'get_my_inventory')) as unknown as Json[]).map((i) => [i.item_key, i.quantity]));
const THRESHOLDS = Array.from({ length: 50 }, (_, i) => i * 100);

beforeAll(async () => {
  t = await createTestDb();
  moderator = await t.createUser('modo.niveaux@example.test');
  await priv(`insert into public.admin_members (user_id, role, status) values ($1, 'moderator', 'active')`, [moderator]);
});

describe('niveaux', () => {
  it('non définis par défaut : aucun niveau, aucun titre, aucune récompense', async () => {
    const p = await newPlayer();
    await giveXp(p, 5000);
    expect(await rpc(p, 'get_my_progress')).toMatchObject({ level: null, levels_defined: false, max_level: null, title: null });
    expect(await rpc(p, 'levels_overview')).toMatchObject({ defined: false, levels: [] });
    expect((await priv(`select count(*)::int as n from public.reward_ledger where player_id = $1 and reason = 'level_reward'`, [p]))[0]!.n).toBe(0);
  });

  it('50 seuils : niveau, titre hérité, récompenses versées une seule fois et rattrapées', async () => {
    await setting('progression_rules', { level_xp_thresholds: THRESHOLDS });
    await setting('level_rewards', {
      levels: [
        { level: 2, title_fr: 'Titre test A', title_en: 'Test title A' },
        { level: 3, coins: 40, items: { hint: 1, inconnu: 5 } },
        { level: 5, coins: 100, title_fr: 'Titre test B', title_en: 'Test title B' },
        { level: 51, coins: 999 },
        { level: 'x', coins: 999 },
      ],
    });
    const p = await newPlayer();
    await giveXp(p, 250); // niveau 3
    let prog = await rpc(p, 'get_my_progress');
    expect(prog).toMatchObject({ level: 3, max_level: 50, level_xp_start: 200, next_level_xp: 300, coins: 40, title: { fr: 'Titre test A', en: 'Test title A' } });
    expect(await inventory(p)).toMatchObject({ hint: 1 });
    await giveXp(p, 10); // même niveau : rien de plus
    expect((await rpc(p, 'get_my_progress')).coins).toBe(40);
    await giveXp(p, 300); // niveau 6
    prog = await rpc(p, 'get_my_progress');
    expect(prog).toMatchObject({ level: 6, coins: 140, title: { fr: 'Titre test B' } });
    const ov = await rpc(p, 'levels_overview');
    expect(ov.levels).toHaveLength(50);
    expect(ov.levels[2]).toMatchObject({ level: 3, xp: 200, reached: true, granted: true, reward: { coins: 40, items: { hint: 1 } } });
    expect(ov.levels[4]).toMatchObject({ level: 5, granted: true, title: { fr: 'Titre test B' } });
    expect(ov.levels[49]).toMatchObject({ level: 50, xp: 4900, reached: false, granted: false, reward: null });

    // Barème ajouté après coup : versé au prochain gain d'XP, sans doublon.
    await setting('level_rewards', { levels: [{ level: 3, coins: 40, items: { hint: 1 } }, { level: 5, coins: 100 }, { level: 4, coins: 7 }] });
    await giveXp(p, 1);
    await giveXp(p, 1);
    expect((await rpc(p, 'get_my_progress')).coins).toBe(147);
    expect(await inventory(p)).toMatchObject({ hint: 1 });
  });

  it('plus de 50 seuils ou seuils incohérents : niveaux désactivés ; back-office en lecture', async () => {
    await setting('progression_rules', { level_xp_thresholds: Array.from({ length: 51 }, (_, i) => i * 10) });
    const p = await newPlayer();
    expect((await rpc(p, 'get_my_progress')).levels_defined).toBe(false);
    await setting('progression_rules', { level_xp_thresholds: THRESHOLDS });
    const st = await rpc(moderator, 'admin_economy_status');
    expect(st.level_thresholds).toHaveLength(50);
    expect(st.level_rewards.map((r: Json) => r.level)).toEqual([3, 4, 5]);
  });
});
