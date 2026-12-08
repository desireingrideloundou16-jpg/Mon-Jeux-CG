import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from './support/db';

/**
 * Migration 0030 : publicité sur le jeu web ET l'application Android, une régie par plateforme,
 * une seule validation serveur. Aucune régie réelle : « web-test » et « android-test » n'existent
 * que dans cette base, et le rappel de la régie est appelé avec le rôle service_role, comme le
 * ferait la fonction Edge après vérification de la signature.
 */
let t: TestDb;
let seq = 0;
let admin: string;
type Json = Record<string, any>;
const priv = <T = Json>(sql: string, params: unknown[] = []) => t.db.query<T>(sql, params).then((r) => r.rows);
const rpc = async (uid: string | null, fn: string, args: unknown[] = []) => {
  const ph = args.map((_, i) => `$${i + 1}`).join(', ');
  return ((await t.as(uid, () => t.db.query<{ r: Json }>(`select public.${fn}(${ph}) as r`, args))).rows[0]!).r;
};
const err = (p: Promise<unknown>) => p.then(() => 'ok', (e: Error) => e.message);
async function asService<T>(fn: () => Promise<T>) {
  await t.db.exec('set role service_role');
  try {
    return await fn();
  } finally {
    await t.db.exec('reset role');
  }
}
const callback = (provider: string, event: string, session: string) =>
  asService(() => t.db.query(`select public.ad_record_verification($1, $2, $3::uuid)`, [provider, event, session]));
const setting = (key: string, value: unknown) => priv('update public.app_settings set value = $2 where key = $1', [key, JSON.stringify(value)]);
const coins = async (uid: string) => (await rpc(uid, 'get_my_progress')).coins as number;
const start = (uid: string, placement: string, platform: string, item: string | null = null, trigger: string | null = null) =>
  rpc(uid, 'ad_session_start', [placement, platform, item, trigger]);
async function newPlayer() {
  const i = ++seq;
  const id = await t.createUser(`adp${i}@example.test`);
  await t.as(id, () => t.db.query(`select public.create_my_profile($1, 'CE', 'fr')`, [`Adp_${i}`]));
  return id;
}
const PLATFORMS = { web: { provider: 'web-test', mode: 'test' }, android: { provider: 'android-test', mode: 'test' } };
const OPEN = {
  rewarded_life: { daily_cap: 3 },
  rewarded_coins: { daily_cap: 3, coins: 10 },
  rewarded_aid: { daily_cap: 4, items: ['fifty_fifty', 'hint'] },
  interstitial: { daily_cap: 5, min_interval_seconds: 0, every_n_transitions: 3 },
  banner: { screens: ['home', 'shop', 'quiz'] },
  native: { slots: ['map'] },
};
const audience = (a: string | null, min: string | null = null) =>
  setting('ad_audience_rules', { audience: a, max_content_rating: 'T', personalized_min_age_band: min });

beforeAll(async () => {
  t = await createTestDb();
  admin = await t.createUser('adp-admin@example.test');
  await priv(`insert into public.admin_members (user_id, role, status) values ($1, 'admin', 'active')`, [admin]);
});

describe('désactivé par défaut', () => {
  it('aucune régie, aucune audience : les deux plateformes sont fermées', async () => {
    const p = await newPlayer();
    for (const platform of ['web', 'android']) {
      const s = await rpc(p, 'ad_platform_status', [platform]);
      expect(s).toMatchObject({ enabled: false, provider: null, mode: 'test', banner_screens: [], native_screens: [] });
      expect(Object.values(s.placements).every((x: any) => x.enabled === false && x.reward === null)).toBe(true);
      expect(await err(start(p, 'rewarded_coins', platform))).toContain('ads_disabled');
      expect(await err(rpc(p, 'ad_event_log', [platform, 'banner', 'impression', null, 'home', null]))).toContain('ads_disabled');
    }
  });

  it('régie et emplacements configurés SANS audience : toujours fermé (audience obligatoire)', async () => {
    await setting('ad_platforms', PLATFORMS);
    await setting('ad_placements', OPEN);
    try {
      const p = await newPlayer();
      expect((await rpc(p, 'ad_platform_status', ['android'])).enabled).toBe(false);
      expect(await err(start(p, 'rewarded_coins', 'android'))).toContain('ads_disabled');
    } finally {
      await setting('ad_platforms', { web: { provider: null, mode: 'test' }, android: { provider: null, mode: 'test' } });
    }
  });

  it('plateforme inconnue refusée', async () => {
    const p = await newPlayer();
    expect(await err(rpc(p, 'ad_platform_status', ['ios']))).toContain('invalid_request');
  });
});

describe('régies de test par plateforme', () => {
  beforeEach(async () => {
    await setting('ad_platforms', PLATFORMS);
    await setting('ad_placements', OPEN);
    await audience('adults');
  });

  it('statut : récompenses annoncées avant le visionnage, écrans filtrés (jamais le quiz)', async () => {
    const p = await newPlayer();
    const s = await rpc(p, 'ad_platform_status', ['android']);
    expect(s).toMatchObject({ enabled: true, provider: 'android-test', mode: 'test', platform: 'android' });
    expect(s.placements.rewarded_life.reward).toEqual({ lives: 1, max_lives: 3 });
    expect(s.placements.rewarded_coins.reward).toEqual({ coins: 10 });
    expect(s.placements.rewarded_aid.reward).toEqual({ items: ['fifty_fifty', 'hint'] });
    expect(s.placements.interstitial).toMatchObject({ enabled: true, reward: null, every_n_transitions: 3, min_interval_seconds: 0 });
    expect(s.banner_screens).toEqual(['home', 'shop']);
    expect(s.native_screens).toEqual(['map']);
    expect((await rpc(p, 'ad_platform_status', ['web'])).provider).toBe('web-test');
  });

  it('chaque régie ne valide que les séances de SA plateforme ; aucun crédit sans rappel vérifié', async () => {
    const p = await newPlayer();
    const before = await coins(p);
    const s = await start(p, 'rewarded_coins', 'android');
    expect(s).toMatchObject({ provider: 'android-test', platform: 'android', mode: 'test', reward: { coins: 10 } });
    // Vidéo « terminée » selon l'appareil, mais aucun rappel de la régie : rien.
    expect(await err(rpc(p, 'ad_reward_claim', [s.session_id]))).toContain('ad_not_verified');
    // La régie du web ne peut pas confirmer une séance Android.
    expect(await err(callback('web-test', `evt-x-${++seq}`, s.session_id))).toMatch(/ads_disabled|ad_session_invalid/);
    // Le joueur ne peut pas appeler le rappel lui-même.
    expect(await err(rpc(p, 'ad_record_verification', ['android-test', `evt-${++seq}`, s.session_id]))).toMatch(/permission denied/);
    const evt = `evt-a-${++seq}`;
    await callback('android-test', evt, s.session_id);
    expect(await rpc(p, 'ad_reward_claim', [s.session_id])).toMatchObject({ status: 'ok', placement: 'rewarded_coins', reward: { coins: 10 } });
    expect(await coins(p)).toBe(before + 10);
    // Doublons : réclamation rejouée et rappel rejoué sans effet.
    expect(await err(rpc(p, 'ad_reward_claim', [s.session_id]))).toContain('ad_already_used');
    expect(await err(callback('android-test', evt, s.session_id))).not.toContain('error');
    expect(await coins(p)).toBe(before + 10);
  });

  it('aide : l’objet choisi parmi la liste, jamais un autre', async () => {
    const p = await newPlayer();
    expect(await err(start(p, 'rewarded_aid', 'web'))).toContain('ad_item_invalid'); // plusieurs choix : item obligatoire
    expect(await err(start(p, 'rewarded_aid', 'web', 'extra_life'))).toContain('ad_item_invalid');
    const s = await start(p, 'rewarded_aid', 'web', 'fifty_fifty');
    expect(s.reward).toEqual({ items: { fifty_fifty: 1 } });
    await callback('web-test', `evt-aid-${++seq}`, s.session_id);
    expect((await rpc(p, 'ad_reward_claim', [s.session_id])).reward).toEqual({ items: { fifty_fifty: 1 } });
    const [inv] = await priv<{ n: number }>(`select coalesce(sum(quantity), 0)::int n from public.inventory_ledger where player_id = $1 and item_key = 'fifty_fifty' and source_type like 'ad%'`, [p]);
    expect(inv!.n).toBe(1);
  });

  it('vie : jamais au-delà du maximum (3)', async () => {
    const p = await newPlayer();
    expect(await err(start(p, 'rewarded_life', 'android'))).toContain('lives_full');
    await priv(`insert into public.player_lives (player_id, lives, regen_anchor) values ($1, 2, now())
                on conflict (player_id) do update set lives = 2, regen_anchor = now()`, [p]);
    const s = await start(p, 'rewarded_life', 'android');
    await callback('android-test', `evt-life-${++seq}`, s.session_id);
    expect((await rpc(p, 'ad_reward_claim', [s.session_id])).lives).toMatchObject({ current: 3, max: 3 });
    expect(await err(start(p, 'rewarded_life', 'android'))).toContain('lives_full');
  });

  it('plafond quotidien (récompenses créditées) commun aux deux plateformes', async () => {
    const p = await newPlayer();
    for (const platform of ['web', 'android', 'web']) {
      const s = await start(p, 'rewarded_coins', platform);
      await callback(`${platform}-test`, `evt-cap-${++seq}`, s.session_id);
      await rpc(p, 'ad_reward_claim', [s.session_id]);
    }
    expect(await err(start(p, 'rewarded_coins', 'android'))).toContain('ad_daily_cap');
  });

  it('interstitielle : déclencheur de transition naturelle obligatoire, délai minimal, jamais de récompense', async () => {
    const p = await newPlayer();
    expect(await err(start(p, 'interstitial', 'web'))).toContain('ad_trigger_invalid');
    expect(await err(start(p, 'interstitial', 'web', null, 'question_start'))).toContain('ad_trigger_invalid');
    const s = await start(p, 'interstitial', 'web', null, 'between_destinations');
    expect(s.reward).toBeNull();
    await setting('ad_placements', { ...OPEN, interstitial: { daily_cap: 5, min_interval_seconds: 600 } });
    expect(await err(start(p, 'interstitial', 'android', null, 'results'))).toContain('ad_too_soon');
    expect(await err(rpc(p, 'ad_reward_claim', [s.session_id]))).toContain('ad_session_invalid');
  });

  it('jamais pendant une partie (interstitielle) ni pendant un duel en direct (tout)', async () => {
    const p = await newPlayer();
    const o = await newPlayer();
    const [a] = await priv<{ id: string }>(
      `insert into public.quiz_attempts (player_id, mode, request_id, question_count, pass_threshold)
       values ($1, 'category', gen_random_uuid(), 5, 3) returning id`, [p]);
    expect(await err(start(p, 'interstitial', 'android', null, 'results'))).toContain('ad_not_now');
    await priv(`update public.quiz_attempts set status = 'abandoned' where id = $1`, [a!.id]);
    await priv(
      `insert into public.duels (challenger_id, opponent_id, request_id, status, question_ids, expires_at, format)
       values ($1, $2, gen_random_uuid(), 'active', array[gen_random_uuid()], now() + interval '1 hour', 'live')`, [o, p]);
    for (const platform of ['web', 'android']) {
      expect(await err(start(p, 'interstitial', platform, null, 'results'))).toContain('ad_not_now');
      expect(await err(start(p, 'rewarded_coins', platform))).toContain('ad_not_now');
    }
  });

  it('statistiques déclarées : cohérence exigée, jamais de vidéo sans séance', async () => {
    const p = await newPlayer();
    const log = (...a: unknown[]) => err(rpc(p, 'ad_event_log', a));
    expect(await log('android', 'rewarded_coins', 'video_completed', null, null, null)).toContain('invalid_request');
    expect(await log('web', 'banner', 'impression', null, 'quiz', null)).toContain('invalid_request');
    expect(await log('web', 'banner', 'impression', null, 'map', null)).toContain('invalid_request'); // map : native seulement
    expect(await log('web', 'banner', 'error', null, 'home', null)).toContain('invalid_request');
    const s = await start(p, 'rewarded_coins', 'android');
    expect(await log('web', 'rewarded_coins', 'video_started', s.session_id, null, null)).toContain('ad_session_invalid');
    expect(await log('android', 'rewarded_coins', 'video_started', s.session_id, null, null)).toBe('ok');
    expect(await log('web', 'banner', 'impression', null, 'home', null)).toBe('ok');
    expect(await log('android', 'native', 'impression', null, 'map', null)).toBe('ok');
    // Un journal déclaré n'accorde rien.
    expect(await log('android', 'rewarded_coins', 'video_completed', s.session_id, null, null)).toBe('ok');
    expect(await err(rpc(p, 'ad_reward_claim', [s.session_id]))).toContain('ad_not_verified');
  });

  it('revenus : import réservé au service ; statistiques réservées aux administrateurs, web et Android séparés', async () => {
    const p = await newPlayer();
    expect(await err(rpc(p, 'admin_ad_analytics', [30]))).not.toBe('ok');
    expect(await err(rpc(p, 'ad_revenue_import', ['android-test', 'android', '2026-12-01', 'rewarded', 1, 1, 'XAF', 'test']))).toMatch(/permission denied/);
    const r0 = await rpc(admin, 'admin_ad_analytics', [30]);
    expect(r0.audience).toBe('adults');
    expect(r0.platforms.web.revenue).toBeNull();
    expect(r0.platforms.android.revenue).toBeNull();
    expect(r0.platforms.android.verified.verifications).toBeGreaterThan(0);
    await asService(() =>
      t.db.query(`select public.ad_revenue_import('android-test', 'android', current_date, 'rewarded', 12, 3400000, 'XAF', 'test')`),
    );
    const r1 = await rpc(admin, 'admin_ad_analytics', [30]);
    expect(r1.platforms.android.revenue).toEqual([{ currency: 'XAF', earnings_micros: 3400000, impressions: 12 }]);
    expect(r1.platforms.web.revenue).toBeNull();
    await priv(`delete from public.ad_revenue_reports`);
  });
});

describe('audiences et écran d’âge neutre', () => {
  beforeEach(async () => {
    await setting('ad_platforms', PLATFORMS);
    await setting('ad_placements', OPEN);
  });

  it('audience enfants : contenu G, jamais de personnalisation, quel que soit le réglage', async () => {
    await audience('children', '18_plus');
    const p = await newPlayer();
    const s = await rpc(p, 'ad_platform_status', ['android']);
    expect(s.treatment).toMatchObject({ child_directed: true, max_ad_content_rating: 'G', personalized_allowed: false, age_gate_required: false });
  });

  it('audience mixte : écran d’âge avant toute publicité, une seule déclaration, traitement par tranche', async () => {
    await audience('mixed', '18_plus');
    const kid = await newPlayer();
    const s = await rpc(kid, 'ad_platform_status', ['web']);
    expect(s.treatment).toMatchObject({ age_gate_required: true, child_directed: true, personalized_allowed: false });
    expect(await err(start(kid, 'rewarded_coins', 'web'))).toContain('ad_age_required');
    expect(await err(rpc(kid, 'ad_declare_age', ['12']))).toContain('invalid_request');
    expect(await rpc(kid, 'ad_declare_age', ['under_13'])).toMatchObject({ child_directed: true, max_ad_content_rating: 'G', age_gate_required: false });
    expect(await err(rpc(kid, 'ad_declare_age', ['18_plus']))).toContain('age_already_declared');
    expect(await err(start(kid, 'rewarded_coins', 'web'))).toBe('ok');

    const teen = await newPlayer();
    expect(await rpc(teen, 'ad_declare_age', ['13_15'])).toMatchObject({
      child_directed: false, under_age_of_consent: true, max_ad_content_rating: 'G', personalized_allowed: false,
    });
    const adult = await newPlayer();
    expect(await rpc(adult, 'ad_declare_age', ['18_plus'])).toMatchObject({
      child_directed: false, under_age_of_consent: false, max_ad_content_rating: 'T', personalized_allowed: true,
    });
  });

  it('personnalisation désactivée tant qu’aucune tranche minimale n’est fixée', async () => {
    await audience('mixed', null);
    const adult = await newPlayer();
    expect((await rpc(adult, 'ad_declare_age', ['18_plus'])).personalized_allowed).toBe(false);
    await audience(null);
  });
});
