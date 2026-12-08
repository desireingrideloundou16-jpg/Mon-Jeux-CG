import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from './support/db';

/**
 * Migration 0026 : cadre publicitaire indépendant de la régie. Aucune régie réelle n'est
 * configurée : « test-provider » n'existe que dans cette base de test, et le rappel de la régie
 * est appelé avec le rôle service_role, comme le ferait la fonction Edge après vérification.
 */
let t: TestDb;
let seq = 0;
type Json = Record<string, any>;
const priv = <T = Json>(sql: string, params: unknown[] = []) => t.db.query<T>(sql, params).then((r) => r.rows);
const rpc = async (uid: string | null, fn: string, args: unknown[] = []) => {
  const ph = args.map((_, i) => `$${i + 1}`).join(', ');
  return ((await t.as(uid, () => t.db.query<{ r: Json }>(`select public.${fn}(${ph}) as r`, args))).rows[0]!).r;
};
const err = (p: Promise<unknown>) => p.then(() => 'ok', (e: Error) => e.message);
/** Rappel de la régie (rôle service_role, jamais un client). */
async function callback(event: string, session: string, provider = 'test-provider') {
  await t.db.exec('set role service_role');
  try {
    return (await t.db.query<{ r: Json }>(`select public.ad_record_verification($1, $2, $3) as r`, [provider, event, session])).rows[0]!.r;
  } finally {
    await t.db.exec('reset role');
  }
}
const setting = (key: string, value: unknown) => priv('update public.app_settings set value = $2 where key = $1', [key, JSON.stringify(value)]);
const coins = async (uid: string) => (await rpc(uid, 'get_my_progress')).coins as number;
async function newPlayer() {
  const i = ++seq;
  const id = await t.createUser(`ads${i}@example.test`);
  await t.as(id, () => t.db.query(`select public.create_my_profile($1, 'CE', 'fr')`, [`Pub_${i}`]));
  return id;
}
const OPEN = {
  rewarded_life: { daily_cap: 3 },
  rewarded_coins: { daily_cap: 2, coins: 15 },
  rewarded_aid: { daily_cap: 2, item: 'hint' },
  interstitial: { daily_cap: 5, min_interval_seconds: 300 },
  native: { slots: ['home_footer'] },
};

beforeAll(async () => {
  t = await createTestDb();
});

describe('désactivé par défaut', () => {
  it('aucune régie : rien n’est ouvert ni proposé', async () => {
    const p = await newPlayer();
    const s = await rpc(p, 'ad_placements_status');
    expect(s.provider).toBeNull();
    expect(Object.values(s.placements).every((x: any) => x.enabled === false)).toBe(true);
    expect(s.native_slots).toEqual([]);
    expect(await err(rpc(p, 'ad_session_start', ['rewarded_coins']))).toContain('ads_disabled');
  });

  it('régie renseignée mais plafonds non définis : toujours fermé', async () => {
    await setting('ad_rules', { provider: 'test-provider', daily_cap: null });
    const p = await newPlayer();
    expect(await err(rpc(p, 'ad_session_start', ['rewarded_coins']))).toContain('ads_disabled');
    await setting('ad_rules', { provider: null, daily_cap: null });
  });
});

describe('régie de test configurée', () => {
  beforeEach(async () => {
    await setting('ad_rules', { provider: 'test-provider', daily_cap: null });
    await setting('ad_placements', OPEN);
    // Migration 0030 : aucune publicité sans audience déclarée ; « adults » évite l'écran d'âge.
    await setting('ad_audience_rules', { audience: 'adults', max_content_rating: 'T', personalized_min_age_band: null });
  });

  it('le joueur ne peut ni appeler le rappel de la régie ni s’auto-déclarer une publicité vue', async () => {
    const p = await newPlayer();
    const s = await rpc(p, 'ad_session_start', ['rewarded_coins']);
    expect(await err(rpc(p, 'ad_record_verification', ['test-provider', 'evt-x', s.session_id]))).toContain('permission denied');
    expect(await err(rpc(p, 'ad_reward_claim', [s.session_id]))).toContain('ad_not_verified');
    expect(await err(t.as(p, () => t.db.query(`insert into public.ad_verifications (player_id, provider, provider_event_id) values ($1, 'test-provider', 'evt-y')`, [p])))).not.toBe('ok');
  });

  it('Quiz Coins : récompense après vérification, une seule fois, rappel rejoué sans effet', async () => {
    const p = await newPlayer();
    const before = await coins(p);
    const s = await rpc(p, 'ad_session_start', ['rewarded_coins']);
    const v1 = await callback('evt-coins-1', s.session_id);
    const v2 = await callback('evt-coins-1', s.session_id);
    expect(v2).toEqual({ verification_id: v1.verification_id, duplicate: true });
    expect(await err(callback('evt-coins-2', s.session_id))).toContain('ad_already_used');
    expect((await rpc(p, 'ad_reward_claim', [s.session_id])).status).toBe('ok');
    expect(await err(rpc(p, 'ad_reward_claim', [s.session_id]))).toContain('ad_already_used');
    expect((await coins(p)) - before).toBe(15);
    const [led] = await priv(`select reason, amount from public.reward_ledger where idempotency_key = $1`, [`ad:${s.session_id}:coins`]);
    expect(led).toEqual({ reason: 'ad_reward', amount: 15 });
  });

  it('aide : l’objet configuré est ajouté à l’inventaire', async () => {
    const p = await newPlayer();
    const s = await rpc(p, 'ad_session_start', ['rewarded_aid']);
    await callback(`evt-aid-${++seq}`, s.session_id);
    await rpc(p, 'ad_reward_claim', [s.session_id]);
    const [r] = await priv<{ n: number }>(`select sum(quantity)::int as n from public.inventory_ledger where player_id = $1 and item_key = 'hint' and reason = 'ad_reward'`, [p]);
    expect(r!.n).toBe(1);
  });

  it('vie : refusée si les vies sont pleines', async () => {
    const p = await newPlayer();
    // Migration 0030 : refusée dès l'ouverture de la séance (aucune vidéo inutile)…
    expect(await err(rpc(p, 'ad_session_start', ['rewarded_life']))).toContain('lives_full');
    // …et encore à la réclamation si les vies se sont remplies pendant la vidéo.
    await priv(`insert into public.player_lives (player_id, lives, regen_anchor) values ($1, 0, now()) on conflict (player_id) do update set lives = 0, regen_anchor = now()`, [p]);
    const s = await rpc(p, 'ad_session_start', ['rewarded_life']);
    await priv(`update public.player_lives set lives = 3 where player_id = $1`, [p]);
    await callback(`evt-life-${++seq}`, s.session_id);
    expect(await err(rpc(p, 'ad_reward_claim', [s.session_id]))).toContain('lives_full');
  });

  it('séance d’un autre joueur, d’une autre régie ou expirée : refusée', async () => {
    const a = await newPlayer();
    const b = await newPlayer();
    const s = await rpc(a, 'ad_session_start', ['rewarded_coins']);
    expect(await err(callback(`evt-${++seq}`, s.session_id, 'autre-regie'))).toContain('ads_disabled');
    await callback(`evt-${++seq}`, s.session_id);
    expect(await err(rpc(b, 'ad_reward_claim', [s.session_id]))).toContain('ad_session_invalid');
    const s2 = await rpc(a, 'ad_session_start', ['rewarded_coins']);
    await priv(`update public.ad_sessions set expires_at = now() - interval '1 second' where id = $1`, [s2.session_id]);
    expect(await err(callback(`evt-${++seq}`, s2.session_id))).toContain('ad_session_expired');
  });

  it('plafond quotidien par emplacement', async () => {
    const p = await newPlayer();
    for (let i = 0; i < 2; i++) {
      const s = await rpc(p, 'ad_session_start', ['rewarded_coins']);
      await callback(`evt-cap-${++seq}`, s.session_id);
      await rpc(p, 'ad_reward_claim', [s.session_id]);
    }
    expect(await err(rpc(p, 'ad_session_start', ['rewarded_coins']))).toContain('ad_daily_cap');
  });

  it('interstitielle : intervalle minimal, et jamais de récompense', async () => {
    const p = await newPlayer();
    const s = await rpc(p, 'ad_session_start', ['interstitial']);
    expect(await err(rpc(p, 'ad_session_start', ['interstitial']))).toContain('ad_too_soon');
    expect(await err(callback(`evt-${++seq}`, s.session_id))).toContain('ad_session_invalid');
    expect((await rpc(p, 'ad_placements_status')).native_slots).toEqual(['home_footer']);
  });

  it('migration 0028 : aucune interstitielle pendant une partie ; aucune publicité pendant un duel en direct', async () => {
    const p = await newPlayer();
    const o = await newPlayer();
    const [a] = await priv<{ id: string }>(
      `insert into public.quiz_attempts (player_id, mode, request_id, question_count, pass_threshold)
       values ($1, 'category', gen_random_uuid(), 5, 3) returning id`, [p]);
    expect(await err(rpc(p, 'ad_session_start', ['interstitial']))).toContain('ad_not_now');
    // Partie en cours (par exemple en pause faute de vies) : la vidéo récompensée facultative reste possible.
    expect(await err(rpc(p, 'ad_session_start', ['rewarded_coins']))).toBe('ok');
    await priv(`update public.quiz_attempts set status = 'abandoned' where id = $1`, [a!.id]);
    const [d] = await priv<{ id: string }>(
      `insert into public.duels (challenger_id, opponent_id, request_id, status, question_ids, expires_at, format)
       values ($1, $2, gen_random_uuid(), 'active', array[gen_random_uuid()], now() + interval '1 hour', 'live') returning id`, [o, p]);
    for (const placement of ['interstitial', 'rewarded_life', 'rewarded_coins', 'rewarded_aid']) {
      expect(await err(rpc(p, 'ad_session_start', [placement])), placement).toContain('ad_not_now');
    }
    await priv(`update public.duels set status = 'completed', result = 'draw' where id = $1`, [d!.id]);
    expect(await err(rpc(p, 'ad_session_start', ['interstitial']))).toBe('ok');
  });

  it('séances et vérifications illisibles directement par les joueurs', async () => {
    const p = await newPlayer();
    await rpc(p, 'ad_session_start', ['rewarded_coins']);
    expect((await t.as(p, () => t.db.query(`select * from public.ad_sessions`))).rows).toEqual([]);
  });
});
