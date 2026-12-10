import { beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from './support/db';
import { validateIndependently } from './support/editorial';
import { loadTestBoundaries } from './support/playable';

/**
 * Migration 0015 : classements, saisons et ligues, tournois, championnats régionaux, Coupe,
 * interrégional, Hall of Fame. Base de test SANS `devlocal`. Données et barèmes de TEST.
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
const uuid = () => crypto.randomUUID();

async function member(email: string, role: string) {
  const id = await t.createUser(email);
  await t.db.query(`insert into public.admin_members (user_id, role, status) values ($1, $2::public.admin_role, 'active')`, [id, role]);
  return id;
}
const pseudo = new Map<string, string>();
async function newPlayer(region = 'CE') {
  const i = n();
  const id = await t.createUser(`compet${i}@example.test`);
  await t.as(id, () => t.db.query(`select public.create_my_profile($1, $2, 'fr')`, [`Compet_${i}`, region]));
  pseudo.set(id, `Compet_${i}`);
  return id;
}
async function newQuestion(category: string) {
  const i = n();
  const { id } = await q1<{ id: string }>(
    admin,
    `insert into public.questions (format, difficulty, category_key, region_code, origin, prompt_fr, prompt_en, explanation_fr, explanation_en, fact_fr, fact_en)
     values ('mcq', 'easy', $1, 'CE', 'human', $2, $3, 'Explication de test.', 'Test explanation.', 'Fait de test.', 'Test fact.') returning id`,
    [category, `Question de test ${i} ?`, `Test question ${i}?`],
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
  for (const ok of pattern) {
    const nx = await rpc(uid, 'quiz_next_question', [attempt]);
    const pos = nx.question.position as number;
    const [key] = await priv<{ c: string; o: string[] }>('select correct_option_id c, option_order o from public.quiz_attempt_questions where attempt_id = $1 and position = $2', [attempt, pos]);
    await rpc(uid, 'quiz_submit_answer', [attempt, pos, ok ? key!.c : key!.o.find((x) => x !== key!.c)!]);
  }
}
/** Partie de catégorie menée à son terme (score = 100 par bonne réponse « facile »). */
async function categoryGame(uid: string, category: string, pattern: boolean[]) {
  const s = await rpc(uid, 'quiz_start_category', [category, uuid()]);
  await play(uid, s.attempt.id, pattern);
  return s.attempt.id as string;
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
const hour = 3_600_000;
const iso = (ms: number) => new Date(Date.now() + ms).toISOString();
const err = (p: Promise<unknown>) => p.then(() => 'ok', (e: Error) => e.message);

beforeAll(async () => {
  t = await createTestDb();
  admin = await member('admin.compet@example.test', 'admin');
  moderator = await member('modo.compet@example.test', 'moderator');
  sourceId = (await q1<{ id: string }>(admin, `insert into public.content_sources (kind, title) values ('book', 'Source de test') returning id`)).id;
  await loadTestBoundaries(t, sourceId);
  for (let i = 0; i < 4; i++) await newQuestion('geography');
  for (let i = 0; i < 3; i++) await newQuestion('history');
  await setting('calendar_rules', { timezone: 'Africa/Douala', week_starts_on: 1 });
  await setting('category_quiz_rules', { question_count: 3, pass_threshold: null });
}, 60_000);

describe('classements', () => {
  it('national, régional, catégorie ; semaine et permanent ; égalités au même rang', async () => {
    const a = await newPlayer('CE');
    const b = await newPlayer('LT');
    const c = await newPlayer('CE');
    await categoryGame(a, 'geography', [true, true, true]); // 300
    await categoryGame(b, 'geography', [true, true, false]); // 200
    await categoryGame(c, 'history', [true, true, false]); // 200
    const nat = await rpc(a, 'leaderboard', ['weekly', 'national', null, null, 50]);
    const mine = (r: Json) => r.entries.filter((e: Json) => [a, b, c].map((x) => pseudo.get(x)).includes(e.pseudonym));
    expect(mine(nat).map((e: Json) => [e.pseudonym, e.rank, e.points]).sort()).toEqual([
      [pseudo.get(a), 1, 300], [pseudo.get(b), 2, 200], [pseudo.get(c), 2, 200],
    ].sort());
    expect(nat.me).toEqual({ rank: 1, points: 300, previous_rank: null }); // aucune partie la semaine précédente
    expect(nat.entries.find((e: Json) => e.me).pseudonym).toBe(pseudo.get(a));
    const reg = await rpc(b, 'leaderboard', ['all_time', 'regional', null, null, 50]);
    expect(reg.region_code).toBe('LT');
    expect(reg.entries.map((e: Json) => e.pseudonym)).toEqual([pseudo.get(b)]);
    const hist = await rpc(a, 'leaderboard', ['all_time', 'national', null, 'history', 50]);
    expect(hist.entries.map((e: Json) => [e.pseudonym, e.points])).toEqual([[pseudo.get(c), 200]]);
    expect(hist.me).toBeNull();
    expect(await err(rpc(a, 'leaderboard', ['season', 'national', null, null, 50]))).toContain('seasons_disabled');
    expect(await err(rpc(a, 'leaderboard', ['monthly', 'national', null, null, 50]))).toContain('invalid_request');
  });
});

describe('saisons et ligues', () => {
  it('non définies par défaut ; puis saison en cours, clôture, ligues et récompenses, Hall of Fame', async () => {
    const p = await newPlayer('OU');
    expect(await rpc(p, 'season_status')).toMatchObject({ enabled: false, length_days: 30 });
    const g = await categoryGame(p, 'geography', [true, true, true]);
    // Saison 1 commencée il y a 31 jours : la partie (antidatée) appartient à la saison 1.
    await priv(`update public.quiz_attempts set finished_at = now() - interval '20 days' where id = $1`, [g]);
    await setting('season_rules', {
      start_at: new Date(Date.now() - 31 * 86_400_000).toISOString(), length_days: 30,
      league_thresholds: [0, 100, 250, 500, 1000, 2000],
      league_rewards: { bronze: { coins: 70 }, silver: { coins: 30 } }, hall_of_fame_size: 3,
    });
    const before = await coins(p);
    const st = await rpc(p, 'season_status');
    // Ligue jouée en saison 1 : Bronze (départ) ; 300 points ≥ seuil d'Argent → montée d'UNE ligue (0021).
    expect(st).toMatchObject({ enabled: true, number: 2, points: 0, league: 'silver', previous: { number: 1, points: 300, league: 'bronze', regional_rank: 1, movement: 'promoted', to_league: 'silver' } });
    expect(st.leagues.map((l: Json) => l.key)).toEqual(['bronze', 'silver', 'gold', 'platinum', 'diamond', 'legend']);
    expect(await coins(p)).toBe(before + 70);
    await rpc(p, 'season_status'); // clôture unique
    expect(await coins(p)).toBe(before + 70);
    const hof = await rpc(p, 'hall_of_fame');
    expect(hof.seasons[0].number).toBe(1);
    expect(hof.seasons[0].regional.some((r: Json) => r.region_code === 'OU' && r.pseudonym === pseudo.get(p))).toBe(true);
    await categoryGame(p, 'history', [true, false, false]);
    expect((await rpc(p, 'season_status')).points).toBe(100);
    expect((await rpc(p, 'leaderboard', ['season', 'regional', null, null, 10])).entries[0]).toMatchObject({ pseudonym: pseudo.get(p), points: 100 });
  });
});

describe('tournois', () => {
  it('inscription, mêmes questions pour tous, une partie, classement, clôture et récompenses par rang', async () => {
    const id = await tournament({
      kind: 'tournament', name_fr: 'Tournoi de test', name_en: 'Test tournament', question_count: 3, category_key: 'geography',
      starts_at: iso(-hour), ends_at: iso(hour), is_published: true,
      rewards: JSON.stringify([{ rank_from: 1, rank_to: 1, coins: 100, items: { hint: 1 } }, { rank_from: 2, rank_to: 3, coins: 20 }]),
    });
    const [a, b, c] = [await newPlayer(), await newPlayer('NO'), await newPlayer()];
    const list = await rpc(a, 'tournaments_list');
    expect(list.tournaments.find((x: Json) => x.id === id)).toMatchObject({ state: 'open', joined: false, eligible: true, participants: 0 });
    await rpc(a, 'tournament_join', [id]);
    const sa = await rpc(a, 'quiz_start_tournament', [id, uuid()]);
    const sb = await rpc(b, 'quiz_start_tournament', [id, uuid()]); // inscription automatique
    expect(sa.attempt).toMatchObject({ mode: 'tournament', tournament_id: id, question_count: 3 });
    const qs = async (att: string) => (await priv('select question_id from public.quiz_attempt_questions where attempt_id = $1 order by position', [att])).map((r) => r.question_id);
    expect(await qs(sb.attempt.id)).toEqual(await qs(sa.attempt.id));
    await play(a, sa.attempt.id, [true, true, false]);
    await play(b, sb.attempt.id, [true, true, true]);
    expect(await err(rpc(a, 'quiz_start_tournament', [id, uuid()]))).toContain('tournament_already_played');
    const sc = await rpc(c, 'quiz_start_tournament', [id, uuid()]);
    await play(c, sc.attempt.id, [true, false, false]);
    const st = await rpc(a, 'tournament_standings', [id, 50]);
    expect(st.entries.map((e: Json) => [e.pseudonym, e.rank, e.score])).toEqual([
      [pseudo.get(b), 1, 300], [pseudo.get(a), 2, 200], [pseudo.get(c), 3, 100],
    ]);
    expect(st.tournament).toMatchObject({ my_rank: 2, participants: 3, state: 'open' });

    // Questions figées : modifier le format d'un tournoi commencé est refusé.
    expect(await err(exec(admin, 'update public.tournaments set question_count = 2 where id = $1', [id]))).toContain('tournament_started');
    const [ca, cb, cc] = [await coins(a), await coins(b), await coins(c)];
    await priv(`update public.tournaments set ends_at = now() - interval '1 minute', starts_at = starts_at where id = $1`, [id]);
    const closed = await rpc(a, 'tournament_standings', [id, 50]);
    expect(closed.tournament.state).toBe('closed');
    expect([await coins(a) - ca, await coins(b) - cb, await coins(c) - cc]).toEqual([20, 100, 20]);
    await rpc(a, 'tournaments_list');
    expect(await coins(b) - cb).toBe(100);
    expect(await err(rpc(a, 'tournament_join', [id]))).toContain('tournament_closed');
    const hof = await rpc(a, 'hall_of_fame');
    expect(hof.tournaments.find((x: Json) => x.id === id).champions[0]).toMatchObject({ rank: 1, pseudonym: pseudo.get(b) });
  });

  it('championnat régional, Coupe (qualifiés), interrégional, capacité, brouillon, démo refusée', async () => {
    const reg = await tournament({
      kind: 'regional_championship', region_code: 'LT', name_fr: 'Championnat test', name_en: 'Test championship',
      question_count: 2, starts_at: iso(-hour), ends_at: iso(hour), is_published: true, max_participants: 1,
    });
    const [lt1, lt2, ce] = [await newPlayer('LT'), await newPlayer('LT'), await newPlayer('CE')];
    expect(await err(rpc(ce, 'tournament_join', [reg]))).toContain('tournament_not_eligible');
    const s = await rpc(lt1, 'quiz_start_tournament', [reg, uuid()]);
    expect(await err(rpc(lt2, 'tournament_join', [reg]))).toContain('tournament_full');
    await play(lt1, s.attempt.id, [true, true]);
    await priv(`update public.tournaments set ends_at = now() - interval '1 minute' where id = $1`, [reg]);
    await rpc(lt1, 'tournaments_list');

    const cup = await tournament({
      kind: 'cup', name_fr: 'Coupe test', name_en: 'Test cup', question_count: 2, starts_at: iso(-hour), ends_at: iso(hour),
      is_published: true, qualifier_ids: [reg], qualifiers_per_tournament: 1,
    });
    const view = (await rpc(ce, 'tournaments_list')).tournaments.find((x: Json) => x.id === cup);
    expect(view.eligible).toBe(false);
    expect(await err(rpc(ce, 'tournament_join', [cup]))).toContain('tournament_not_eligible');
    expect((await rpc(lt1, 'tournament_join', [cup])).joined).toBe(true);

    const inter = await tournament({
      kind: 'interregional', name_fr: 'Interrégional test', name_en: 'Test interregional', question_count: 2,
      starts_at: iso(-hour), ends_at: iso(hour), is_published: true, region_top_n: 1,
    });
    for (const [p, pat] of [[lt2, [true, true]], [ce, [true, false]]] as const) {
      const x = await rpc(p, 'quiz_start_tournament', [inter, uuid()]);
      await play(p, x.attempt.id, [...pat]);
    }
    const ist = await rpc(ce, 'tournament_standings', [inter, 50]);
    expect(ist.regions.map((r: Json) => [r.rank, r.region_code, r.points])).toEqual([[1, 'LT', 200], [2, 'CE', 100]]);

    const draft = await tournament({ kind: 'tournament', name_fr: 'Brouillon test', name_en: 'Draft test', question_count: 2, starts_at: iso(-hour), ends_at: iso(hour) });
    expect(await err(rpc(ce, 'tournament_join', [draft]))).toContain('tournament_not_found');
    expect((await rpc(moderator, 'tournament_standings', [draft, 10])).tournament.state).toBe('draft');
    expect(await err(tournament({ kind: 'tournament', name_fr: '[DÉMO] Tournoi', name_en: '[DEMO] T', question_count: 2, starts_at: iso(0), ends_at: iso(hour) }))).toContain('demo_content_forbidden');
    expect(await err(tournament({ kind: 'tournament', name_fr: 'Récompense test', name_en: 'Reward test', question_count: 2, starts_at: iso(0), ends_at: iso(hour), rewards: JSON.stringify([{ rank_from: 2, rank_to: 1 }]) }))).toContain('tournament_invalid_reward');
    expect(await err(exec(ce, `insert into public.tournaments (kind, name_fr, name_en, question_count, starts_at, ends_at) values ('tournament', 'Joueur', 'Player', 2, now(), now() + interval '1 hour')`))).not.toBe('ok');
    const adm = await rpc(moderator, 'admin_competition_status');
    expect(adm.tournaments.length).toBeGreaterThanOrEqual(4);
    expect(await err(rpc(ce, 'admin_competition_status'))).toContain('forbidden');
  });
});
