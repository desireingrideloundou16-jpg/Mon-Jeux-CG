import { randomUUID } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from './support/db';
import { editorialTeam, validateIndependently } from './support/editorial';
import { TEST_POINT, loadTestBoundaries } from './support/playable';

/**
 * Banque de questions et moteur de quiz (migration 0007).
 * Toutes les questions et destinations sont des données de TEST.
 * Le temps est simulé en reculant les horodatages enregistrés par le serveur
 * (aucune fonction n'est remplacée).
 */
let t: TestDb;
let admin: string;
let moderator: string;
let suspended: string;
let seq = 0;
const n = () => ++seq;

type Json = Record<string, any>;
const q1 = async <T = Json>(uid: string | null, sql: string, params: unknown[] = []) =>
  (await t.as(uid, () => t.db.query<T>(sql, params))).rows[0]!;
const exec = (uid: string | null, sql: string, params: unknown[] = []) => t.as(uid, () => t.db.query(sql, params));
const priv = <T = Json>(sql: string, params: unknown[] = []) => t.db.query<T>(sql, params).then((r) => r.rows);

async function member(email: string, role: string, status = 'active') {
  const id = await t.createUser(email);
  await t.db.query('insert into public.admin_members (user_id, role, status) values ($1, $2::public.admin_role, $3)', [id, role, status]);
  return id;
}
async function newPlayer() {
  const i = n();
  const id = await t.createUser(`joueur${i}@example.test`);
  await t.as(id, () => t.db.query(`select public.create_my_profile($1, 'CE', 'fr')`, [`Joueur_${i}`]));
  return id;
}

// --- Contenu de test (écrit par un administrateur, comme le back-office) ------------------
let sourceId: string;
async function newDestination(stage: number | null = null, region = 'CE') {
  const i = n();
  const id = (
    await q1<{ id: string }>(
      admin,
      // Jouable (migration 0010) : cartographiée, coordonnées de TEST vérifiées et sourcées.
      `insert into public.destinations (slug, region_code, categories, name_fr, name_en, summary_fr, summary_en, main_path_stage,
         latitude, longitude, coordinates_source_id, coordinates_verified, on_map)
       values ($1, $2, '{tourist_site}', $3, $3, 'Résumé de test.', 'Test summary.', $4, $5, $6, $7, true, true) returning id`,
      [`quiz-test-${i}`, region, `Destination test ${i}`, stage, TEST_POINT.latitude, TEST_POINT.longitude, sourceId],
    )
  ).id;
  await exec(admin, 'insert into public.destination_sources (destination_id, source_id) values ($1, $2)', [id, sourceId]);
  await exec(admin, `update public.destinations set status = 'published' where id = $1`, [id]);
  return id;
}

interface QOpts {
  destination?: string | null;
  region?: string | null;
  difficulty?: 'easy' | 'medium' | 'hard';
  format?: 'mcq' | 'true_false' | 'photo_id';
  origin?: 'human' | 'ai_generated';
  publish?: boolean;
  options?: number;
  source?: boolean;
  factEn?: string | null;
  media?: boolean;
  rights?: boolean;
}
async function newQuestion(o: QOpts = {}) {
  const i = n();
  const format = o.format ?? 'mcq';
  const id = (
    await q1<{ id: string }>(
      admin,
      `insert into public.questions (format, difficulty, category_key, destination_id, region_code, origin,
         prompt_fr, prompt_en, explanation_fr, explanation_en, fact_fr, fact_en,
         media_path, media_alt_fr, media_alt_en, media_credit, media_license, media_rights_verified)
       values ($1, $2, 'geography', $3, $4, $5, $6, $7, 'Explication de test.', 'Test explanation.', 'Fait de test.', $8,
               $9, $10, $10, $11, $12, $13) returning id`,
      [
        format,
        o.difficulty ?? 'easy',
        o.destination ?? null,
        o.region ?? null,
        o.origin ?? 'human',
        `Question de test ${i} ?`,
        `Test question ${i}?`,
        'factEn' in o ? o.factEn : 'Test fact.',
        o.media ? `questions/test/photo-${i}.webp` : null,
        o.media ? 'Photo de test' : null,
        o.media ? 'Crédit de test' : null,
        o.media ? 'CC BY 4.0' : null,
        o.rights ?? !!o.media,
      ],
    )
  ).id;
  const count = o.options ?? (format === 'true_false' ? 2 : 4);
  for (let p = 1; p <= count; p++) {
    await exec(admin, 'insert into public.question_options (question_id, position, label_fr, label_en, is_correct) values ($1, $2, $3, $4, $5)', [
      id,
      p,
      `Proposition ${p}`,
      `Option ${p}`,
      p === 1,
    ]);
  }
  if (o.source ?? true) await exec(admin, 'insert into public.question_sources (question_id, source_id) values ($1, $2)', [id, sourceId]);
  // Circuit éditorial réel : avis et validation par d'autres membres que l'auteur (migration 0031).
  if (o.publish ?? true) await validateIndependently(t, id);
  return id;
}
const setQStatus = (id: string, status: string, uid = admin) => exec(uid, 'update public.questions set status = $2 where id = $1', [id, status]);
const qStatus = async (id: string) => (await priv<{ status: string; version: number }>('select status, version from public.questions where id = $1', [id]))[0]!;
async function destinationWith(count: number, difficulty: QOpts['difficulty'] = 'easy', stage: number | null = null) {
  const d = await newDestination(stage);
  for (let i = 0; i < count; i++) await newQuestion({ destination: d, difficulty });
  return d;
}

// --- Jeu --------------------------------------------------------------------------------
const rpc = async (uid: string | null, fn: string, args: unknown[]) => {
  const ph = args.map((_, i) => `$${i + 1}`).join(', ');
  return (await q1<{ r: Json }>(uid, `select public.${fn}(${ph}) as r`, args)).r;
};
const start = (uid: string, dest: string, req: string = randomUUID()) => rpc(uid, 'quiz_start_adventure', [dest, req]);
const next = (uid: string, attempt: string) => rpc(uid, 'quiz_next_question', [attempt]);
const submit = (uid: string, attempt: string, pos: number, option: string | null) => rpc(uid, 'quiz_submit_answer', [attempt, pos, option]);
const lives = (uid: string) => rpc(uid, 'get_my_lives', []);
const answerKey = async (attempt: string, pos: number) =>
  (await priv<{ correct_option_id: string; option_order: string[] }>(
    'select correct_option_id, option_order from public.quiz_attempt_questions where attempt_id = $1 and position = $2',
    [attempt, pos],
  ))[0]!;
/** Affiche puis répond à la question suivante (bonne ou mauvaise réponse). */
async function play(uid: string, attempt: string, correct: boolean) {
  const nx = await next(uid, attempt);
  const pos = nx.question.position as number;
  const key = await answerKey(attempt, pos);
  const option = correct ? key.correct_option_id : key.option_order.find((x) => x !== key.correct_option_id)!;
  return submit(uid, attempt, pos, option);
}
async function playAll(uid: string, attempt: string, pattern: boolean[]) {
  let last: Json = {};
  for (const ok of pattern) last = await play(uid, attempt, ok);
  return last;
}
/** Fait reculer l'horloge d'une question affichée (temps écoulé simulé). */
const elapse = (attempt: string, pos: number, seconds: number) =>
  priv(
    `update public.quiz_attempt_questions set served_at = served_at - make_interval(secs => $3), deadline_at = deadline_at - make_interval(secs => $3)
     where attempt_id = $1 and position = $2`,
    [attempt, pos, seconds],
  );
const setLives = (uid: string, count: number, anchorMinutesAgo = 0) =>
  priv(
    `insert into public.player_lives (player_id, lives, regen_anchor) values ($1, $2, now() - make_interval(mins => $3))
     on conflict (player_id) do update set lives = excluded.lives, regen_anchor = excluded.regen_anchor`,
    [uid, count, anchorMinutesAgo],
  );
const setting = (key: string, value: unknown) => priv('update public.app_settings set value = $2 where key = $1', [key, JSON.stringify(value)]);

let shared: string; // destination libre avec 10 questions faciles

beforeAll(async () => {
  t = await createTestDb();
  admin = await member('admin.quiz@example.test', 'admin');
  moderator = await member('modo.quiz@example.test', 'moderator');
  suspended = await member('suspendu.quiz@example.test', 'super_admin', 'suspended');
  sourceId = (await q1<{ id: string }>(admin, `insert into public.content_sources (kind, title) values ('book', 'Source de test') returning id`)).id;
  await loadTestBoundaries(t, sourceId);
  shared = await destinationWith(10);
}, 60_000);

// =========================================================================================
describe('banque de questions', () => {
  it('les 13 domaines du cahier sont présents et lisibles par tous', async () => {
    const r = await t.as(null, () => t.db.query('select key from public.quiz_categories'));
    expect(r.rows).toHaveLength(13);
  });

  it('cycle éditorial complet ; relecteur et date de publication fixés par la base', async () => {
    const id = await newQuestion();
    const r = (await priv('select status, reviewed_by, published_at from public.questions where id = $1', [id]))[0]!;
    expect(r.status).toBe('published');
    // Migration 0031 : la validation est faite par un administrateur distinct de l'auteur (admin).
    expect(r.reviewed_by).toBe((await editorialTeam(t)).validator);
    expect(r.reviewed_by).not.toBe(admin);
    expect(r.published_at).toBeInstanceOf(Date);
  });

  it('transitions interdites : création publiée, brouillon → publié', async () => {
    const id = await newQuestion({ publish: false });
    await expect(setQStatus(id, 'published')).rejects.toThrow('question_invalid_status');
    await expect(setQStatus(id, 'validated')).rejects.toThrow('question_invalid_status');
    await expect(
      exec(admin, `insert into public.questions (format, difficulty, category_key, prompt_fr, status) values ('mcq', 'easy', 'history', 'Q ?', 'published')`),
    ).rejects.toThrow('question_invalid_status');
  });

  it('validation : textes FR/EN, explication et fait complets', async () => {
    const id = await newQuestion({ publish: false, factEn: null });
    await setQStatus(id, 'in_review');
    await expect(setQStatus(id, 'validated')).rejects.toThrow('question_incomplete');
  });

  it('validation : au moins une source', async () => {
    const id = await newQuestion({ publish: false, source: false });
    await setQStatus(id, 'in_review');
    await expect(setQStatus(id, 'validated')).rejects.toThrow('question_unsourced');
  });

  it('QCM : exactement 4 propositions et une seule bonne réponse', async () => {
    const id = await newQuestion({ publish: false, options: 3 });
    await setQStatus(id, 'in_review');
    await expect(setQStatus(id, 'validated')).rejects.toThrow('question_invalid_options');
    await expect(
      exec(admin, `insert into public.question_options (question_id, position, label_fr, label_en, is_correct) values ($1, 4, 'X', 'X', true)`, [id]),
    ).rejects.toThrow('duplicate key');
    await exec(admin, `insert into public.question_options (question_id, position, label_fr, label_en) values ($1, 4, 'X', 'X')`, [id]);
    // Complète : validable après les deux avis, par un autre administrateur (migration 0031).
    await validateIndependently(t, id, { publish: false });
    expect((await qStatus(id)).status).toBe('validated');
  });

  it('vrai/faux : exactement 2 propositions', async () => {
    await newQuestion({ format: 'true_false' });
    const bad = await newQuestion({ format: 'true_false', options: 4, publish: false });
    await setQStatus(bad, 'in_review');
    await expect(setQStatus(bad, 'validated')).rejects.toThrow('question_invalid_options');
  });

  it('identification photo : image obligatoire, avec textes alternatifs, crédit, licence et droits vérifiés', async () => {
    const noPhoto = await newQuestion({ format: 'photo_id', publish: false });
    await setQStatus(noPhoto, 'in_review');
    await expect(setQStatus(noPhoto, 'validated')).rejects.toThrow('question_media_incomplete');
    const noRights = await newQuestion({ format: 'photo_id', media: true, rights: false, publish: false });
    await setQStatus(noRights, 'in_review');
    await expect(setQStatus(noRights, 'validated')).rejects.toThrow('question_media_incomplete');
    await newQuestion({ format: 'photo_id', media: true });
    await expect(newQuestion({ media: true, publish: false }).then((id) => exec(admin, `update public.questions set media_path = 'https://x.test/a.webp' where id = $1`, [id]))).rejects.toThrow(
      'check constraint',
    );
  });

  it('une question générée par IA n’est jamais validée sans avis humains ; l’origine est définitive', async () => {
    const ai = await newQuestion({ origin: 'ai_generated', publish: false });
    await setQStatus(ai, 'in_review');
    await expect(setQStatus(ai, 'validated')).rejects.toThrow('question_factual_review_missing');
    await expect(exec(admin, `update public.questions set origin = 'human' where id = $1`, [ai])).rejects.toThrow('question_origin_immutable');
  });

  it('correction d’une question publiée : nouvelle version, retour en vérification, historique complet', async () => {
    const id = await newQuestion();
    const before = await qStatus(id);
    await exec(admin, `update public.questions set explanation_fr = 'Explication corrigée.' where id = $1`, [id]);
    const after = await qStatus(id);
    expect(after).toEqual({ status: 'in_review', version: before.version + 1 });
    expect((await priv('select reviewed_by from public.questions where id = $1', [id]))[0]!.reviewed_by).toBeNull();
    // Une proposition modifiée crée aussi une version.
    await exec(admin, `update public.question_options set label_en = 'Option one' where question_id = $1 and position = 1`, [id]);
    expect((await qStatus(id)).version).toBe(before.version + 2);
    const revs = await priv<{ version: number; status: string; snapshot: Json }>(
      'select version, status, snapshot from public.question_revisions where question_id = $1 order by id',
      [id],
    );
    expect(revs.at(-1)!.version).toBe(before.version + 2);
    expect(revs.at(-1)!.snapshot.options).toHaveLength(4);
    expect(revs.at(-1)!.snapshot.options[0].label_en).toBe('Option one');
    expect(revs.some((r) => r.status === 'published')).toBe(true);
  });

  it('cohérence : sous-catégorie de la catégorie ; destination dans la région', async () => {
    await exec(admin, `insert into public.quiz_categories (key, parent_key, name_fr, name_en) values ('reliefs_test', 'geography', 'Reliefs', 'Landforms')`);
    await expect(
      exec(admin, `insert into public.questions (format, difficulty, category_key, subcategory_key, prompt_fr) values ('mcq', 'easy', 'history', 'reliefs_test', 'Q ?')`),
    ).rejects.toThrow('question_invalid_category');
    await expect(
      exec(admin, `insert into public.quiz_categories (key, parent_key, name_fr, name_en) values ('trop_profond', 'reliefs_test', 'X', 'X')`),
    ).rejects.toThrow('category_too_deep');
    await expect(newQuestion({ destination: shared, region: 'NO', publish: false })).rejects.toThrow('geo_hierarchy_mismatch');
  });

  it('suppression : brouillons seulement', async () => {
    const pub = await newQuestion();
    expect((await exec(admin, 'delete from public.questions where id = $1', [pub])).affectedRows).toBe(0);
    const draft = await newQuestion({ publish: false });
    expect((await exec(admin, 'delete from public.questions where id = $1', [draft])).affectedRows).toBe(1);
  });

  it('droits : joueurs et visiteurs ne lisent ni questions ni réponses ; modérateur en lecture seule', async () => {
    const player = await newPlayer();
    expect((await exec(player, 'select * from public.question_options')).rows).toEqual([]);
    expect((await exec(player, 'select * from public.questions')).rows).toEqual([]);
    await expect(exec(null, 'select * from public.question_options')).rejects.toThrow('permission denied');
    expect((await exec(moderator, 'select id from public.questions')).rows.length).toBeGreaterThan(0);
    for (const uid of [moderator, suspended, player]) {
      await expect(
        exec(uid, `insert into public.questions (format, difficulty, category_key, prompt_fr) values ('mcq', 'easy', 'history', 'Q ?')`),
      ).rejects.toThrow('row-level security');
    }
    await expect(exec(player, 'insert into public.question_revisions (question_id, version, status, snapshot) values ($1, 1, $2, $3)', [randomUUID(), 'draft', '{}'])).rejects.toThrow(
      'permission denied',
    );
  });
});

// =========================================================================================
describe('règles et vies', () => {
  it('règles publiques : chronomètres, points, 5 questions, seuil 4, correction 5 s, vies', async () => {
    const r = await rpc(null, 'quiz_rules', []);
    expect(r.difficulties).toEqual([
      { difficulty: 'easy', time_limit_seconds: 30, base_points: 100 },
      { difficulty: 'medium', time_limit_seconds: 20, base_points: 200 },
      { difficulty: 'hard', time_limit_seconds: 15, base_points: 300 },
    ]);
    expect(r).toMatchObject({ questions_per_destination: 5, pass_threshold: 4, correction_seconds: 5, lives_max: 3, life_regen_minutes: 30 });
    expect(r.bonuses).toEqual({ speed_max_ratio: 0, streak_step_points: 0, streak_cap: 0, perfect_points: 0 });
  });

  it('nouveau joueur : 3 vies', async () => {
    const p = await newPlayer();
    expect(await lives(p)).toMatchObject({ current: 3, max: 3, next_life_at: null });
  });

  it('régénération à l’heure du serveur : +1 toutes les 30 min, jamais au-delà de 3', async () => {
    const p = await newPlayer();
    await setLives(p, 0, 65);
    const l = await lives(p);
    expect(l.current).toBe(2);
    // Prochaine vie : 90 min après l'ancre initiale, soit dans 25 min.
    const remaining = (new Date(l.next_life_at).getTime() - new Date(l.server_now).getTime()) / 60000;
    expect(remaining).toBeCloseTo(25, 0);
    await setLives(p, 1, 500);
    expect((await lives(p)).current).toBe(3);
    await setLives(p, 2, 29);
    expect((await lives(p)).current).toBe(2);
  });

  it('les vies ne sont jamais modifiables par le client', async () => {
    const p = await newPlayer();
    await expect(exec(p, `update public.player_lives set lives = 99`)).rejects.toThrow('permission denied');
    await expect(exec(p, `insert into public.player_lives (player_id, lives) values ($1, 99)`, [p])).rejects.toThrow('permission denied');
    await expect(rpc(null, 'get_my_lives', [])).rejects.toThrow('permission denied');
    await expect(exec(p, 'select public._lives_lose($1)', [p])).rejects.toThrow('permission denied');
  });
});

// =========================================================================================
describe('partie d’aventure', () => {
  it('démarrage : 5 questions choisies par le serveur, seuil 4 ; idempotent ; une seule partie en cours', async () => {
    const p = await newPlayer();
    const req = randomUUID();
    const a = await start(p, shared, req);
    expect(a.attempt).toMatchObject({ status: 'in_progress', question_count: 5, pass_threshold: 4, answered_count: 0 });
    expect((await start(p, shared, req)).attempt.id).toBe(a.attempt.id); // même requête répétée
    expect((await start(p, shared)).attempt.id).toBe(a.attempt.id); // reprise
    await expect(start(p, await newDestination())).rejects.toThrow('attempt_in_progress');
    const rows = await priv('select count(*)::int as c from public.quiz_attempt_questions where attempt_id = $1', [a.attempt.id]);
    expect(rows[0]!.c).toBe(5);
    // La destination est découverte dès le départ.
    expect(await priv('select completed_at from public.player_destination_progress where player_id = $1', [p])).toEqual([{ completed_at: null }]);
  });

  it('démarrages concurrents : une seule partie', async () => {
    const p = await newPlayer();
    const results = await Promise.all([start(p, shared), start(p, shared), start(p, shared)]);
    expect(new Set(results.map((r) => r.attempt.id)).size).toBe(1);
    expect((await priv('select count(*)::int as c from public.quiz_attempts where player_id = $1', [p]))[0]!.c).toBe(1);
  });

  it('la question envoyée ne contient ni la bonne réponse ni l’explication', async () => {
    const p = await newPlayer();
    const a = await start(p, shared);
    const nx = await next(p, a.attempt.id);
    const text = JSON.stringify(nx);
    expect(nx.question.options).toHaveLength(4);
    expect(text).not.toMatch(/correct_option|is_correct|explanation|"fact"|hint/i);
    expect(Object.keys(nx.question.options[0]).sort()).toEqual(['id', 'label']);
  });

  it.each([
    ['easy', 30_000, 100],
    ['medium', 20_000, 200],
    ['hard', 15_000, 300],
  ] as const)('difficulté %s : chronomètre %i ms, %i points pour une bonne réponse', async (difficulty, ms, points) => {
    const d = await destinationWith(5, difficulty);
    const p = await newPlayer();
    const a = await start(p, d);
    const nx = await next(p, a.attempt.id);
    expect(nx.question.time_limit_ms).toBe(ms);
    expect(new Date(nx.question.deadline_at).getTime() - new Date(nx.question.served_at).getTime()).toBe(ms);
    const key = await answerKey(a.attempt.id, 1);
    const r = await submit(p, a.attempt.id, 1, key.correct_option_id);
    expect(r.correction).toMatchObject({ is_correct: true, points: points, base_points: points, speed_bonus: 0, streak_bonus: 0, life_lost: false });
  });

  it('mauvaise réponse : 0 point, une vie perdue, correction complète (bonne réponse, explication, fait)', async () => {
    const p = await newPlayer();
    const a = await start(p, shared);
    const r = await play(p, a.attempt.id, false);
    const key = await answerKey(a.attempt.id, 1);
    expect(r.correction).toMatchObject({
      is_correct: false,
      points: 0,
      life_lost: true,
      correct_option_id: key.correct_option_id,
      explanation: { fr: 'Explication de test.', en: 'Test explanation.' },
      fact: { fr: 'Fait de test.', en: 'Test fact.' },
    });
    expect(r.lives.current).toBe(2);
  });

  it('temps de réponse mesuré par le serveur (le client ne l’envoie jamais)', async () => {
    const p = await newPlayer();
    const a = await start(p, shared);
    await next(p, a.attempt.id);
    await elapse(a.attempt.id, 1, 7);
    const key = await answerKey(a.attempt.id, 1);
    const r = await submit(p, a.attempt.id, 1, key.correct_option_id);
    expect(r.correction.response_ms).toBeGreaterThanOrEqual(7000);
    expect(r.correction.response_ms).toBeLessThan(9000);
  });

  it('délai expiré : réponse refusée et comptée fausse, une vie perdue ; tolérance réseau respectée', async () => {
    const p = await newPlayer();
    const a = await start(p, shared);
    const id = a.attempt.id;
    // Réponse arrivée juste après l'échéance mais dans la tolérance réseau : acceptée.
    await next(p, id);
    await elapse(id, 1, 31);
    const ok = await submit(p, id, 1, (await answerKey(id, 1)).correct_option_id);
    expect(ok.correction).toMatchObject({ is_correct: true, timed_out: false, response_ms: 30_000 });
    // Bonne réponse envoyée trop tard : incorrecte.
    await next(p, id);
    await elapse(id, 2, 40);
    const late = await submit(p, id, 2, (await answerKey(id, 2)).correct_option_id);
    expect(late.correction).toMatchObject({ is_correct: false, timed_out: true, chosen_option_id: null, points: 0, life_lost: true, response_ms: 30_000 });
    // Aucune réponse à l'expiration du chronomètre (envoi de null par le client).
    await next(p, id);
    const none = await submit(p, id, 3, null);
    expect(none.correction).toMatchObject({ is_correct: false, timed_out: true, life_lost: true });
    expect(none.lives.current).toBe(1);
  });

  it('réponses répétées : même correction, aucune double perte de vie ni double score', async () => {
    const p = await newPlayer();
    const a = await start(p, shared);
    const first = await play(p, a.attempt.id, false);
    const key = await answerKey(a.attempt.id, 1);
    const again = await submit(p, a.attempt.id, 1, key.correct_option_id); // tentative de changer d'avis
    expect(again.correction).toEqual(first.correction);
    expect(again.lives.current).toBe(2);
    expect(again.attempt).toMatchObject({ answered_count: 1, correct_count: 0, score: 0 });
  });

  it('soumissions concurrentes : une seule est prise en compte', async () => {
    const p = await newPlayer();
    const a = await start(p, shared);
    await next(p, a.attempt.id);
    const key = await answerKey(a.attempt.id, 1);
    const wrong = key.option_order.filter((x) => x !== key.correct_option_id);
    const results = await Promise.all([
      submit(p, a.attempt.id, 1, wrong[0]!),
      submit(p, a.attempt.id, 1, key.correct_option_id),
      submit(p, a.attempt.id, 1, wrong[1]!),
    ]);
    expect(new Set(results.map((r) => JSON.stringify(r.correction))).size).toBe(1);
    expect(results.at(-1)!.attempt.answered_count).toBe(1);
    expect((await lives(p)).current).toBe(2);
  });

  it('déconnexion : la question en cours est renvoyée avec la même échéance ; délai dépassé = erreur, puis question suivante', async () => {
    const p = await newPlayer();
    const a = await start(p, shared);
    const id = a.attempt.id;
    const first = await next(p, id);
    const again = await next(p, id); // reconnexion
    expect(again.question.position).toBe(1);
    expect(again.question.deadline_at).toBe(first.question.deadline_at);
    const state = await rpc(p, 'quiz_attempt_state', [id]);
    expect(state.question.position).toBe(1);
    expect(state.answers).toEqual([]);
    await elapse(id, 1, 60); // le joueur revient trop tard
    const after = await next(p, id);
    expect(after.expired_correction).toMatchObject({ position: 1, timed_out: true, life_lost: true });
    expect(after.question.position).toBe(2);
    expect((await rpc(p, 'quiz_attempt_state', [id])).answers).toHaveLength(1);
    expect((await rpc(p, 'quiz_my_active_attempt', [])).id).toBe(id);
  });

  it('4 bonnes réponses sur 5 : destination réussie et enregistrée', async () => {
    const p = await newPlayer();
    const a = await start(p, shared);
    const last = await playAll(p, a.attempt.id, [true, true, false, true, true]);
    expect(last.attempt).toMatchObject({ status: 'passed', correct_count: 4, answered_count: 5, score: 400 });
    const prog = await priv('select completed_at, best_score from public.player_destination_progress where player_id = $1 and destination_id = $2', [p, shared]);
    expect(prog[0]!.completed_at).toBeInstanceOf(Date);
    expect(prog[0]!.best_score).toBe(400);
    const stats = (await priv('select * from public.player_quiz_stats where player_id = $1', [p]))[0]!;
    expect(stats).toMatchObject({ attempts_total: 1, attempts_passed: 1, questions_answered: 5, correct_answers: 4, best_streak: 2 });
    expect(Number(stats.total_score)).toBe(400);
  });

  it('3 sur 5 : échec ; la nouvelle tentative utilise de nouvelles questions', async () => {
    const p = await newPlayer();
    const a = await start(p, shared);
    const last = await playAll(p, a.attempt.id, [true, false, true, false, true]);
    expect(last.attempt.status).toBe('failed');
    expect(await priv('select completed_at from public.player_destination_progress where player_id = $1', [p])).toEqual([{ completed_at: null }]);
    await setLives(p, 3);
    const b = await start(p, shared);
    const ids = async (attempt: string) =>
      (await priv<{ question_id: string }>('select question_id from public.quiz_attempt_questions where attempt_id = $1', [attempt])).map((r) => r.question_id);
    const first = await ids(a.attempt.id);
    const second = await ids(b.attempt.id);
    expect(second.filter((x) => first.includes(x))).toEqual([]);
  });

  it('5 sur 5 : réussite parfaite (bonus de perfection nul tant qu’il n’est pas défini)', async () => {
    const p = await newPlayer();
    const a = await start(p, shared);
    const last = await playAll(p, a.attempt.id, [true, true, true, true, true]);
    expect(last.attempt).toMatchObject({ status: 'passed', correct_count: 5, perfect_bonus: 0, score: 500, best_streak: 5 });
  });

  it('bonus paramétrables (valeurs de TEST) : rapidité, série et perfection calculés par le serveur', async () => {
    await setting('quiz_bonus_rules', { speed_max_ratio: 0.5, streak_step_points: 10, streak_cap: 3, perfect_points: 50 });
    try {
      const p = await newPlayer();
      const a = await start(p, shared);
      const id = a.attempt.id;
      // Q1 : réponse après 15 s sur 30 → rapidité = 100 × 0,5 × 0,5 = 25 ; série 1 → 0.
      await next(p, id);
      await elapse(id, 1, 15);
      const r1 = await submit(p, id, 1, (await answerKey(id, 1)).correct_option_id);
      expect(r1.correction.speed_bonus).toBeGreaterThanOrEqual(23);
      expect(r1.correction.speed_bonus).toBeLessThanOrEqual(25);
      expect(r1.correction.streak_bonus).toBe(0);
      // Q2 à Q5 : séries 2, 3, 4, 5 → 10, 20, 30, 30 (plafond 3).
      const streaks: number[] = [];
      for (let i = 0; i < 4; i++) streaks.push((await play(p, id, true)).correction.streak_bonus);
      expect(streaks).toEqual([10, 20, 30, 30]);
      const final = (await rpc(p, 'quiz_attempt_state', [id])).attempt;
      expect(final.perfect_bonus).toBe(50);
    } finally {
      await setting('quiz_bonus_rules', { speed_max_ratio: 0, streak_step_points: 0, streak_cap: 0, perfect_points: 0 });
    }
  });

  it('zéro vie : la partie se met en pause, puis reprend exactement à la question suivante', async () => {
    const p = await newPlayer();
    const a = await start(p, shared);
    const id = a.attempt.id;
    await play(p, id, true);
    await setLives(p, 1);
    const r = await play(p, id, false);
    expect(r.lives.current).toBe(0);
    const paused = await next(p, id);
    expect(paused.paused).toBe(true);
    expect(paused.question).toBeUndefined();
    expect(paused.attempt).toMatchObject({ status: 'in_progress', answered_count: 2 });
    await expect(start(p, await newDestination())).rejects.toThrow('attempt_in_progress');
    await priv(`update public.player_lives set regen_anchor = regen_anchor - interval '31 minutes' where player_id = $1`, [p]);
    const resumed = await next(p, id);
    expect(resumed.question.position).toBe(3);
    expect(resumed.lives.current).toBe(1);
  });

  it('impossible de démarrer sans vie', async () => {
    const p = await newPlayer();
    await setLives(p, 0);
    await expect(start(p, shared)).rejects.toThrow('no_lives');
  });

  it('abandon : la question affichée compte comme une erreur (pas d’esquive) ; nouvelle partie possible', async () => {
    const p = await newPlayer();
    const a = await start(p, shared);
    await next(p, a.attempt.id);
    const r = await rpc(p, 'quiz_abandon_attempt', [a.attempt.id]);
    expect(r.attempt.status).toBe('abandoned');
    expect(r.lives.current).toBe(2);
    expect((await start(p, shared)).attempt.id).not.toBe(a.attempt.id);
  });

  it('partie expirée (inactivité) : fermée sans retirer de vie ; plus aucune réponse acceptée', async () => {
    const p = await newPlayer();
    const a = await start(p, shared);
    const id = a.attempt.id;
    await next(p, id);
    await priv(`update public.quiz_attempts set last_activity_at = now() - interval '25 hours' where id = $1`, [id]);
    const r = await next(p, id);
    expect(r.attempt.status).toBe('expired');
    expect(r.question).toBeUndefined();
    expect(r.lives.current).toBe(3);
    const s = await submit(p, id, 1, (await answerKey(id, 1)).correct_option_id);
    expect(s.correction).toMatchObject({ timed_out: true, is_correct: false });
    await expect(submit(p, id, 2, null)).rejects.toThrow('question_not_served');
    expect(await rpc(p, 'quiz_my_active_attempt', [])).toBeNull();
  });

  it('récompenses : aucune par défaut ; valeurs de TEST attribuées une seule fois par destination', async () => {
    const p = await newPlayer();
    const d = await destinationWith(10);
    const a = await start(p, d);
    await playAll(p, a.attempt.id, [true, true, true, true, true]);
    expect(await priv('select * from public.reward_ledger where player_id = $1', [p])).toEqual([]);

    await setting('quiz_reward_rules', { destination_first_pass_xp: 50, destination_first_pass_coins: 10 });
    try {
      const p2 = await newPlayer();
      const b = await start(p2, d);
      await playAll(p2, b.attempt.id, [true, true, true, true, true]);
      const c = await start(p2, d); // rejouer une destination réussie
      await playAll(p2, c.attempt.id, [true, true, true, true, false]);
      const ledger = await priv<{ kind: string; amount: number }>('select kind, amount from public.reward_ledger where player_id = $1 order by kind', [p2]);
      expect(ledger).toEqual([
        { kind: 'coins', amount: 10 },
        { kind: 'xp', amount: 50 },
      ]);
      await expect(exec(p2, `insert into public.reward_ledger (player_id, kind, amount, reason, source_type, source_id, idempotency_key) values ($1, 'coins', 9999, 'cheat', 'x', 'x', 'x')`, [p2])).rejects.toThrow(
        'permission denied',
      );
      expect((await exec(p2, 'select kind from public.reward_ledger')).rows).toHaveLength(2);
    } finally {
      await setting('quiz_reward_rules', { destination_first_pass_xp: 0, destination_first_pass_coins: 0 });
    }
  });

  it('progression : l’étape suivante ne s’ouvre qu’après une réussite validée par le serveur', async () => {
    const stage = 100 + n();
    const first = await destinationWith(5, 'easy', stage);
    const alt = await destinationWith(5, 'easy', stage); // choix libre à la même étape
    const second = await destinationWith(5, 'easy', stage + 1);
    const p = await newPlayer();
    await expect(start(p, second)).rejects.toThrow('destination_locked');
    // Une découverte simple (sans réussite) n'ouvre rien.
    await exec(p, 'select public.record_destination_discovery($1)', [first]);
    await expect(start(p, second)).rejects.toThrow('destination_locked');
    // Échec : toujours verrouillé.
    const a = await start(p, alt);
    await playAll(p, a.attempt.id, [false, false, true, true, true]);
    await setLives(p, 3);
    await expect(start(p, second)).rejects.toThrow('destination_locked');
    const b = await start(p, first);
    await playAll(p, b.attempt.id, [true, true, true, true, false]);
    expect((await start(p, second)).attempt.status).toBe('in_progress');
  });

  it('destination indisponible ou sans assez de questions publiées', async () => {
    const p = await newPlayer();
    await expect(start(p, randomUUID())).rejects.toThrow('destination_not_available');
    const few = await destinationWith(4);
    await expect(start(p, few)).rejects.toThrow('not_enough_questions');
    // Les questions de la région complètent celles de la destination.
    await newQuestion({ region: 'CE' });
    expect((await start(p, few)).attempt.question_count).toBe(5);
  });
});

// =========================================================================================
describe('tentatives de triche', () => {
  it('le client ne peut ni écrire ses parties ni modifier son score', async () => {
    const p = await newPlayer();
    const a = await start(p, shared);
    await expect(exec(p, 'update public.quiz_attempts set score = 99999, status = $2 where id = $1', [a.attempt.id, 'passed'])).rejects.toThrow('permission denied');
    await expect(
      exec(p, `insert into public.quiz_attempts (player_id, mode, destination_id, request_id, question_count, pass_threshold, status) values ($1, 'adventure', $2, $3, 5, 0, 'passed')`, [
        p,
        shared,
        randomUUID(),
      ]),
    ).rejects.toThrow('permission denied');
    await expect(exec(p, 'update public.quiz_attempt_questions set is_correct = true')).rejects.toThrow('permission denied');
    await expect(exec(p, 'update public.player_destination_progress set completed_at = now()')).rejects.toThrow('permission denied');
    await expect(exec(p, 'update public.player_quiz_stats set total_score = 1')).rejects.toThrow('permission denied');
    await expect(exec(p, 'select public._quiz_finalize($1)', [a.attempt.id])).rejects.toThrow('permission denied');
    await expect(exec(p, 'select public._quiz_record_answer($1, 1, null, false, false)', [a.attempt.id])).rejects.toThrow('permission denied');
  });

  it('le joueur ne lit jamais la bonne réponse avant de répondre', async () => {
    const p = await newPlayer();
    const a = await start(p, shared);
    await next(p, a.attempt.id);
    expect((await exec(p, 'select correct_option_id from public.quiz_attempt_questions')).rows).toEqual([]);
    expect((await exec(p, 'select is_correct from public.question_options')).rows).toEqual([]);
    const state = await rpc(p, 'quiz_attempt_state', [a.attempt.id]);
    expect(JSON.stringify(state)).not.toMatch(/correct_option_id|explanation/);
  });

  it('requêtes falsifiées : proposition d’une autre question, question non affichée, partie d’un autre joueur', async () => {
    const p = await newPlayer();
    const other = await newPlayer();
    const a = await start(p, shared);
    await next(p, a.attempt.id);
    const foreign = (
      await priv<{ id: string }>(
        'select o.id from public.question_options o where o.question_id not in (select question_id from public.quiz_attempt_questions where attempt_id = $1) limit 1',
        [a.attempt.id],
      )
    )[0]!.id;
    await expect(submit(p, a.attempt.id, 1, foreign)).rejects.toThrow('invalid_option');
    await expect(submit(p, a.attempt.id, 2, null)).rejects.toThrow('question_not_served');
    await expect(submit(p, a.attempt.id, 9, null)).rejects.toThrow('question_not_served');
    await expect(submit(other, a.attempt.id, 1, null)).rejects.toThrow('attempt_not_found');
    await expect(next(other, a.attempt.id)).rejects.toThrow('attempt_not_found');
    expect((await exec(other, 'select id from public.quiz_attempts')).rows).toEqual([]);
    // Rien n'a été enregistré par ces tentatives.
    expect((await rpc(p, 'quiz_attempt_state', [a.attempt.id])).answers).toEqual([]);
  });

  it('visiteur non connecté : aucune fonction de jeu', async () => {
    for (const [fn, args] of [
      ['quiz_start_adventure', [shared, randomUUID()]],
      ['quiz_next_question', [randomUUID()]],
      ['quiz_submit_answer', [randomUUID(), 1, null]],
      ['quiz_my_active_attempt', []],
    ] as const) {
      await expect(rpc(null, fn, [...args])).rejects.toThrow('permission denied');
    }
  });

  it('compte sans profil : refus', async () => {
    const u = await t.createUser(`sansprofil${n()}@example.test`);
    await expect(start(u, shared)).rejects.toThrow('profile_not_found');
  });
});
