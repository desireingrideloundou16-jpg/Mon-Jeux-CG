import { randomUUID } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from './support/db';
import { validateIndependently } from './support/editorial';
import { loadTestBoundaries } from './support/playable';

/**
 * Migration 0021 : duel en direct, départage, défi du jour (tirage équilibré, classement,
 * historique), difficulté par catégorie, classement collectif des régions, ligues (montée,
 * maintien, relégation), thèmes et archives de saison, tableau à élimination directe,
 * Coupe, titres honorifiques. Base SANS `devlocal`. Données et barèmes de TEST uniquement.
 */
let t: TestDb;
let admin: string;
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
const err = (p: Promise<unknown>) => p.then(() => 'ok', (e: Error) => e.message);
const setting = (key: string, value: unknown) => priv('update public.app_settings set value = $2 where key = $1', [key, JSON.stringify(value)]);
const coins = async (uid: string) => (await rpc(uid, 'get_my_progress')).coins as number;
const notes = async (uid: string, kind: string) =>
  (await priv<{ data: Json }>('select data from public.notifications where player_id = $1 and kind = $2 order by created_at, id', [uid, kind])).map((r) => r.data);
const hour = 3_600_000;
const iso = (ms: number) => new Date(Date.now() + ms).toISOString();

async function member(email: string, role: string) {
  const id = await t.createUser(email);
  await t.db.query(`insert into public.admin_members (user_id, role, status) values ($1, $2::public.admin_role, 'active')`, [id, role]);
  return id;
}
const pseudo = new Map<string, string>();
async function newPlayer(region = 'CE') {
  const i = n();
  const id = await t.createUser(`mc${i}@example.test`);
  await t.as(id, () => t.db.query(`select public.create_my_profile($1, $2, 'fr')`, [`Mc_${i}`, region]));
  pseudo.set(id, `Mc_${i}`);
  return id;
}
async function newQuestion(category: string, difficulty = 'easy') {
  const i = n();
  const { id } = await q1<{ id: string }>(
    admin,
    `insert into public.questions (format, difficulty, category_key, region_code, origin, prompt_fr, prompt_en, explanation_fr, explanation_en, fact_fr, fact_en)
     values ('mcq', $2, $1, 'CE', 'human', $3, $4, 'Explication de test.', 'Test explanation.', 'Fait de test.', 'Test fact.') returning id`,
    [category, difficulty, `Question de test ${i} ?`, `Test question ${i}?`],
  );
  for (let p = 1; p <= 4; p++)
    await exec(admin, 'insert into public.question_options (question_id, position, label_fr, label_en, is_correct) values ($1, $2, $3, $4, $5)', [
      id, p, `Proposition ${p}`, `Option ${p}`, p === 1,
    ]);
  await exec(admin, 'insert into public.question_sources (question_id, source_id) values ($1, $2)', [id, sourceId]);
  // Circuit éditorial réel : avis et validation par d'autres membres que l'auteur (migration 0031).
  await validateIndependently(t, id);
  return id;
}
async function play(uid: string, attempt: string, pattern: boolean[]) {
  let last: Json = {};
  for (const ok of pattern) {
    const nx = await rpc(uid, 'quiz_next_question', [attempt]);
    const pos = nx.question.position as number;
    const [k] = await priv<{ c: string; o: string[] }>('select correct_option_id c, option_order o from public.quiz_attempt_questions where attempt_id = $1 and position = $2', [attempt, pos]);
    last = await rpc(uid, 'quiz_submit_answer', [attempt, pos, ok ? k!.c : k!.o.find((x) => x !== k!.c)!]);
  }
  return last;
}
async function tournament(fields: Json) {
  const cols = Object.keys(fields);
  const { id } = await q1<{ id: string }>(
    admin,
    `insert into public.tournaments (${cols.join(', ')}) values (${cols.map((_, i) => `$${i + 1}`).join(', ')}) returning id`,
    cols.map((c) => (typeof fields[c] === 'object' && fields[c] !== null && !Array.isArray(fields[c]) ? JSON.stringify(fields[c]) : fields[c])),
  );
  return id;
}
const duelOf = async (uid: string, id: string) => ((await rpc(uid, 'duel_list')).duels as Json[]).find((d) => d.id === id)!;

beforeAll(async () => {
  t = await createTestDb();
  admin = await member('admin.mc@example.test', 'admin');
  sourceId = (await q1<{ id: string }>(admin, `insert into public.content_sources (kind, title) values ('book', 'Source de test') returning id`)).id;
  await loadTestBoundaries(t, sourceId);
  for (let i = 0; i < 14; i++) await newQuestion('geography');
  for (let i = 0; i < 4; i++) await newQuestion('history');
  for (let i = 0; i < 3; i++) await newQuestion('history', 'medium');
  for (let i = 0; i < 3; i++) await newQuestion('music');
  await setting('calendar_rules', { timezone: 'Africa/Douala', week_starts_on: 1 });
  await setting('daily_challenge_rules', { question_count: 3, reward_xp: 0, reward_coins: 20 });
  await setting('category_quiz_rules', { question_count: 3, pass_threshold: null });
  await setting('duel_rules', { question_count: 3, expiry_hours: 48, max_pending: 5, win_xp: 0, win_coins: 15 });
}, 90_000);

// =========================================================================================
describe('duel en direct', () => {
  it('désactivé par défaut ; invitation, créneau commun, bonus de rapidité, forfait par abandon', async () => {
    const [a, b] = [await newPlayer(), await newPlayer()];
    expect((await rpc(a, 'quiz_modes')).live_duel).toBe(false);
    expect(await err(rpc(a, 'duel_challenge', [pseudo.get(b), null, 'live', randomUUID()]))).toContain('live_duels_disabled');
    await setting('live_duel_rules', { invite_seconds: 120, countdown_seconds: 5, max_duration_seconds: 120, speed_max_ratio: 0.5 });
    expect((await rpc(a, 'quiz_modes')).live_duel).toBe(true);
    expect(await err(rpc(a, 'duel_challenge', ['  ', null, 'live', randomUUID()]))).toContain('opponent_required');
    const req = randomUUID();
    const ch = await rpc(a, 'duel_challenge', [pseudo.get(b), null, 'live', req]);
    expect(ch.duel).toMatchObject({ format: 'live', status: 'pending', role: 'challenger' });
    expect(ch.attempt).toBeNull();
    expect((await rpc(a, 'duel_challenge', [pseudo.get(b), null, 'live', req])).duel.id).toBe(ch.duel.id); // répétition réseau
    expect(await err(rpc(a, 'duel_challenge', [pseudo.get(b), null, 'live', randomUUID()]))).toContain('duel_already_pending');
    expect((await notes(b, 'duel_challenge')).at(-1)).toMatchObject({ duel_id: ch.duel.id, format: 'live', pseudonym: pseudo.get(a) });

    const acc = await rpc(b, 'duel_accept', [ch.duel.id, randomUUID()]);
    expect(acc.duel).toMatchObject({ status: 'active', format: 'live' });
    expect(new Date(acc.duel.live_starts_at).getTime()).toBeGreaterThan(Date.now());
    expect((await notes(a, 'duel_update')).at(-1)).toMatchObject({ state: 'accepted', duel_id: ch.duel.id });
    const live = await rpc(a, 'duel_live_state', [ch.duel.id]);
    expect(live.progress).toEqual({ mine: { answered: 0, score: 0, status: 'in_progress' }, theirs: { answered: 0, score: 0, status: 'in_progress' } });
    const aAttempt = live.duel.mine.attempt_id as string;
    // Avant le départ commun : aucune question servie.
    expect(await err(rpc(b, 'quiz_next_question', [acc.attempt.id]))).toContain('duel_not_started');
    await priv(`update public.duels set live_starts_at = now() - interval '1 second' where id = $1`, [ch.duel.id]);
    await play(b, acc.attempt.id, [true, true, false]);
    const bonus = await priv<{ s: number; p: number; b: number }>('select speed_bonus s, points p, base_points b from public.quiz_attempt_questions where attempt_id = $1 and is_correct', [acc.attempt.id]);
    expect(bonus).toHaveLength(2);
    for (const x of bonus) {
      expect(x.s).toBeGreaterThan(0); // réponse immédiate : bonus proche du maximum (50 % des points de base)
      expect(x.s).toBeLessThanOrEqual(x.b / 2);
      expect(x.p).toBe(x.b + x.s);
    }
    expect((await rpc(a, 'duel_live_state', [ch.duel.id])).progress.theirs.answered).toBe(3);
    // Le lanceur abandonne : forfait, même s'il menait.
    await rpc(a, 'quiz_abandon_attempt', [aAttempt]);
    expect(await duelOf(b, ch.duel.id)).toMatchObject({ status: 'completed', outcome: 'won', decided_by: 'forfeit' });
    expect(await coins(b)).toBe(15);
    expect((await notes(a, 'duel_result')).at(-1)).toMatchObject({ outcome: 'lost', decided_by: 'forfeit' });
  });

  it('fin du créneau : questions restantes perdues ; duel asynchrone sans bonus de rapidité', async () => {
    const [c, d] = [await newPlayer(), await newPlayer()];
    const ch = await rpc(c, 'duel_challenge', [pseudo.get(d), null, 'live', randomUUID()]);
    const acc = await rpc(d, 'duel_accept', [ch.duel.id, randomUUID()]);
    await priv(`update public.duels set live_starts_at = now() - interval '1 second' where id = $1`, [ch.duel.id]);
    const cAttempt = (await rpc(c, 'duel_live_state', [ch.duel.id])).duel.mine.attempt_id as string;
    await play(c, cAttempt, [true]);
    await priv(`update public.duels set live_ends_at = now() - interval '10 seconds' where id = $1`, [ch.duel.id]);
    const nx = await rpc(d, 'quiz_next_question', [acc.attempt.id]);
    expect(nx.attempt.status).toBe('expired');
    expect(nx.question).toBeUndefined();
    const res = await duelOf(c, ch.duel.id);
    expect(res).toMatchObject({ status: 'completed', outcome: 'won', decided_by: 'score' });
    expect(res.mine.status).toBe('expired');

    // Asynchrone : même réglage du direct, aucun bonus de rapidité.
    const as = await rpc(c, 'duel_create', [pseudo.get(d), null, randomUUID()]);
    await play(c, as.attempt.id, [true, true, true]);
    expect((await priv<{ s: number }>('select coalesce(sum(speed_bonus), 0)::int s from public.quiz_attempt_questions where attempt_id = $1', [as.attempt.id]))[0]!.s).toBe(0);
  });
});

describe('départage par question supplémentaire', () => {
  it('asynchrone : la bonne réponse l’emporte ; une seule partie ; protections', async () => {
    const [a, b, x] = [await newPlayer(), await newPlayer(), await newPlayer()];
    const s = await rpc(a, 'duel_create', [pseudo.get(b), 'geography', randomUUID()]);
    await play(a, s.attempt.id, [true, false, true]);
    expect(await err(rpc(a, 'duel_tiebreak_start', [s.duel.id, randomUUID()]))).toContain('duel_not_tiebreak');
    const acc = await rpc(b, 'duel_accept', [s.duel.id, randomUUID()]);
    await play(b, acc.attempt.id, [false, true, true]);
    const d = await duelOf(a, s.duel.id);
    expect(d).toMatchObject({ status: 'tiebreak', theirs: { score: 200 } });
    const [{ tq, ids }] = await priv<{ tq: string; ids: string[] }>('select tiebreak_question_id tq, question_ids ids from public.duels where id = $1', [s.duel.id]);
    expect(ids).not.toContain(tq);
    expect((await notes(b, 'duel_update')).at(-1)).toMatchObject({ state: 'tiebreak' });
    expect(await err(rpc(x, 'duel_tiebreak_start', [s.duel.id, randomUUID()]))).toContain('duel_not_found');
    const ta = await rpc(a, 'duel_tiebreak_start', [s.duel.id, randomUUID()]);
    await play(a, ta.attempt.id, [true]);
    expect(await err(rpc(a, 'duel_tiebreak_start', [s.duel.id, randomUUID()]))).toContain('tiebreak_already_played');
    const tb = await rpc(b, 'duel_tiebreak_start', [s.duel.id, randomUUID()]);
    expect(tb.attempt.id).not.toBe(ta.attempt.id);
    expect((await priv('select question_id from public.quiz_attempt_questions where attempt_id = $1', [tb.attempt.id]))[0]!.question_id).toBe(tq);
    await play(b, tb.attempt.id, [false]);
    expect(await duelOf(a, s.duel.id)).toMatchObject({ status: 'completed', outcome: 'won', decided_by: 'tiebreak', tiebreak: { mine: { correct: true }, theirs: { correct: false } } });
    expect(await coins(a)).toBe(15);
    // La question de départage ne compte pas dans les classements.
    const lb = await rpc(a, 'leaderboard', ['all_time', 'national', null, null, 100]);
    expect(lb.me.points).toBe(200);
  });

  it('départage non joué à l’échéance = réponse fausse ; direct : bonne réponse la plus rapide', async () => {
    const [a, b] = [await newPlayer(), await newPlayer()];
    const s = await rpc(a, 'duel_create', [pseudo.get(b), null, randomUUID()]);
    await play(a, s.attempt.id, [true, false, false]);
    const acc = await rpc(b, 'duel_accept', [s.duel.id, randomUUID()]);
    await play(b, acc.attempt.id, [true, false, false]);
    const tb = await rpc(b, 'duel_tiebreak_start', [s.duel.id, randomUUID()]);
    await play(b, tb.attempt.id, [true]);
    expect((await duelOf(a, s.duel.id)).status).toBe('tiebreak');
    await priv(`update public.duels set expires_at = now() - interval '1 minute' where id = $1`, [s.duel.id]);
    expect(await duelOf(a, s.duel.id)).toMatchObject({ status: 'completed', outcome: 'lost', decided_by: 'tiebreak' });

    // Direct, bonus de rapidité nul pour forcer l'égalité, deux bonnes réponses au départage.
    await setting('live_duel_rules', { invite_seconds: 120, countdown_seconds: 5, max_duration_seconds: 120, speed_max_ratio: 0 });
    const [e, f] = [await newPlayer(), await newPlayer()];
    const lv = await rpc(e, 'duel_challenge', [pseudo.get(f), null, 'live', randomUUID()]);
    const fa = await rpc(f, 'duel_accept', [lv.duel.id, randomUUID()]);
    await priv(`update public.duels set live_starts_at = now() - interval '1 second' where id = $1`, [lv.duel.id]);
    const ea = (await rpc(e, 'duel_live_state', [lv.duel.id])).duel.mine.attempt_id as string;
    await play(e, ea, [true, true, false]);
    await play(f, fa.attempt.id, [true, true, false]);
    expect((await duelOf(e, lv.duel.id)).status).toBe('tiebreak');
    const te = await rpc(e, 'duel_tiebreak_start', [lv.duel.id, randomUUID()]);
    await play(e, te.attempt.id, [true]);
    await priv('update public.quiz_attempt_questions set response_ms = 9000 where attempt_id = $1', [te.attempt.id]);
    const tf = await rpc(f, 'duel_tiebreak_start', [lv.duel.id, randomUUID()]);
    await play(f, tf.attempt.id, [true]);
    expect(await duelOf(f, lv.duel.id)).toMatchObject({ status: 'completed', outcome: 'won', decided_by: 'tiebreak' });
    await setting('live_duel_rules', { invite_seconds: 120, countdown_seconds: 5, max_duration_seconds: 120, speed_max_ratio: 0.5 });
  });

  it('statistiques de duels', async () => {
    const [a, b, c] = [await newPlayer(), await newPlayer(), await newPlayer()];
    for (const [opp, mine, theirs] of [[b, [true, true, true], [false, false, false]], [c, [true, true, false], [true, false, false]]] as const) {
      const s = await rpc(a, 'duel_create', [pseudo.get(opp), 'geography', randomUUID()]);
      await play(a, s.attempt.id, [...mine]);
      const acc = await rpc(opp, 'duel_accept', [s.duel.id, randomUUID()]);
      await play(opp, acc.attempt.id, [...theirs]);
    }
    expect(await rpc(a, 'duel_stats')).toMatchObject({ played: 2, won: 2, lost: 0, draws: 0, current_streak: 2, best_streak: 2 });
    expect(await rpc(b, 'duel_stats')).toMatchObject({ played: 1, won: 0, lost: 1, current_streak: 0 });
  });
});

// =========================================================================================
describe('défi du jour', () => {
  it('tirage équilibré, classement du jour, historique, une seule participation', async () => {
    const [a, b] = [await newPlayer(), await newPlayer('LT')];
    const sa = await rpc(a, 'quiz_start_daily_challenge', [randomUUID()]);
    const mix = await priv<{ k: string }>(
      `select distinct q.category_key || '/' || q.difficulty k from public.quiz_attempt_questions aq join public.questions q on q.id = aq.question_id where aq.attempt_id = $1`,
      [sa.attempt.id],
    );
    expect(mix).toHaveLength(3); // un couple (catégorie, difficulté) différent par question
    await play(a, sa.attempt.id, [true, true, false]);
    const sb = await rpc(b, 'quiz_start_daily_challenge', [randomUUID()]);
    await play(b, sb.attempt.id, [true, true, true]);
    expect(await err(rpc(a, 'quiz_start_daily_challenge', [randomUUID()]))).toContain('daily_challenge_done');
    const rk = await rpc(a, 'daily_challenge_ranking', [null, 50]);
    expect(rk.entries.map((e: Json) => [e.pseudonym, e.rank])).toEqual([[pseudo.get(b), 1], [pseudo.get(a), 2]]);
    expect(rk.me).toMatchObject({ rank: 2 });
    expect(rk.participants).toBe(2);
    const tomorrow = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
    expect(await err(rpc(a, 'daily_challenge_ranking', [tomorrow, 50]))).toContain('invalid_request');
    const h = await rpc(a, 'daily_challenge_history', [30]);
    expect(h).toHaveLength(1);
    expect(h[0]).toMatchObject({ day: rk.day, correct: 2, total: 3, rank: 2, participants: 2, reward: { coins: 20 } });
  });
});

describe('quiz par catégorie : difficulté et statistiques', () => {
  it('difficultés jouables, partie de la difficulté choisie, refus', async () => {
    const p = await newPlayer();
    const cat = await rpc(p, 'quiz_category_catalog');
    const hist = cat.categories.find((c: Json) => c.key === 'history');
    expect(hist).toMatchObject({ available: 7, playable: true, by_difficulty: { easy: 4, medium: 3, hard: 0 }, difficulties: ['easy', 'medium'] });
    expect(cat.categories.find((c: Json) => c.key === 'geography').difficulties).toEqual(['easy']);
    const s = await rpc(p, 'quiz_start_category_level', ['history', 'medium', randomUUID()]);
    expect(s.attempt).toMatchObject({ mode: 'category', category_key: 'history', difficulty: 'medium' });
    const diffs = await priv<{ difficulty: string; time_limit_ms: number; base_points: number }>(
      'select difficulty, time_limit_ms, base_points from public.quiz_attempt_questions where attempt_id = $1', [s.attempt.id]);
    expect(diffs.every((d) => d.difficulty === 'medium' && d.time_limit_ms === 20_000 && d.base_points === 200)).toBe(true);
    await play(p, s.attempt.id, [true, false, true]);
    expect(await err(rpc(p, 'quiz_start_category_level', ['history', 'expert', randomUUID()]))).toContain('invalid_request');
    expect(await err(rpc(p, 'quiz_start_category_level', ['geography', 'hard', randomUUID()]))).toContain('not_enough_questions');
    const st = (await rpc(p, 'category_stats')).find((c: Json) => c.key === 'history');
    expect(st).toMatchObject({ answered: 3, correct: 2, accuracy: 67, games: 1, best_score: 400 });
  });
});

// =========================================================================================
describe('classement collectif des régions', () => {
  it('désactivé par défaut ; moyenne des N meilleurs (la population ne décide pas)', async () => {
    // Catégorie réservée à ce test (questions créées après le tirage du défi du jour).
    for (let i = 0; i < 3; i++) await newQuestion('sport');
    const p = await newPlayer();
    expect(await rpc(p, 'region_leaderboard', ['all_time', 'sport'])).toMatchObject({ enabled: false });
    await setting('regional_ranking_rules', { top_n: 2, min_players: 2 });
    const scores: [string, boolean[]][] = [
      ['LT', [true, true, true]], ['LT', [true, false, false]], ['LT', [true, false, false]], // top 2 : 300 + 100 → 200
      ['NO', [true, true, true]], ['NO', [true, true, true]], // 2 joueurs seulement : 300
      ['ES', [true, true, true]], // 1 joueur : effectif insuffisant
    ];
    for (const [region, pattern] of scores) {
      const pl = await newPlayer(region);
      const s = await rpc(pl, 'quiz_start_category', ['sport', randomUUID()]);
      await play(pl, s.attempt.id, pattern);
    }
    const r = await rpc(p, 'region_leaderboard', ['all_time', 'sport']);
    expect(r).toMatchObject({ enabled: true, top_n: 2, min_players: 2, my_region: 'CE' });
    expect(r.regions).toHaveLength(10);
    const by = (c: string) => r.regions.find((x: Json) => x.region_code === c);
    expect(by('NO')).toMatchObject({ rank: 1, players: 2, counted: 2, score: 300, eligible: true });
    expect(by('LT')).toMatchObject({ rank: 2, players: 3, counted: 2, score: 200, eligible: true });
    expect(by('ES')).toMatchObject({ rank: null, players: 1, eligible: false, score: 300 });
    expect(by('CE')).toMatchObject({ rank: null, players: 0 });
    expect(r.regions.slice(0, 2).map((x: Json) => x.region_code)).toEqual(['NO', 'LT']);
  });
});

describe('ligues et saisons', () => {
  it('montée, maintien, relégation ; historique ; classement de ligue ; thème ; archives', async () => {
    const [up, down, idle, stay] = [await newPlayer(), await newPlayer(), await newPlayer(), await newPlayer()];
    expect((await rpc(up, 'season_status')).league).toBe('bronze'); // départ en Bronze
    const g1 = await rpc(up, 'quiz_start_category', ['geography', randomUUID()]);
    await play(up, g1.attempt.id, [true, true, true]); // 300
    const g2 = await rpc(down, 'quiz_start_category', ['geography', randomUUID()]);
    await play(down, g2.attempt.id, [true, false, false]); // 100
    const g3 = await rpc(stay, 'quiz_start_category', ['geography', randomUUID()]);
    await play(stay, g3.attempt.id, [true, true, false]); // 200
    await priv(`update public.quiz_attempts set finished_at = now() - interval '20 days' where id = any($1)`, [[g1.attempt.id, g2.attempt.id, g3.attempt.id]]);
    await priv(`insert into public.player_leagues (player_id, league, since_season) values ($1, 'gold', 1), ($2, 'silver', 1), ($3, 'silver', 1)`, [down, idle, stay]);
    await setting('league_rules', { maintenance_points: [0, 50, 150, 300, 600, 1200] });
    await setting('season_rules', {
      start_at: new Date(Date.now() - 31 * 86_400_000).toISOString(), length_days: 30,
      league_thresholds: [0, 100, 250, 500, 1000, 2000], league_rewards: {}, hall_of_fame_size: 3,
    });
    const s = await rpc(up, 'season_status');
    expect(s).toMatchObject({ number: 2, league: 'silver', previous: { number: 1, league: 'bronze', movement: 'promoted', to_league: 'silver' } });
    expect(s.promotion_points).toBe(250);
    expect(s.maintenance_points).toBe(50);
    expect(s.movements_enabled).toEqual({ promotion: true, relegation: true });
    expect(s.history[0]).toMatchObject({ season: 1, from: 'bronze', to: 'silver', movement: 'promoted', points: 300 });
    expect(await rpc(down, 'season_status')).toMatchObject({ league: 'silver', history: [{ movement: 'relegated', from: 'gold', to: 'silver', points: 100 }] });
    expect(await rpc(idle, 'season_status')).toMatchObject({ league: 'bronze', history: [{ movement: 'relegated', from: 'silver', points: 0 }] });
    expect(await rpc(stay, 'season_status')).toMatchObject({ league: 'silver', history: [{ movement: 'maintained', points: 200 }] });
    expect((await notes(up, 'league_changed')).at(-1)).toMatchObject({ season: 1, from: 'bronze', to: 'silver', movement: 'promoted' });
    expect(await notes(stay, 'league_changed')).toEqual([]);
    // Classement de ligue : uniquement les joueurs de la même ligue (Argent).
    const g4 = await rpc(up, 'quiz_start_category', ['geography', randomUUID()]);
    await play(up, g4.attempt.id, [true, false, false]);
    const lg = await rpc(up, 'leaderboard', ['season', 'league', null, null, 50]);
    expect(lg.league).toBe('silver');
    expect(lg.entries.map((e: Json) => e.pseudonym)).toEqual([pseudo.get(up)]);
    // Archives.
    const arch = await rpc(up, 'season_archive', [null, 50]);
    expect(arch.seasons[0]).toMatchObject({ number: 1, champion: { pseudonym: pseudo.get(up), points: 300 }, mine: { national_rank: 1, movement: 'promoted' } });
    const one = await rpc(down, 'season_archive', [1, 50]);
    expect(one.entries.map((e: Json) => [e.pseudonym, e.rank])).toEqual([[pseudo.get(up), 1], [pseudo.get(stay), 2], [pseudo.get(down), 3]]);
    expect(await err(rpc(up, 'season_archive', [9, 50]))).toContain('season_not_found');
    // Thème de saison : administrateur seulement ; jamais pour une saison close.
    expect(await err(rpc(up, 'admin_season_theme_save', [2, 'history', 'history', 'Saison de l’histoire', 'History season', null, null]))).toContain('forbidden');
    expect(await err(rpc(admin, 'admin_season_theme_save', [1, 'history', 'history', 'Saison de l’histoire', 'History season', null, null]))).toContain('season_closed');
    await rpc(admin, 'admin_season_theme_save', [2, 'history', 'history', 'Saison de l’histoire', 'History season', 'Questions d’histoire à l’honneur.', null]);
    expect((await rpc(up, 'season_status')).theme).toMatchObject({ theme: 'history', category_key: 'history', name: { fr: 'Saison de l’histoire' } });
    // Mouvements écrits par le serveur seulement.
    await exec(up, `update public.player_leagues set league = 'legend' where player_id = $1`, [up]); // aucune ligne modifiable (RLS)
    expect(await rpc(up, 'season_status')).toMatchObject({ league: 'silver' });
  });
});

// =========================================================================================
describe('tournoi à élimination directe et Coupe du Cameroun', () => {
  it('qualification, tableau, forfait, départage, champion, trophée, Coupe et titre', async () => {
    await priv(`insert into public.badges (key, kind, rarity, name_fr, name_en, is_active) values ('test_trophee', 'trophy', 'epic', 'Trophée de test', 'Test trophy', true)`);
    const id = await tournament({
      kind: 'tournament', format: 'knockout', bracket_size: 4, round_hours: 24, edition: 1,
      name_fr: 'Tournoi à élimination', name_en: 'Knockout tournament', question_count: 4, category_key: 'geography',
      starts_at: iso(-hour), ends_at: iso(hour), is_published: true, champion_badge: 'test_trophee',
      rewards: JSON.stringify([{ rank_from: 1, rank_to: 1, coins: 100 }, { rank_from: 2, rank_to: 2, coins: 50 }, { rank_from: 3, rank_to: 4, coins: 20 }]),
    });
    const ps = [await newPlayer(), await newPlayer('LT'), await newPlayer(), await newPlayer('NO'), await newPlayer()];
    const patterns = [[true, true, true, true], [true, true, true, false], [true, true, false, false], [true, false, false, false], [false, false, false, false]];
    for (const [i, p] of ps.entries()) {
      const s = await rpc(p, 'quiz_start_tournament', [id, randomUUID()]);
      await play(p, s.attempt.id, patterns[i]!);
    }
    const [s1, s2, s3, s4, s5] = ps as [string, string, string, string, string];
    await priv(`update public.tournaments set ends_at = now() - interval '1 minute' where id = $1`, [id]);
    let st = await rpc(s1, 'tournament_standings', [id, 50]);
    expect(st.tournament).toMatchObject({ state: 'knockout', format: 'knockout', in_bracket: true, eliminated: false });
    expect(st.rounds).toBe(2);
    expect(st.matches.map((m: Json) => [m.round, m.a, m.b, m.seed_a, m.seed_b])).toEqual([
      [1, pseudo.get(s1), pseudo.get(s4), 1, 4],
      [1, pseudo.get(s2), pseudo.get(s3), 2, 3],
    ]);
    expect(st.entries.find((e: Json) => e.pseudonym === pseudo.get(s5))).toMatchObject({ rank: 5, round_reached: 0 });
    expect((await notes(s1, 'tournament_match')).at(-1)).toMatchObject({ round: 1, pseudonym: pseudo.get(s4) });
    const myMatch = async (p: string) => (await rpc(p, 'tournament_standings', [id, 50])).tournament.my_match;
    const m1 = await myMatch(s1);
    expect(await err(rpc(s5, 'tournament_match_play', [m1.id, randomUUID()]))).toContain('match_not_found');
    expect(await err(rpc(s1, 'duel_accept', [m1.duel_id, randomUUID()]))).toContain('duel_not_found');
    // Match 1 : 1 contre 4.
    const a1 = await rpc(s1, 'tournament_match_play', [m1.id, randomUUID()]);
    await play(s1, a1.attempt.id, [true, true, false, false]);
    expect(await err(rpc(s1, 'tournament_match_play', [m1.id, randomUUID()]))).toContain('match_already_played');
    const a4 = await rpc(s4, 'tournament_match_play', [m1.id, randomUUID()]);
    await play(s4, a4.attempt.id, [true, false, false, false]);
    // Match 2 : 3 ne joue pas avant l'échéance → forfait.
    const m2 = await myMatch(s2);
    const a2 = await rpc(s2, 'tournament_match_play', [m2.id, randomUUID()]);
    await play(s2, a2.attempt.id, [false, false, false, false]);
    await priv(`update public.duels set expires_at = now() - interval '1 minute' where id = $1`, [m2.duel_id]);
    st = await rpc(s3, 'tournament_standings', [id, 50]);
    expect(st.matches.filter((m: Json) => m.round === 1).map((m: Json) => [m.winner, m.decided_by])).toEqual([
      [pseudo.get(s1), 'score'], [pseudo.get(s2), 'forfeit'],
    ]);
    expect(st.tournament).toMatchObject({ eliminated: true, my_rank: 3 });
    const fin = st.matches.find((m: Json) => m.round === 2);
    expect([fin.a, fin.b]).toEqual([pseudo.get(s1), pseudo.get(s2)]);
    // Finale : égalité → question supplémentaire.
    const f1 = await myMatch(s1);
    const fa = await rpc(s1, 'tournament_match_play', [f1.id, randomUUID()]);
    await play(s1, fa.attempt.id, [true, false, false, false]);
    const fb = await rpc(s2, 'tournament_match_play', [f1.id, randomUUID()]);
    await play(s2, fb.attempt.id, [false, true, false, false]);
    expect((await duelOf(s1, f1.duel_id)).status).toBe('tiebreak');
    const t1 = await rpc(s1, 'duel_tiebreak_start', [f1.duel_id, randomUUID()]);
    await play(s1, t1.attempt.id, [true]);
    const t2 = await rpc(s2, 'duel_tiebreak_start', [f1.duel_id, randomUUID()]);
    await play(s2, t2.attempt.id, [false]);
    st = await rpc(s1, 'tournament_standings', [id, 50]);
    expect(st.tournament.state).toBe('closed');
    expect(st.entries.map((e: Json) => [e.pseudonym, e.rank])).toEqual([
      [pseudo.get(s1), 1], [pseudo.get(s2), 2], [pseudo.get(s3), 3], [pseudo.get(s4), 3], [pseudo.get(s5), 5],
    ]);
    // Récompenses du tournoi seulement (pas de prime de duel pour un match de tableau).
    expect([await coins(s1), await coins(s2), await coins(s3), await coins(s4), await coins(s5)]).toEqual([100, 50, 20, 20, 0]);
    expect(await priv('select badge_key from public.player_badges where player_id = $1', [s1])).toEqual([{ badge_key: 'test_trophee' }]);
    const hof = await rpc(s5, 'hall_of_fame');
    expect(hof.tournaments.find((x: Json) => x.id === id)).toMatchObject({ edition: 1, format: 'knockout', champions: [{ rank: 1, pseudonym: pseudo.get(s1) }, { rank: 2 }, { rank: 3 }, { rank: 3 }] });

    // Coupe : qualifiés = 2 premiers du tournoi ; champion → titre honorifique.
    const cup = await tournament({
      kind: 'cup', name_fr: 'Coupe du Cameroun de test', name_en: 'Test Cameroon Cup', question_count: 3, category_key: 'geography',
      starts_at: iso(-hour), ends_at: iso(hour), is_published: true, qualifier_ids: `{${id}}`, qualifiers_per_tournament: 2,
    });
    expect(await err(rpc(s3, 'tournament_join', [cup]))).toContain('tournament_not_eligible');
    for (const [p, pat] of [[s1, [true, true, true]], [s2, [true, false, false]]] as const) {
      const s = await rpc(p, 'quiz_start_tournament', [cup, randomUUID()]);
      await play(p, s.attempt.id, [...pat]);
    }
    await priv(`update public.tournaments set ends_at = now() - interval '1 minute' where id = $1`, [cup]);
    await rpc(s1, 'tournament_standings', [cup, 50]);
    expect(await priv('select title_key from public.player_titles where player_id = $1', [s1])).toEqual([{ title_key: 'cup_champion' }]);
    expect((await notes(s1, 'title_earned')).at(-1)).toMatchObject({ title: 'cup_champion' });
    expect((await rpc(s4, 'hall_of_fame')).titles).toEqual([
      expect.objectContaining({ key: 'cup_champion', holders: [expect.objectContaining({ pseudonym: pseudo.get(s1) })] }),
    ]);
  });

  it('format figé après le premier départ', async () => {
    const id = await tournament({
      kind: 'tournament', format: 'knockout', bracket_size: 2, round_hours: 12, name_fr: 'Tournoi figé', name_en: 'Locked tournament',
      question_count: 2, starts_at: iso(-hour), ends_at: iso(hour), is_published: true,
    });
    const p = await newPlayer();
    await rpc(p, 'quiz_start_tournament', [id, randomUUID()]);
    expect(await err(exec(admin, `update public.tournaments set bracket_size = 8 where id = $1`, [id]))).toContain('tournament_started');
    await exec(admin, `update public.tournaments set bracket_started_at = now() where id = $1`, [id]);
    expect((await priv('select bracket_started_at from public.tournaments where id = $1', [id]))[0]!.bracket_started_at).toBeNull();
  });
});

// =========================================================================================
describe('titres honorifiques', () => {
  it('non attribués sans critères ; attribution automatique et vérifiable ; Légende', async () => {
    const p = await newPlayer();
    const s0 = await rpc(p, 'quiz_start_category', ['history', randomUUID()]);
    await play(p, s0.attempt.id, [true, true, true]);
    let ov = await rpc(p, 'honorary_titles_overview');
    expect(ov.map((x: Json) => x.key)).toEqual(['historian', 'geography_master', 'sport_expert', 'music_memory', 'cultural_ambassador', 'film_buff', 'legend', 'cup_champion']);
    expect(ov.find((x: Json) => x.key === 'historian')).toMatchObject({ enabled: false, min_correct: null, mine: { awarded_at: null, progress: { correct: 3, answered: 3 } } });
    expect(await priv('select * from public.player_titles where player_id = $1', [p])).toEqual([]);

    await setting('honorary_title_rules', {
      historian: { category: 'history', min_correct: 4, min_accuracy: 60 },
      geography_master: { category: 'geography', min_correct: 3, min_accuracy: 90 },
      sport_expert: { category: 'sport', min_correct: null, min_accuracy: null },
      music_memory: { category: 'music', min_correct: null, min_accuracy: null },
      cultural_ambassador: { category: 'culture', min_correct: null, min_accuracy: null },
      film_buff: { category: 'cinema', min_correct: null, min_accuracy: null },
      legend: { min_titles: 2 },
    });
    const s1 = await rpc(p, 'quiz_start_category', ['history', randomUUID()]);
    await play(p, s1.attempt.id, [true, false, false]); // 4 bonnes sur 6 : 67 % ≥ 60 %
    expect((await priv<{ title_key: string }>('select title_key from public.player_titles where player_id = $1', [p])).map((r) => r.title_key)).toEqual(['historian']);
    const g1 = await rpc(p, 'quiz_start_category', ['geography', randomUUID()]);
    await play(p, g1.attempt.id, [true, true, false]); // 2 bonnes : pas encore
    const g2 = await rpc(p, 'quiz_start_category', ['geography', randomUUID()]);
    await play(p, g2.attempt.id, [true, true, true]); // 5/6 = 83 % < 90 % : refusé
    expect((await priv('select title_key from public.player_titles where player_id = $1', [p])).length).toBe(1);
    const q = await newPlayer();
    const g3 = await rpc(q, 'quiz_start_category', ['geography', randomUUID()]);
    await play(q, g3.attempt.id, [true, true, true]);
    expect((await priv<{ title_key: string }>('select title_key from public.player_titles where player_id = $1', [q])).map((r) => r.title_key)).toEqual(['geography_master']);
    const h = await rpc(q, 'quiz_start_category', ['history', randomUUID()]);
    await play(q, h.attempt.id, [true, true, true]);
    const h2 = await rpc(q, 'quiz_start_category', ['history', randomUUID()]);
    await play(q, h2.attempt.id, [true, false, false]);
    expect((await priv<{ title_key: string }>('select title_key from public.player_titles where player_id = $1 order by awarded_at, title_key', [q])).map((r) => r.title_key).sort())
      .toEqual(['geography_master', 'historian', 'legend']);
    expect((await notes(q, 'title_earned')).map((d) => d.title).sort()).toEqual(['geography_master', 'historian', 'legend']);
    ov = await rpc(p, 'honorary_titles_overview');
    expect(ov.find((x: Json) => x.key === 'historian')).toMatchObject({ enabled: true, min_correct: 4, min_accuracy: 60, holders_count: 2 });
    expect(ov.find((x: Json) => x.key === 'historian').holders[0].pseudonym).toBe(pseudo.get(p)); // ordre d'attribution
    expect(ov.find((x: Json) => x.key === 'legend')).toMatchObject({ enabled: true, min_titles: 2, mine: { progress: { titles: 1 } } });
    // Jamais écrit par un joueur.
    expect(await err(exec(p, `insert into public.player_titles (player_id, title_key, source_type) values ($1, 'legend', 'x')`, [p]))).not.toBe('ok');
  });
});
