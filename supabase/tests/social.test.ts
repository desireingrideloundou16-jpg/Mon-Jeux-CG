import { beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from './support/db';
import { validateIndependently } from './support/editorial';
import { loadTestBoundaries } from './support/playable';

/**
 * Migration 0016 : social (amis, blocage, présence, messages, réactions, notifications,
 * signalements et modération, commentaires, notes et suggestions de questions, classement
 * entre amis, invitations de duel). Base de test SANS `devlocal`. Données de TEST.
 */
let t: TestDb;
let admin: string;
let moderator: string;
let sourceId: string;
let qid: string;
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
const uuid = () => crypto.randomUUID();
const err = (p: Promise<unknown>) => p.then(() => 'ok', (e: Error) => e.message);

async function member(email: string, role: string) {
  const id = await t.createUser(email);
  await t.db.query(`insert into public.admin_members (user_id, role, status) values ($1, $2::public.admin_role, 'active')`, [id, role]);
  return id;
}
const pseudo = new Map<string, string>();
async function newPlayer(region = 'CE') {
  const i = n();
  const id = await t.createUser(`social${i}@example.test`);
  await t.as(id, () => t.db.query(`select public.create_my_profile($1, $2, 'fr')`, [`Social_${i}`, region]));
  pseudo.set(id, `Social_${i}`);
  return id;
}
const P = (id: string) => pseudo.get(id)!;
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
/** Partie de catégorie complète (bonnes réponses) : le joueur a répondu à toutes les questions. */
async function categoryGame(uid: string) {
  const s = await rpc(uid, 'quiz_start_category', ['geography', uuid()]);
  for (let k = 0; k < 2; k++) {
    const nx = await rpc(uid, 'quiz_next_question', [s.attempt.id]);
    const pos = nx.question.position as number;
    const [key] = await priv<{ c: string }>('select correct_option_id c from public.quiz_attempt_questions where attempt_id = $1 and position = $2', [s.attempt.id, pos]);
    await rpc(uid, 'quiz_submit_answer', [s.attempt.id, pos, key!.c]);
  }
}

beforeAll(async () => {
  t = await createTestDb();
  admin = await member('admin.social@example.test', 'admin');
  moderator = await member('modo.social@example.test', 'moderator');
  sourceId = (await q1<{ id: string }>(admin, `insert into public.content_sources (kind, title) values ('book', 'Source de test') returning id`)).id;
  await loadTestBoundaries(t, sourceId);
  qid = await newQuestion('geography');
  await newQuestion('geography');
  await setting('calendar_rules', { timezone: 'Africa/Douala', week_starts_on: 1 });
  await setting('category_quiz_rules', { question_count: 2, pass_threshold: null });
}, 60_000);

describe('profils publics, blocage, duels', () => {
  it('recherche et profil public simples : pas d’amitié, pas de statut en ligne, pas d’avatar', async () => {
    const a = await newPlayer();
    const b = await newPlayer('LT');
    expect((await rpc(a, 'players_search', [P(b).slice(0, 8)])).map((x: Json) => x.pseudonym)).toContain(P(b));
    expect(await rpc(a, 'players_search', ['_'])).toEqual([]);
    const prof = await rpc(a, 'public_profile', [P(b)]);
    expect(prof).toMatchObject({ pseudonym: P(b), region_code: 'LT', is_me: false, xp: 0, completed_destinations: 0, stats: { answered: 0 } });
    for (const k of ['online', 'relation', 'request_id', 'avatar_key']) expect(prof).not.toHaveProperty(k);
    expect(await err(rpc(a, 'public_profile', ['Inexistant_99']))).toBe('player_not_found');
  });

  it('blocage : invisibilité mutuelle, plus de duel ; déblocage', async () => {
    const a = await newPlayer();
    const b = await newPlayer();
    await rpc(b, 'player_block', [P(a)]);
    expect(await err(rpc(a, 'public_profile', [P(b)]))).toBe('player_not_found');
    expect(await rpc(a, 'players_search', [P(b)])).toEqual([]);
    await setting('duel_rules', { question_count: 2, expiry_hours: 24, max_pending: 5 });
    expect(await err(rpc(a, 'duel_create', [P(b), 'geography', uuid()]))).toBe('opponent_not_found');
    await rpc(b, 'player_unblock', [P(a)]);
    expect((await rpc(a, 'public_profile', [P(b)])).is_me).toBe(false);
  });

  it('invitation de duel : notification de l’adversaire (sans amitié)', async () => {
    const a = await newPlayer();
    const b = await newPlayer();
    await setting('duel_rules', { question_count: 2, expiry_hours: 24, max_pending: 5 });
    const d = await rpc(a, 'duel_create', [P(b), 'geography', uuid()]);
    expect((await rpc(b, 'activity_ping')).unread_notifications).toBe(1);
    const notif = (await rpc(b, 'notifications_list', [5])).items[0];
    expect(notif).toMatchObject({ kind: 'duel_challenge', data: { duel_id: d.duel.id, pseudonym: P(a) } });
    expect(notif.data).not.toHaveProperty('friend');
    expect((await rpc(b, 'notifications_mark_read', [null])).unread).toBe(0);
    await rpc(a, 'quiz_abandon_attempt', [d.attempt.id]);
  });
});

describe('signalements et modération', () => {
  it('joueur signalé : restriction, notifications, journal ; modérateur seulement ; plus de signalement de message', async () => {
    const a = await newPlayer();
    const b = await newPlayer();
    expect(await err(rpc(b, 'report_create', ['message', uuid(), 'insult', null]))).toBe('invalid_request');
    expect(await err(rpc(a, 'report_create', ['player', P(a), 'insult', null]))).toBe('target_not_found');
    const rep = await rpc(b, 'report_create', ['player', P(a), 'insult', 'Insulte']);
    expect(await err(rpc(b, 'report_create', ['player', P(a), 'insult', null]))).toBe('already_reported');
    expect(await err(rpc(a, 'admin_reports_list', ['open']))).toBe('forbidden');
    const item = (await rpc(moderator, 'admin_reports_list', ['open'])).find((x: Json) => x.id === rep.id);
    expect(item).toMatchObject({ target_kind: 'player', reporter: P(b), target_player: P(a) });
    expect(await err(rpc(moderator, 'admin_report_resolve', [rep.id, 'hide_content', null, null]))).toBe('invalid_request');
    expect(await err(rpc(moderator, 'admin_report_resolve', [rep.id, 'restrict', 'Insulte', null]))).toBe('invalid_request');
    await rpc(moderator, 'admin_report_resolve', [rep.id, 'restrict', 'Insultes répétées', 7]);
    expect(await err(rpc(moderator, 'admin_report_resolve', [rep.id, 'dismiss', null, null]))).toBe('report_closed');
    expect((await rpc(a, 'notifications_list', [10])).items.map((x: Json) => x.kind)).toContain('social_restricted');
    expect((await rpc(b, 'notifications_list', [10])).items[0]).toMatchObject({ kind: 'report_resolved', data: { actioned: true } });
    expect(await err(rpc(a, 'suggestion_create', ['new_question', null, 'history', 'Proposition de question restreinte ?']))).toBe('social_restricted');
    expect((await rpc(moderator, 'admin_restrictions_list')).map((x: Json) => x.pseudonym)).toContain(P(a));
    const st = await rpc(moderator, 'admin_social_status');
    expect(st.active_restrictions).toBeGreaterThanOrEqual(1);
    expect(st).not.toHaveProperty('messaging_enabled');
    await rpc(moderator, 'admin_restriction_lift', [P(a)]);
    const audit = await priv(`select action from public.audit_logs where target_type in ('reports', 'social_restrictions') order by created_at`);
    expect(audit.map((x) => x.action)).toEqual(expect.arrayContaining(['reports.update', 'social_restrictions.insert', 'social_restrictions.delete']));
    const rp = await rpc(b, 'report_create', ['player', P(a), 'cheating', null]);
    expect((await rpc(moderator, 'admin_report_resolve', [rp.id, 'dismiss', 'Rien d’anormal', null])).status).toBe('dismissed');
    expect((await rpc(moderator, 'admin_reports_list', ['dismissed'])).some((x: Json) => x.id === rp.id)).toBe(true);
  });
});

describe('questions : commentaires, notes, suggestions', () => {
  it('réservés aux joueurs qui ont répondu ; modération des commentaires ; revue des suggestions', async () => {
    const a = await newPlayer();
    const b = await newPlayer();
    expect(await err(rpc(a, 'question_feedback', [qid]))).toBe('question_not_answered');
    expect(await err(rpc(a, 'question_rate', [qid, 5]))).toBe('question_not_answered');
    expect(await err(rpc(a, 'suggestion_create', ['correction', qid, null, 'La réponse me semble fausse.']))).toBe('question_not_answered');
    await categoryGame(a);
    await categoryGame(b);
    await rpc(a, 'question_rate', [qid, 2]);
    const fb = await rpc(b, 'question_rate', [qid, 5]);
    expect(fb).toMatchObject({ my_rating: 5, rating_count: 2 });
    expect(Number(fb.rating_avg)).toBe(3.5);
    expect(await err(rpc(a, 'question_rate', [qid, 6]))).toBe('invalid_request');
    const c1 = (await rpc(a, 'question_comment_add', [qid, 'Belle question !'])).comments[0];
    expect(c1).toMatchObject({ pseudonym: P(a), body: 'Belle question !', mine: true });
    expect((await rpc(b, 'question_feedback', [qid])).comments[0].mine).toBe(false);
    const rep = await rpc(b, 'report_create', ['question_comment', c1.id, 'spam', null]);
    expect(rep.status).toBe('open');
    await rpc(moderator, 'admin_question_comment_set_status', [c1.id, 'hidden']);
    expect((await rpc(b, 'question_feedback', [qid])).comments).toEqual([]);
    expect((await rpc(moderator, 'admin_question_comments', ['hidden', qid])).map((x: Json) => x.id)).toEqual([c1.id]);
    expect((await rpc(a, 'notifications_list', [5])).items[0]).toMatchObject({ kind: 'content_hidden' });
    // Suggestions : correction et nouvelle question ; jamais de modification automatique.
    const s1 = await rpc(a, 'suggestion_create', ['correction', qid, null, 'La date indiquée me semble fausse.']);
    const s2 = await rpc(b, 'suggestion_create', ['new_question', null, 'history', 'Proposition : quelle est la date de ... ?']);
    expect(await err(rpc(b, 'suggestion_create', ['new_question', null, 'history', 'court']))).toBe('invalid_request');
    const open = await rpc(moderator, 'admin_suggestions_list', ['open']);
    expect(open.map((x: Json) => x.id)).toEqual(expect.arrayContaining([s1.id, s2.id]));
    expect(open.find((x: Json) => x.id === s1.id).prompt_fr).toMatch(/^Question de test/);
    const before = await priv('select updated_at from public.questions where id = $1', [qid]);
    await rpc(moderator, 'admin_suggestion_review', [s1.id, 'accepted', 'Corrigé par l’équipe éditoriale.']);
    await rpc(moderator, 'admin_suggestion_review', [s2.id, 'rejected', null]);
    expect(await priv('select updated_at from public.questions where id = $1', [qid])).toEqual(before);
    expect((await rpc(a, 'my_suggestions'))[0]).toMatchObject({ status: 'accepted', review_note: 'Corrigé par l’équipe éditoriale.' });
    expect((await rpc(a, 'notifications_list', [5])).items[0]).toMatchObject({ kind: 'suggestion_reviewed', data: { status: 'accepted' } });
    const fbAdmin = (await rpc(moderator, 'admin_question_feedback')).find((x: Json) => x.question_id === qid);
    expect(fbAdmin).toMatchObject({ rating_count: 2, comment_count: 0 });
  });
});

describe('classements', () => {
  it('plus de portée « amis » ; les joueurs bloqués n’apparaissent pas', async () => {
    const a = await newPlayer();
    const b = await newPlayer();
    for (const x of [a, b]) await categoryGame(x);
    expect(await err(rpc(a, 'leaderboard', ['weekly', 'friends', null, null, 50]))).toBe('invalid_request');
    await rpc(a, 'player_block', [P(b)]);
    const lb = await rpc(a, 'leaderboard', ['weekly', 'national', null, null, 50]);
    expect(lb.entries.map((e: Json) => e.pseudonym)).not.toContain(P(b));
    await rpc(a, 'player_unblock', [P(b)]);
  });
});

describe('revue d’une partie', () => {
  it('questions répondues d’une partie terminée, avec ma note ; jamais celle d’un autre', async () => {
    const a = await newPlayer();
    const b = await newPlayer();
    await categoryGame(a);
    const [att] = await priv<{ id: string }>(`select id from public.quiz_attempts where player_id = $1 order by started_at desc limit 1`, [a]);
    const rev = await rpc(a, 'quiz_attempt_review', [att!.id]);
    expect(rev).toHaveLength(2);
    expect(rev[0]).toMatchObject({ position: 1, is_correct: true, my_rating: null });
    expect(rev[0].prompt.fr).toMatch(/^Question de test/);
    expect(await err(rpc(b, 'quiz_attempt_review', [att!.id]))).toBe('attempt_not_found');
  });
});
