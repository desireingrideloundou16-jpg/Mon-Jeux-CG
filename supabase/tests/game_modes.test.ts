import { randomUUID } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from './support/db';
import { validateIndependently } from './support/editorial';
import { TEST_POINT, loadTestBoundaries } from './support/playable';

/**
 * Migration 0013 : quiz par catégorie, défi quotidien, duel asynchrone. Base de test SANS le
 * schéma `devlocal` (même situation qu'un projet réel). Données et barèmes de TEST uniquement.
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
const coins = async (uid: string) => (await rpc(uid, 'get_my_progress')).coins as number;

async function member(email: string, role: string) {
  const id = await t.createUser(email);
  await t.db.query(`insert into public.admin_members (user_id, role, status) values ($1, $2::public.admin_role, 'active')`, [id, role]);
  return id;
}
const pseudo = new Map<string, string>();
async function newPlayer() {
  const i = n();
  const id = await t.createUser(`joueur${i}@example.test`);
  await t.as(id, () => t.db.query(`select public.create_my_profile($1, 'CE', 'fr')`, [`Joueur_${i}`]));
  pseudo.set(id, `Joueur_${i}`);
  return id;
}
async function newDestination() {
  const i = n();
  const { id } = await q1<{ id: string }>(
    admin,
    `insert into public.destinations (slug, region_code, categories, name_fr, name_en, summary_fr, summary_en,
       latitude, longitude, coordinates_source_id, coordinates_verified, on_map)
     values ($1, 'CE', '{tourist_site}', $2, $2, 'Résumé de test.', 'Test summary.', $3, $4, $5, true, true) returning id`,
    [`modes-test-${i}`, `Destination test ${i}`, TEST_POINT.latitude, TEST_POINT.longitude, sourceId],
  );
  await exec(admin, 'insert into public.destination_sources (destination_id, source_id) values ($1, $2)', [id, sourceId]);
  await exec(admin, `update public.destinations set status = 'published' where id = $1`, [id]);
  return id;
}
async function newQuestion(category: string, sub: string | null = null, destination: string | null = null) {
  const i = n();
  const { id } = await q1<{ id: string }>(
    admin,
    `insert into public.questions (format, difficulty, category_key, subcategory_key, destination_id, region_code, origin, prompt_fr, prompt_en,
       explanation_fr, explanation_en, fact_fr, fact_en)
     values ('mcq', 'easy', $1, $2, $3, case when $3::uuid is null then 'CE' end, 'human', $4, $5, 'Explication de test.', 'Test explanation.', 'Fait de test.', 'Test fact.') returning id`,
    [category, sub, destination, `Question de test ${i} ?`, `Test question ${i}?`],
  );
  for (let p = 1; p <= 4; p++) {
    await exec(admin, 'insert into public.question_options (question_id, position, label_fr, label_en, is_correct) values ($1, $2, $3, $4, $5)', [
      id, p, `Proposition ${p}`, `Option ${p}`, p === 1,
    ]);
  }
  await exec(admin, 'insert into public.question_sources (question_id, source_id) values ($1, $2)', [id, sourceId]);
  // Circuit éditorial réel : avis et validation par d'autres membres que l'auteur (migration 0031).
  await validateIndependently(t, id);
  return id;
}
const answerKey = async (attempt: string, pos: number) =>
  (await priv<{ correct_option_id: string; option_order: string[] }>(
    'select correct_option_id, option_order from public.quiz_attempt_questions where attempt_id = $1 and position = $2',
    [attempt, pos],
  ))[0]!;
async function play(uid: string, attempt: string, pattern: boolean[]) {
  let last: Json = {};
  for (const ok of pattern) {
    const nx = await rpc(uid, 'quiz_next_question', [attempt]);
    const pos = nx.question.position as number;
    const key = await answerKey(attempt, pos);
    last = await rpc(uid, 'quiz_submit_answer', [attempt, pos, ok ? key.correct_option_id : key.option_order.find((x) => x !== key.correct_option_id)!]);
  }
  return last;
}
const questionsOf = async (attempt: string) =>
  (await priv<{ question_id: string }>('select question_id from public.quiz_attempt_questions where attempt_id = $1 order by position', [attempt])).map((r) => r.question_id);

const RULES = {
  calendar_rules: { timezone: 'Africa/Douala', week_starts_on: 1 },
  daily_challenge_rules: { question_count: 3, reward_xp: 0, reward_coins: 20 },
  category_quiz_rules: { question_count: 3, pass_threshold: null },
  duel_rules: { question_count: 3, expiry_hours: 48, max_pending: 2, win_xp: 0, win_coins: 15 },
};
const enableAll = async () => {
  for (const [k, v] of Object.entries(RULES)) await setting(k, v);
};

beforeAll(async () => {
  t = await createTestDb();
  admin = await member('admin.modes@example.test', 'admin');
  moderator = await member('modo.modes@example.test', 'moderator');
  sourceId = (await q1<{ id: string }>(admin, `insert into public.content_sources (kind, title) values ('book', 'Source de test') returning id`)).id;
  await loadTestBoundaries(t, sourceId);
  const dest = await newDestination();
  for (let i = 0; i < 6; i++) await newQuestion('geography', null, i < 3 ? dest : null);
  for (let i = 0; i < 2; i++) await newQuestion('history');
}, 60_000);

// =========================================================================================
describe('règles NON DÉFINIES (§21) : modes désactivés par défaut', () => {
  it('valeurs en attente, rien n’est jouable', async () => {
    const rows = await priv<{ key: string; value: unknown }>(
      `select key, value from public.app_settings where key in ('daily_challenge_rules', 'category_quiz_rules', 'duel_rules') order by key`,
    );
    expect(rows).toEqual([
      { key: 'category_quiz_rules', value: { question_count: null, pass_threshold: null } },
      { key: 'daily_challenge_rules', value: { question_count: null, reward_xp: 0, reward_coins: 0 } },
      { key: 'duel_rules', value: { question_count: null, expiry_hours: null, max_pending: null, win_xp: 0, win_coins: 0 } },
    ]);
    const p = await newPlayer();
    const other = await newPlayer();
    expect(await rpc(p, 'quiz_modes')).toEqual({ daily_challenge: false, category: false, duel: false, live_duel: false });
    expect(await rpc(p, 'daily_challenge_status')).toEqual({ enabled: false });
    await expect(rpc(p, 'quiz_start_daily_challenge', [randomUUID()])).rejects.toThrow(/daily_challenge_disabled/);
    expect(await rpc(p, 'quiz_category_catalog')).toEqual({ enabled: false, categories: [] });
    await expect(rpc(p, 'quiz_start_category', ['geography', randomUUID()])).rejects.toThrow(/category_quiz_disabled/);
    await expect(rpc(p, 'duel_create', [pseudo.get(other), null, randomUUID()])).rejects.toThrow(/duels_disabled/);
    expect(await rpc(p, 'duel_list')).toMatchObject({ enabled: false, duels: [] });
    // Défi quotidien : il faut AUSSI le calendrier.
    await setting('daily_challenge_rules', RULES.daily_challenge_rules);
    expect(await rpc(p, 'daily_challenge_status')).toEqual({ enabled: false });
    await setting('daily_challenge_rules', { question_count: null, reward_xp: 0, reward_coins: 0 });
  });
});

describe('quiz par catégorie', () => {
  beforeAll(enableAll);

  it('catalogue : catégories actives, questions disponibles, jouables à partir du nombre requis', async () => {
    const p = await newPlayer();
    const cat = await rpc(p, 'quiz_category_catalog');
    expect(cat.enabled).toBe(true);
    const by = Object.fromEntries((cat.categories as Json[]).map((c) => [c.key, c]));
    expect(by.geography).toMatchObject({ available: 6, playable: true, parent_key: null });
    expect(by.history).toMatchObject({ available: 2, playable: false });
    await expect(rpc(p, 'quiz_start_category', ['history', randomUUID()])).rejects.toThrow(/not_enough_questions/);
    await expect(rpc(p, 'quiz_start_category', ['inconnue', randomUUID()])).rejects.toThrow(/category_not_available/);
  });

  it('partie de la catégorie choisie : aucune vie perdue, pas de bonus de rapidité, reprise par la même demande', async () => {
    await setting('quiz_bonus_rules', { speed_max_ratio: 0.5, streak_step_points: 0, streak_cap: 0, perfect_points: 0 });
    const p = await newPlayer();
    const req = randomUUID();
    const s = await rpc(p, 'quiz_start_category', ['geography', req]);
    expect(s.attempt).toMatchObject({ mode: 'category', category_key: 'geography', question_count: 3, pass_threshold: 0 });
    expect(await rpc(p, 'quiz_start_category', ['geography', req])).toMatchObject({ resumed: true, attempt: { id: s.attempt.id } });
    expect(await rpc(p, 'quiz_start_category', ['geography', randomUUID()])).toMatchObject({ resumed: true });
    await expect(rpc(p, 'quiz_start_category', ['history', randomUUID()])).rejects.toThrow(/attempt_in_progress/);
    const cats = await priv<{ category_key: string }>(
      'select q.category_key from public.quiz_attempt_questions aq join public.questions q on q.id = aq.question_id where aq.attempt_id = $1',
      [s.attempt.id],
    );
    expect(cats.every((c) => c.category_key === 'geography')).toBe(true);
    const end = await play(p, s.attempt.id, [true, false, false]);
    expect(end.attempt).toMatchObject({ status: 'passed', correct_count: 1, score: 100 }); // 100 = base, sans rapidité
    expect((await rpc(p, 'get_my_lives')).current).toBe(3);
    await setting('quiz_bonus_rules', { speed_max_ratio: 0, streak_step_points: 0, streak_cap: 0, perfect_points: 0 });
  });

  it('sous-catégorie et catégorie désactivée', async () => {
    await exec(admin, `insert into public.quiz_categories (key, parent_key, name_fr, name_en) values ('geo_test', 'geography', 'Sous-catégorie test', 'Test subcategory')`);
    for (let i = 0; i < 3; i++) await newQuestion('geography', 'geo_test');
    const p = await newPlayer();
    const by = Object.fromEntries(((await rpc(p, 'quiz_category_catalog')).categories as Json[]).map((c) => [c.key, c]));
    expect(by.geo_test).toMatchObject({ parent_key: 'geography', available: 3, playable: true });
    const s = await rpc(p, 'quiz_start_category', ['geo_test', randomUUID()]);
    await rpc(p, 'quiz_abandon_attempt', [s.attempt.id]);
    await exec(admin, `update public.quiz_categories set is_active = false where key = 'geography'`);
    const keys = ((await rpc(p, 'quiz_category_catalog')).categories as Json[]).map((c) => c.key);
    expect(keys).not.toContain('geography');
    expect(keys).not.toContain('geo_test'); // parent inactif
    await expect(rpc(p, 'quiz_start_category', ['geo_test', randomUUID()])).rejects.toThrow(/category_not_available/);
    await exec(admin, `update public.quiz_categories set is_active = true where key = 'geography'`);
  });
});

describe('défi quotidien', () => {
  beforeAll(enableAll);

  it('mêmes questions pour tous le même jour, une partie par jour, récompense unique de participation', async () => {
    const a = await newPlayer();
    const b = await newPlayer();
    const st = await rpc(a, 'daily_challenge_status');
    expect(st).toMatchObject({ enabled: true, question_count: 3, reward: { coins: 20, xp: 0 }, attempt: null });
    const sa = await rpc(a, 'quiz_start_daily_challenge', [randomUUID()]);
    const sb = await rpc(b, 'quiz_start_daily_challenge', [randomUUID()]);
    expect(sa.attempt).toMatchObject({ mode: 'daily_challenge', daily_day: st.day, question_count: 3 });
    expect(await questionsOf(sa.attempt.id)).toEqual(await questionsOf(sb.attempt.id));
    const end = await play(a, sa.attempt.id, [true, true, false]);
    expect(end.attempt.status).toBe('passed');
    expect(await coins(a)).toBe(20);
    await expect(rpc(a, 'quiz_start_daily_challenge', [randomUUID()])).rejects.toThrow(/daily_challenge_done/);
    expect((await rpc(a, 'daily_challenge_status')).attempt).toMatchObject({ status: 'passed', correct_count: 2 });
    // Abandon : pas de récompense, et pas de seconde chance le même jour.
    await rpc(b, 'quiz_abandon_attempt', [sb.attempt.id]);
    expect(await coins(b)).toBe(0);
    await expect(rpc(b, 'quiz_start_daily_challenge', [randomUUID()])).rejects.toThrow(/daily_challenge_done/);
    // Le tirage est conservé : visible par l'équipe, pas par les joueurs.
    expect((await exec(a, 'select day from public.daily_challenges')).rows).toEqual([]);
    expect((await exec(moderator, 'select day from public.daily_challenges')).rows).toHaveLength(1);
    const adminView = await rpc(moderator, 'admin_modes_status');
    expect(adminView).toMatchObject({ timezone: 'Africa/Douala', today: st.day, today_players: 2 });
    expect(adminView.today_questions).toHaveLength(3);
    await expect(rpc(a, 'admin_modes_status')).rejects.toThrow(/forbidden/);
  });
});

describe('duel asynchrone', () => {
  beforeAll(enableAll);
  const duelOf = async (uid: string, id: string) => ((await rpc(uid, 'duel_list')).duels as Json[]).find((d) => d.id === id)!;

  it('défi par pseudonyme, mêmes questions, résultat caché jusqu’à la fin, récompense du vainqueur', async () => {
    await setting('quiz_bonus_rules', { speed_max_ratio: 0.5, streak_step_points: 0, streak_cap: 0, perfect_points: 0 });
    const a = await newPlayer();
    const b = await newPlayer();
    await expect(rpc(a, 'duel_create', [pseudo.get(a), null, randomUUID()])).rejects.toThrow(/opponent_invalid/);
    await expect(rpc(a, 'duel_create', ['Personne_Inconnue', null, randomUUID()])).rejects.toThrow(/opponent_not_found/);
    const req = randomUUID();
    const c = await rpc(a, 'duel_create', [pseudo.get(b)!.toUpperCase(), 'geography', req]);
    expect(c.duel).toMatchObject({ role: 'challenger', opponent: pseudo.get(b), status: 'pending', question_count: 3, outcome: null });
    expect(c.attempt).toMatchObject({ mode: 'duel', duel_id: c.duel.id });
    expect(await rpc(a, 'duel_create', [pseudo.get(b), 'geography', req])).toMatchObject({ resumed: true, duel: { id: c.duel.id } });
    const endA = await play(a, c.attempt.id, [true, true, false]);
    expect(endA.attempt.score).toBe(200); // pas de bonus de rapidité en duel
    await expect(rpc(a, 'duel_create', [pseudo.get(b), null, randomUUID()])).rejects.toThrow(/duel_already_pending/);

    const inbox = await duelOf(b, c.duel.id);
    expect(inbox).toMatchObject({ role: 'opponent', opponent: pseudo.get(a), status: 'pending', mine: null, theirs: null });
    const acc = await rpc(b, 'duel_accept', [c.duel.id, randomUUID()]);
    expect(await questionsOf(acc.attempt.id)).toEqual(await questionsOf(c.attempt.id));
    expect((await duelOf(a, c.duel.id)).theirs).toBeNull(); // l'adversaire joue encore
    await play(b, acc.attempt.id, [true, false, false]);

    const va = await duelOf(a, c.duel.id);
    const vb = await duelOf(b, c.duel.id);
    expect(va).toMatchObject({ status: 'completed', outcome: 'won', mine: { score: 200 }, theirs: { score: 100 } });
    expect(vb).toMatchObject({ status: 'completed', outcome: 'lost' });
    expect(await coins(a)).toBe(15);
    expect(await coins(b)).toBe(0);
    // Un tiers ne voit pas ce duel.
    const x = await newPlayer();
    expect((await exec(x, 'select id from public.duels')).rows).toEqual([]);
    await expect(rpc(x, 'duel_accept', [c.duel.id, randomUUID()])).rejects.toThrow(/duel_not_found/);
    await setting('quiz_bonus_rules', { speed_max_ratio: 0, streak_step_points: 0, streak_cap: 0, perfect_points: 0 });
  });

  it('égalité, refus, expiration et limite de défis en attente', async () => {
    const a = await newPlayer();
    const b = await newPlayer();
    const c = await newPlayer();
    const d = await newPlayer();
    // Égalité de score : question supplémentaire (0021) ; ici aucun des deux ne la réussit → nul.
    const t1 = await rpc(a, 'duel_create', [pseudo.get(b), null, randomUUID()]);
    await play(a, t1.attempt.id, [true, false, false]);
    const acc = await rpc(b, 'duel_accept', [t1.duel.id, randomUUID()]);
    await play(b, acc.attempt.id, [false, true, false]);
    expect(await duelOf(a, t1.duel.id)).toMatchObject({ status: 'tiebreak', outcome: null });
    for (const p of [a, b]) {
      const tb = await rpc(p, 'duel_tiebreak_start', [t1.duel.id, randomUUID()]);
      expect(tb.attempt).toMatchObject({ is_tiebreak: true, question_count: 1 });
      await play(p, tb.attempt.id, [false]);
    }
    expect(await duelOf(a, t1.duel.id)).toMatchObject({ status: 'completed', outcome: 'draw', decided_by: 'tiebreak' });
    expect(await coins(a)).toBe(0);
    // Refus.
    const t2 = await rpc(a, 'duel_create', [pseudo.get(c), null, randomUUID()]);
    await rpc(a, 'quiz_abandon_attempt', [t2.attempt.id]);
    await expect(rpc(a, 'duel_decline', [t2.duel.id])).rejects.toThrow(/duel_not_pending/); // seul l'adversaire refuse
    expect(await rpc(c, 'duel_decline', [t2.duel.id])).toMatchObject({ status: 'declined', outcome: 'no_contest' });
    // Expiration.
    const t3 = await rpc(a, 'duel_create', [pseudo.get(d), null, randomUUID()]);
    await rpc(a, 'quiz_abandon_attempt', [t3.attempt.id]);
    await priv(`update public.duels set expires_at = now() - interval '1 minute' where id = $1`, [t3.duel.id]);
    await expect(rpc(d, 'duel_accept', [t3.duel.id, randomUUID()])).rejects.toThrow(/duel_expired/);
    expect(await duelOf(a, t3.duel.id)).toMatchObject({ status: 'expired', outcome: 'no_contest' });
    // Limite de défis en attente (2 dans ce test).
    const e = await newPlayer();
    const f = await newPlayer();
    const g = await newPlayer();
    for (const opp of [e, f]) {
      const tt = await rpc(a, 'duel_create', [pseudo.get(opp), null, randomUUID()]);
      await rpc(a, 'quiz_abandon_attempt', [tt.attempt.id]);
    }
    await expect(rpc(a, 'duel_create', [pseudo.get(g), null, randomUUID()])).rejects.toThrow(/too_many_duels/);
  });

  it('adversaire au hasard : seulement parmi les joueurs actifs', async () => {
    const lonely = await newPlayer();
    await priv(`update public.quiz_attempts set finished_at = now() - interval '40 days' where finished_at is not null`);
    await expect(rpc(lonely, 'duel_create', [null, null, randomUUID()])).rejects.toThrow(/no_opponent_available/);
    const active = await newPlayer();
    const s = await rpc(active, 'quiz_start_category', ['geography', randomUUID()]);
    await play(active, s.attempt.id, [true, true, true]);
    const r = await rpc(lonely, 'duel_create', ['  ', null, randomUUID()]);
    expect(r.duel.opponent).toBe(pseudo.get(active));
  });
});
