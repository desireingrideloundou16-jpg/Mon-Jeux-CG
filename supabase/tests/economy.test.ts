import { randomUUID } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from './support/db';
import { validateIndependently } from './support/editorial';
import { TEST_POINT, loadTestBoundaries } from './support/playable';

/**
 * Migration 0012 : inventaire, bonus 50/50 et indice, boutique, récompense quotidienne,
 * missions et historique des transactions. Base de test SANS le schéma `devlocal`
 * (même situation qu'un projet réel). Toutes les données sont des données de TEST ; les
 * barèmes activés ici sont des valeurs de test, pas des valeurs validées.
 */
let t: TestDb;
let admin: string;
let moderator: string;
let sourceId: string;
let seq = 0;
const n = () => ++seq;

type Json = Record<string, any>;
const q1 = async <T = Json>(uid: string | null, sql: string, params: unknown[] = []) => (await t.as(uid, () => t.db.query<T>(sql, params))).rows[0]!;
const exec = (uid: string | null, sql: string, params: unknown[] = []) => t.as(uid, () => t.db.query(sql, params));
const priv = <T = Json>(sql: string, params: unknown[] = []) => t.db.query<T>(sql, params).then((r) => r.rows);
const rpc = async (uid: string | null, fn: string, args: unknown[] = []) => {
  const ph = args.map((_, i) => `$${i + 1}`).join(', ');
  return (await q1<{ r: Json }>(uid, `select public.${fn}(${ph}) as r`, args)).r;
};
const setting = (key: string, value: unknown) => priv('update public.app_settings set value = $2 where key = $1', [key, JSON.stringify(value)]);
const giveCoins = (uid: string, amount: number) =>
  priv(`insert into public.reward_ledger (player_id, kind, amount, reason, source_type, source_id, idempotency_key) values ($1, 'coins', $2, 'test_reward', 'test', 'x', $3)`, [
    uid, amount, randomUUID(),
  ]);
const coins = async (uid: string) => (await rpc(uid, 'get_my_progress')).coins as number;
const inventory = async (uid: string) => Object.fromEntries(((await rpc(uid, 'get_my_inventory')) as unknown as Json[]).map((i) => [i.item_key, i.quantity]));

async function member(email: string, role: string) {
  const id = await t.createUser(email);
  await t.db.query(`insert into public.admin_members (user_id, role, status) values ($1, $2::public.admin_role, 'active')`, [id, role]);
  return id;
}
async function newPlayer() {
  const i = n();
  const id = await t.createUser(`joueur${i}@example.test`);
  await t.as(id, () => t.db.query(`select public.create_my_profile($1, 'CE', 'fr')`, [`Joueur_${i}`]));
  return id;
}
async function newDestination() {
  const i = n();
  const { id } = await q1<{ id: string }>(
    admin,
    `insert into public.destinations (slug, region_code, categories, name_fr, name_en, summary_fr, summary_en,
       latitude, longitude, coordinates_source_id, coordinates_verified, on_map)
     values ($1, 'CE', '{tourist_site}', $2, $2, 'Résumé de test.', 'Test summary.', $3, $4, $5, true, true) returning id`,
    [`eco-test-${i}`, `Destination test ${i}`, TEST_POINT.latitude, TEST_POINT.longitude, sourceId],
  );
  await exec(admin, 'insert into public.destination_sources (destination_id, source_id) values ($1, $2)', [id, sourceId]);
  await exec(admin, `update public.destinations set status = 'published' where id = $1`, [id]);
  return id;
}
async function newQuestion(destination: string, hint: boolean) {
  const i = n();
  const { id } = await q1<{ id: string }>(
    admin,
    `insert into public.questions (format, difficulty, category_key, destination_id, origin, prompt_fr, prompt_en,
       explanation_fr, explanation_en, fact_fr, fact_en, hint_fr, hint_en)
     values ('mcq', 'easy', 'geography', $1, 'human', $2, $3, 'Explication de test.', 'Test explanation.', 'Fait de test.', 'Test fact.', $4, $5) returning id`,
    [destination, `Question de test ${i} ?`, `Test question ${i}?`, hint ? `Indice de test ${i}` : null, hint ? `Test hint ${i}` : null],
  );
  for (let p = 1; p <= 4; p++) {
    await exec(admin, 'insert into public.question_options (question_id, position, label_fr, label_en, is_correct) values ($1, $2, $3, $4, $5)', [
      id, p, `Proposition ${p}`, `Option ${p}`, p === 1,
    ]);
  }
  await exec(admin, 'insert into public.question_sources (question_id, source_id) values ($1, $2)', [id, sourceId]);
  // Circuit éditorial réel : avis et validation par d'autres membres que l'auteur (migration 0031).
  await validateIndependently(t, id);
}
async function destinationWith(count: number, hint: boolean) {
  const d = await newDestination();
  for (let i = 0; i < count; i++) await newQuestion(d, hint);
  return d;
}
const answerKey = async (attempt: string, pos: number) =>
  (await priv<{ correct_option_id: string; option_order: string[] }>(
    'select correct_option_id, option_order from public.quiz_attempt_questions where attempt_id = $1 and position = $2',
    [attempt, pos],
  ))[0]!;
async function play(uid: string, attempt: string, correct: boolean) {
  const nx = await rpc(uid, 'quiz_next_question', [attempt]);
  const pos = nx.question.position as number;
  const key = await answerKey(attempt, pos);
  return rpc(uid, 'quiz_submit_answer', [attempt, pos, correct ? key.correct_option_id : key.option_order.find((x) => x !== key.correct_option_id)!]);
}

const ENABLED = {
  calendar_rules: { timezone: 'Africa/Douala', week_starts_on: 1 },
  daily_rules: { streak_rewards: [{ coins: 10 }, { coins: 15 }, { xp: 5, coins: 50, items: { hint: 1 } }] },
  shop_rules: { life_price_coins: 100, item_prices: { fifty_fifty: 50, hint: 30 } },
};
async function enableAll() {
  for (const [k, v] of Object.entries(ENABLED)) await setting(k, v);
}

let hinted: string; // destination dont toutes les questions ont un indice
let plain: string; // destination sans indice

beforeAll(async () => {
  t = await createTestDb();
  admin = await member('admin.eco@example.test', 'admin');
  moderator = await member('modo.eco@example.test', 'moderator');
  sourceId = (await q1<{ id: string }>(admin, `insert into public.content_sources (kind, title) values ('book', 'Source de test') returning id`)).id;
  await loadTestBoundaries(t, sourceId);
  hinted = await destinationWith(6, true);
  plain = await destinationWith(6, false);
}, 60_000);

// =========================================================================================
describe('barèmes NON DÉFINIS (§21) : tout est désactivé par défaut', () => {
  it('valeurs en attente posées par la migration, rien en vente, rien à réclamer', async () => {
    const rows = await priv<{ key: string; value: unknown }>(`select key, value from public.app_settings where key in ('calendar_rules', 'daily_rules', 'shop_rules') order by key`);
    expect(rows).toEqual([
      { key: 'calendar_rules', value: { timezone: null, week_starts_on: 1 } },
      { key: 'daily_rules', value: { streak_rewards: [] } },
      { key: 'shop_rules', value: { life_price_coins: null, item_prices: { fifty_fifty: null, hint: null } } },
    ]);
    const p = await newPlayer();
    await giveCoins(p, 1000);
    expect(await rpc(p, 'daily_status')).toEqual({ enabled: false });
    await expect(rpc(p, 'daily_claim')).rejects.toThrow(/daily_disabled/);
    expect(await rpc(p, 'missions_status')).toEqual({ enabled: false, missions: [] });
    expect(await rpc(p, 'shop_catalog')).toEqual({ coins: 1000, life_price_coins: null, items: [] });
    for (const item of ['life', 'hint', 'fifty_fifty']) await expect(rpc(p, 'shop_buy', [item, randomUUID()])).rejects.toThrow(/not_for_sale/);
    expect(await inventory(p)).toEqual({ fifty_fifty: 0, hint: 0 });
    expect(await coins(p)).toBe(1000);
  });

  it('fuseau invalide : calendrier toujours désactivé (aucune date fausse)', async () => {
    const p = await newPlayer();
    await setting('daily_rules', ENABLED.daily_rules);
    for (const tz of ['Lune/Base', '', 42]) {
      await setting('calendar_rules', { timezone: tz, week_starts_on: 1 });
      expect(await rpc(p, 'daily_status'), String(tz)).toEqual({ enabled: false });
    }
    await setting('calendar_rules', { timezone: null, week_starts_on: 1 });
    await setting('daily_rules', { streak_rewards: [] });
  });
});

describe('boutique (Quiz Coins)', () => {
  beforeAll(enableAll);

  it('achat d’objets : solde vérifié, demande rejouée sans double débit', async () => {
    const p = await newPlayer();
    await expect(rpc(p, 'shop_buy', ['hint', randomUUID()])).rejects.toThrow(/insufficient_coins/);
    await giveCoins(p, 100);
    const req = randomUUID();
    expect(await rpc(p, 'shop_buy', ['hint', req])).toMatchObject({ status: 'ok', coins: 70 });
    expect(await rpc(p, 'shop_buy', ['hint', req])).toMatchObject({ status: 'already_done', coins: 70 });
    expect(await rpc(p, 'shop_buy', ['fifty_fifty', randomUUID()])).toMatchObject({ status: 'ok', coins: 20 });
    await expect(rpc(p, 'shop_buy', ['fifty_fifty', randomUUID()])).rejects.toThrow(/insufficient_coins/);
    await expect(rpc(p, 'shop_buy', ['inconnu', randomUUID()])).rejects.toThrow(/item_unknown/);
    expect(await inventory(p)).toEqual({ fifty_fifty: 1, hint: 1 });
    expect(await rpc(p, 'shop_catalog')).toMatchObject({
      coins: 20,
      life_price_coins: 100,
      items: [
        { item_key: 'fifty_fifty', price_coins: 50 },
        { item_key: 'hint', price_coins: 30 },
      ],
    });
  });

  it('achat d’une vie : refusé si les vies sont pleines, sinon +1 vie', async () => {
    const p = await newPlayer();
    await giveCoins(p, 250);
    await expect(rpc(p, 'shop_buy', ['life', randomUUID()])).rejects.toThrow(/lives_full/);
    expect(await coins(p)).toBe(250);
    await priv(`insert into public.player_lives (player_id, lives, regen_anchor) values ($1, 1, now()) on conflict (player_id) do update set lives = 1, regen_anchor = now()`, [p]);
    const r = await rpc(p, 'shop_buy', ['life', randomUUID()]);
    expect(r).toMatchObject({ status: 'ok', coins: 150 });
    expect(r.lives.current).toBe(2);
  });

  it('aucune écriture directe : ni journal d’objets, ni fonctions internes', async () => {
    const p = await newPlayer();
    await expect(
      exec(p, `insert into public.inventory_ledger (player_id, item_key, quantity, reason, source_type, source_id, idempotency_key) values ($1, 'hint', 9, 'triche', 'x', 'x', 'x')`, [p]),
    ).rejects.toThrow();
    await expect(exec(p, `select public._grant($1, 1000, 1000, '{}', 'triche', 'x', 'x', 'x')`, [p])).rejects.toThrow(/permission denied/);
    await expect(exec(null, 'select public.shop_catalog()')).rejects.toThrow();
  });
});

describe('bonus en partie : 50/50 et indice', () => {
  beforeAll(enableAll);

  async function equipped() {
    const p = await newPlayer();
    await giveCoins(p, 80);
    await rpc(p, 'shop_buy', ['fifty_fifty', randomUUID()]);
    await rpc(p, 'shop_buy', ['hint', randomUUID()]);
    return p;
  }

  it('50/50 : retire deux mauvaises réponses, consomme un objet, rejouable sans second débit', async () => {
    const p = await equipped();
    const { attempt } = await rpc(p, 'quiz_start_adventure', [hinted, randomUUID()]);
    const nx = await rpc(p, 'quiz_next_question', [attempt.id]);
    const pos = nx.question.position;
    const key = await answerKey(attempt.id, pos);
    const r = await rpc(p, 'quiz_use_bonus', [attempt.id, pos, 'fifty_fifty']);
    expect(r.removed_options).toHaveLength(2);
    expect(r.removed_options).not.toContain(key.correct_option_id);
    for (const o of r.removed_options) expect(key.option_order).toContain(o);
    expect(r.remaining).toBe(0);
    expect(await rpc(p, 'quiz_use_bonus', [attempt.id, pos, 'fifty_fifty'])).toEqual(r);
    expect(await inventory(p)).toEqual({ fifty_fifty: 0, hint: 1 });

    const h = await rpc(p, 'quiz_use_bonus', [attempt.id, pos, 'hint']);
    expect(h.hint.fr).toMatch(/^Indice de test/);
    expect(h.remaining).toBe(0);
    expect(await rpc(p, 'quiz_my_bonuses', [attempt.id])).toHaveLength(2);

    await rpc(p, 'quiz_submit_answer', [attempt.id, pos, key.correct_option_id]);
    // Après la réponse : le même appel renvoie le résultat déjà enregistré (aucun nouveau débit).
    expect(await rpc(p, 'quiz_use_bonus', [attempt.id, pos, 'fifty_fifty'])).toEqual(r);
    const nx2 = await rpc(p, 'quiz_next_question', [attempt.id]);
    await expect(rpc(p, 'quiz_use_bonus', [attempt.id, nx2.question.position, 'fifty_fifty'])).rejects.toThrow(/item_unavailable/);
    await expect(rpc(p, 'quiz_use_bonus', [attempt.id, nx2.question.position + 1, 'hint'])).rejects.toThrow(/question_not_served/);

    // Un autre joueur ne voit ni n'utilise rien dans cette partie.
    const other = await newPlayer();
    expect(await rpc(other, 'quiz_my_bonuses', [attempt.id])).toEqual([]);
    await expect(rpc(other, 'quiz_use_bonus', [attempt.id, nx2.question.position, 'hint'])).rejects.toThrow(/attempt_not_found/);
  });

  it('indice indisponible sur une question sans indice (objet conservé), délai dépassé refusé', async () => {
    const p = await equipped();
    const { attempt } = await rpc(p, 'quiz_start_adventure', [plain, randomUUID()]);
    const nx = await rpc(p, 'quiz_next_question', [attempt.id]);
    await expect(rpc(p, 'quiz_use_bonus', [attempt.id, nx.question.position, 'hint'])).rejects.toThrow(/bonus_not_applicable/);
    expect(await inventory(p)).toEqual({ fifty_fifty: 1, hint: 1 });
    // Échéance dépassée de 2 s (sans atteindre l'expiration de la partie) : trop tard.
    await priv(
      `update public.quiz_attempt_questions set served_at = served_at - make_interval(secs => time_limit_ms / 1000.0 + 2),
         deadline_at = deadline_at - make_interval(secs => time_limit_ms / 1000.0 + 2) where attempt_id = $1 and position = $2`,
      [attempt.id, nx.question.position],
    );
    await expect(rpc(p, 'quiz_use_bonus', [attempt.id, nx.question.position, 'fifty_fifty'])).rejects.toThrow(/bonus_too_late/);
    expect(await inventory(p)).toEqual({ fifty_fifty: 1, hint: 1 });
  });
});

describe('récompense quotidienne et série', () => {
  beforeAll(enableAll);

  it('une fois par jour ; série continue la veille, repart à 1 après un trou ; le dernier palier se répète', async () => {
    const p = await newPlayer();
    const s0 = await rpc(p, 'daily_status');
    expect(s0).toMatchObject({ enabled: true, claimed_today: false, streak: 1, reward: { coins: 10 } });
    const s1 = await rpc(p, 'daily_claim');
    expect(s1).toMatchObject({ claimed_today: true, streak: 1 });
    expect(await coins(p)).toBe(10);
    await expect(rpc(p, 'daily_claim')).rejects.toThrow(/daily_already_claimed/);

    // Autre joueur : réclamation la veille avec une série de 4 → aujourd'hui : jour 5 (dernier palier répété).
    const today = s1.day as string;
    const r = await newPlayer();
    await priv(`insert into public.daily_claims (player_id, day, streak) values ($1, $2::date - 1, 4)`, [r, today]);
    expect(await rpc(r, 'daily_status')).toMatchObject({ streak: 5, reward: { xp: 5, coins: 50, items: { hint: 1 } } });
    await rpc(r, 'daily_claim');
    expect(await coins(r)).toBe(50);
    expect(await inventory(r)).toMatchObject({ hint: 1 });
    expect((await rpc(r, 'get_my_progress')).xp).toBe(5);

    const q = await newPlayer();
    await priv(`insert into public.daily_claims (player_id, day, streak) values ($1, $2::date - 2, 9)`, [q, today]);
    expect(await rpc(q, 'daily_status')).toMatchObject({ streak: 1, reward: { coins: 10 } });
    await expect(exec(q, `insert into public.daily_claims (player_id, day, streak) values ($1, current_date, 1)`, [q])).rejects.toThrow();
  });
});

describe('missions définies par l’équipe', () => {
  beforeAll(enableAll);
  const insertMission = (uid: string, m: Json) =>
    q1<{ id: string }>(
      uid,
      `insert into public.missions (period, metric, target, title_fr, title_en, reward_xp, reward_coins, reward_items, is_active)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9) returning id`,
      [m.period ?? 'daily', m.metric ?? 'correct_answers', m.target ?? 3, m.title_fr ?? 'Mission de test', m.title_en ?? 'Test mission', m.xp ?? 0, m.coins ?? 0, JSON.stringify(m.items ?? {}), m.active ?? true],
    );

  it('droits : administrateur écrit, modérateur lit, joueur ne lit pas la table ; démo et récompenses invalides refusées', async () => {
    await expect(insertMission(moderator, {})).rejects.toThrow();
    const p = await newPlayer();
    await expect(insertMission(p, {})).rejects.toThrow();
    const { id } = await insertMission(admin, { active: false });
    expect((await exec(moderator, 'select id from public.missions where id = $1', [id])).rows).toHaveLength(1);
    expect((await exec(p, 'select id from public.missions')).rows).toHaveLength(0);
    await expect(insertMission(admin, { items: { inconnu: 1 } })).rejects.toThrow(/mission_invalid_reward/);
    await expect(insertMission(admin, { items: { hint: 0.5 } })).rejects.toThrow(/mission_invalid_reward/);
    await expect(insertMission(admin, { title_fr: '[DÉMO] Mission' })).rejects.toThrow(/demo_content_forbidden/);
    const audit = await priv(`select action from public.audit_logs where target_type = 'missions' and target_id = $1`, [id]);
    expect(audit.length).toBeGreaterThan(0);
  });

  it('progression calculée par le serveur, réclamation unique par période', async () => {
    const daily = await insertMission(admin, { target: 3, coins: 20, items: { fifty_fifty: 1 }, title_fr: 'Trois bonnes réponses' });
    const weekly = await insertMission(admin, { period: 'weekly', metric: 'attempts_played', target: 2, xp: 30, title_fr: 'Deux parties' });
    await insertMission(admin, { active: false, title_fr: 'Inactive' });
    const p = await newPlayer();
    const status = async () => {
      const s = await rpc(p, 'missions_status');
      return Object.fromEntries((s.missions as Json[]).map((m) => [m.id, m]));
    };
    const s0 = await status();
    expect(s0[daily.id]).toMatchObject({ progress: 0, target: 3, claimed: false, reward: { coins: 20, items: { fifty_fifty: 1 } } });
    expect(Object.values(s0).some((m) => m.title.fr === 'Inactive')).toBe(false);
    await expect(rpc(p, 'mission_claim', [daily.id])).rejects.toThrow(/mission_incomplete/);

    const { attempt } = await rpc(p, 'quiz_start_adventure', [plain, randomUUID()]);
    for (const ok of [true, true, false, true, true]) await play(p, attempt.id, ok);
    const s1 = await status();
    expect(s1[daily.id].progress).toBe(3); // plafonné à l'objectif
    expect(s1[weekly.id].progress).toBe(1);
    await rpc(p, 'mission_claim', [daily.id]);
    expect((await status())[daily.id].claimed).toBe(true);
    await expect(rpc(p, 'mission_claim', [daily.id])).rejects.toThrow(/mission_already_claimed/);
    expect(await inventory(p)).toMatchObject({ fifty_fifty: 1 });
    await expect(rpc(p, 'mission_claim', [weekly.id])).rejects.toThrow(/mission_incomplete/);
    await expect(rpc(p, 'mission_claim', [randomUUID()])).rejects.toThrow(/mission_not_found/);
  });
});

describe('historique des transactions', () => {
  beforeAll(enableAll);

  it('XP, Quiz Coins et objets, du plus récent au plus ancien, propres au joueur', async () => {
    const p = await newPlayer();
    await giveCoins(p, 100);
    await rpc(p, 'shop_buy', ['hint', randomUUID()]);
    const tx = (await rpc(p, 'get_my_transactions', [10, 0])) as unknown as Json[];
    expect(tx.map((x) => [x.kind, x.item_key, x.amount, x.reason])).toEqual(
      expect.arrayContaining([
        ['coins', null, 100, 'test_reward'],
        ['coins', null, -30, 'shop_purchase'],
        ['item', 'hint', 1, 'shop_purchase'],
      ]),
    );
    expect(tx).toHaveLength(3);
    expect(await rpc(p, 'get_my_transactions', [1, 0])).toHaveLength(1);
    const other = await newPlayer();
    expect(await rpc(other, 'get_my_transactions', [10, 0])).toEqual([]);
  });
});
