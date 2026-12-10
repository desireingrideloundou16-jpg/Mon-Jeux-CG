import { randomUUID } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import { TEST_POINT, loadTestBoundaries } from './support/playable';
import { createTestDb, type TestDb } from './support/db';

/**
 * Gestion de la banque de questions par le back-office (migration 0008).
 * Toutes les questions sont des données de TEST.
 */
let t: TestDb;
let admin: string;
let admin2: string;
let moderator: string;
let suspended: string;
let player: string;
let sourceA: string;
let sourceB: string;
let destCE: string;
let seq = 0;
const n = () => ++seq;

type Json = Record<string, any>;
const rpc = async (uid: string | null, fn: string, args: unknown[]) => {
  const ph = args.map((_, i) => `$${i + 1}`).join(', ');
  return (await t.as(uid, () => t.db.query<{ r: Json }>(`select public.${fn}(${ph}) as r`, args))).rows[0]!.r;
};
const priv = <T = Json>(sql: string, params: unknown[] = []) => t.db.query<T>(sql, params).then((r) => r.rows);

async function member(email: string, role: string, status = 'active') {
  const id = await t.createUser(email);
  await t.db.query('insert into public.admin_members (user_id, role, status) values ($1, $2::public.admin_role, $3)', [id, role, status]);
  return id;
}

const options4 = (correct = 1) =>
  [1, 2, 3, 4].map((p) => ({ position: p, label_fr: `Proposition ${p}`, label_en: `Option ${p}`, is_correct: p === correct }));
const complete = (o: Json = {}): Json => ({
  format: 'mcq',
  difficulty: 'easy',
  category_key: 'geography',
  prompt_fr: `Question de test ${n()} ?`,
  prompt_en: 'Test question?',
  explanation_fr: 'Explication de test.',
  explanation_en: 'Test explanation.',
  fact_fr: 'Fait de test.',
  fact_en: 'Test fact.',
  options: options4(),
  sources: [{ source_id: sourceA, locator: 'p. 12' }],
  ...o,
});
const save = (q: Json, version: number | null = null, uid = admin) => rpc(uid, 'admin_save_question', [JSON.stringify(q), version]);
const setStatus = (id: string, status: string, version: number, uid = admin) => rpc(uid, 'admin_set_question_status', [id, status, version]);
/** Deux avis obligatoires favorables (modérateur, distinct de l'auteur) sur la version courante. */
async function approve(id: string, version: number) {
  let r: Json = {};
  for (const kind of ['factual', 'bilingual']) r = await rpc(moderator, 'admin_add_editorial_review', [id, version, kind, 'approved', null]);
  return r;
}
/**
 * Fait passer une question par tout le circuit jusqu'à la publication. Migration 0031 : la
 * question est rédigée par « admin » ; avis du modérateur, validation et publication par admin2.
 */
async function publish(id: string) {
  let r = await rpc(admin, 'admin_get_question', [id]);
  r = await setStatus(id, 'in_review', r.question.version);
  r = await approve(id, r.question.version);
  for (const s of ['validated', 'published']) r = await setStatus(id, s, r.question.version, admin2);
  return r;
}
const search = (uid: string, f: Json = {}) =>
  rpc(uid, 'admin_search_questions', [
    f.query ?? null, f.category ?? null, f.region ?? null, f.destination ?? null, f.difficulty ?? null, f.format ?? null,
    f.status ?? null, f.language ?? null, f.origin ?? null, f.limit ?? 25, f.offset ?? 0,
  ]);

beforeAll(async () => {
  t = await createTestDb();
  admin = await member('admin.qb@example.test', 'admin');
  admin2 = await member('admin2.qb@example.test', 'super_admin');
  moderator = await member('modo.qb@example.test', 'moderator');
  suspended = await member('suspendu.qb@example.test', 'admin', 'suspended');
  player = await t.createUser('joueur.qb@example.test');
  await t.as(player, () => t.db.query(`select public.create_my_profile('Joueur_QB', 'CE', 'fr')`));
  const src = async (title: string) =>
    (await t.as(admin, () => t.db.query<{ id: string }>(`insert into public.content_sources (kind, title) values ('book', $1) returning id`, [title]))).rows[0]!.id;
  sourceA = await src('Source de test A');
  sourceB = await src('Source de test B');
  await loadTestBoundaries(t, sourceA);
  destCE = (
    await t.as(admin, () =>
      t.db.query<{ id: string }>(
        `insert into public.destinations (slug, region_code, categories, name_fr, name_en, summary_fr, summary_en)
         values ('qb-test', 'CE', '{city}', 'Destination test', 'Test destination', 'R.', 'S.') returning id`,
      ),
    )
  ).rows[0]!.id;
});

// =========================================================================================
describe('création et modification', () => {
  it('création : brouillon, référence stable, version 1 complète dans l’historique, auteur', async () => {
    const r = await save(complete());
    expect(r.question).toMatchObject({ status: 'draft', version: 1, origin: 'human', created_by_email: 'admin.qb@example.test' });
    expect(r.question.ref).toMatch(/^Q\d{6}$/);
    expect(r.options).toHaveLength(4);
    expect(r.sources).toEqual([expect.objectContaining({ source_id: sourceA, locator: 'p. 12', title: 'Source de test A' })]);
    const hist = await rpc(admin, 'admin_question_history', [r.question.id]);
    expect(hist).toHaveLength(1);
    expect(hist[0]).toMatchObject({ version: 1, status: 'draft', changed_by_email: 'admin.qb@example.test' });
    expect(hist[0].snapshot.options).toHaveLength(4);
    expect(hist[0].snapshot.sources).toEqual([{ source_id: sourceA, locator: 'p. 12' }]);
  });

  it('les trois formats', async () => {
    const tf = await save(
      complete({ format: 'true_false', options: [{ position: 1, label_fr: 'Vrai', label_en: 'True', is_correct: false }, { position: 2, label_fr: 'Faux', label_en: 'False', is_correct: true }] }),
    );
    expect((await publish(tf.question.id)).question.status).toBe('published');
    const photo = await save(
      complete({
        format: 'photo_id', media_path: 'questions/test/photo-01.webp', media_alt_fr: 'Paysage', media_alt_en: 'Landscape',
        media_caption_fr: 'Légende', media_caption_en: 'Caption', media_credit: 'Crédit de test', media_license: 'CC BY 4.0',
        media_source_id: sourceB, media_rights_verified: true,
      }),
    );
    expect(photo.question).toMatchObject({ media_caption_fr: 'Légende', media_caption_en: 'Caption', media_source_id: sourceB });
    expect((await publish(photo.question.id)).question.status).toBe('published');
    expect((await publish((await save(complete())).question.id)).question.status).toBe('published');
  });

  it('modification : UNE seule nouvelle version par enregistrement (texte + propositions + sources)', async () => {
    const r = await save(complete());
    const id = r.question.id;
    const edited = await save(
      { ...complete(), id, prompt_fr: 'Texte corrigé ?', options: options4(3), sources: [{ source_id: sourceB, locator: 'chap. 2' }] },
      1,
    );
    expect(edited.question).toMatchObject({ version: 2, prompt_fr: 'Texte corrigé ?' });
    expect(edited.options.find((o: Json) => o.is_correct).position).toBe(3);
    // Identifiants des propositions conservés (historique des parties).
    expect(edited.options.map((o: Json) => o.id)).toEqual(r.options.map((o: Json) => o.id));
    const hist = await rpc(admin, 'admin_question_history', [id]);
    expect(hist.map((h: Json) => h.version)).toEqual([2, 1]);
    expect(hist[1].snapshot.prompt_fr).not.toBe('Texte corrigé ?'); // version précédente conservée
    expect(hist[0].snapshot.sources).toEqual([{ source_id: sourceB, locator: 'chap. 2' }]);
  });

  it('enregistrer sans rien changer ne crée pas de version', async () => {
    const q = complete();
    const r = await save(q);
    const again = await save({ ...q, id: r.question.id }, 1);
    expect(again.question.version).toBe(1);
  });

  it('modification concurrente : la seconde est refusée, rien n’est écrasé', async () => {
    const r = await save(complete());
    const id = r.question.id;
    await save({ ...complete(), id, prompt_fr: 'Version de A ?' }, 1, admin);
    await expect(save({ ...complete(), id, prompt_fr: 'Version de B ?' }, 1, admin2)).rejects.toThrow('question_version_conflict');
    expect((await rpc(admin, 'admin_get_question', [id])).question.prompt_fr).toBe('Version de A ?');
    await expect(setStatus(id, 'in_review', 1)).rejects.toThrow('question_version_conflict');
  });

  it('la référence est définitive', async () => {
    const r = await save(complete());
    await expect(t.as(admin, () => t.db.query(`update public.questions set ref = 'Q999999' where id = $1`, [r.question.id]))).rejects.toThrow(
      'question_ref_immutable',
    );
  });
});

// =========================================================================================
describe('circuit de validation', () => {
  it('brouillon → vérification → validée → publiée → archivée ; relecteur enregistré', async () => {
    const r = await save(complete());
    const id = r.question.id;
    let s = await setStatus(id, 'in_review', 1);
    // Migration 0031 : l'auteur (admin) ne valide plus lui-même. Avis obligatoires puis
    // validation par un autre administrateur (admin2), enregistré comme relecteur.
    s = await approve(id, s.question.version);
    s = await setStatus(id, 'validated', s.question.version, admin2);
    expect(s.question).toMatchObject({ status: 'validated', reviewed_by_email: 'admin2.qb@example.test', author_email: 'admin.qb@example.test' });
    s = await setStatus(id, 'published', s.question.version);
    expect(s.question.published_at).toBeTruthy();
    s = await setStatus(id, 'archived', s.question.version);
    expect(s.question.status).toBe('archived');
    const statuses = (await rpc(admin, 'admin_question_history', [id])).map((h: Json) => h.status).reverse();
    expect(statuses).toEqual(['draft', 'in_review', 'validated', 'published', 'archived']);
  });

  it('pas de publication directe ; contrôles de qualité avant validation', async () => {
    const id = (await save(complete())).question.id;
    await expect(setStatus(id, 'published', 1)).rejects.toThrow('question_invalid_status');
    const cases: [Json, string][] = [
      [{ prompt_en: '' }, 'question_incomplete'],
      [{ explanation_en: null }, 'question_incomplete'],
      [{ fact_fr: ' ' }, 'question_incomplete'],
      [{ options: options4().slice(0, 3) }, 'question_invalid_options'],
      [{ options: options4().map((o) => ({ ...o, label_en: o.position === 2 ? '' : o.label_en })) }, 'question_invalid_options'],
      [{ options: options4().map((o) => ({ ...o, is_correct: false })) }, 'question_invalid_options'],
      [{ sources: [] }, 'question_unsourced'],
      [{ format: 'photo_id' }, 'question_media_incomplete'],
      [{ media_path: 'questions/test/a.webp', media_alt_fr: 'A', media_alt_en: 'A', media_credit: 'C', media_license: 'L' }, 'question_media_incomplete'],
    ];
    for (const [patch, code] of cases) {
      const q = (await save(complete(patch))).question;
      const r = await setStatus(q.id, 'in_review', 1);
      await expect(setStatus(q.id, 'validated', r.question.version)).rejects.toThrow(code);
    }
  });

  it('catégorie désactivée : validation refusée', async () => {
    await priv(`insert into public.quiz_categories (key, name_fr, name_en, is_active) values ('inactive_test', 'Inactive', 'Inactive', false)`);
    const q = (await save(complete({ category_key: 'inactive_test' }))).question;
    const r = await setStatus(q.id, 'in_review', 1);
    await expect(setStatus(q.id, 'validated', r.question.version)).rejects.toThrow('question_invalid_category');
  });

  it('une question d’origine IA suit le circuit : sans avis obligatoires, refusée ; origine définitive', async () => {
    const q = (await save(complete({ origin: 'ai_generated' }))).question;
    const r = await setStatus(q.id, 'in_review', 1);
    await expect(setStatus(q.id, 'validated', r.question.version)).rejects.toThrow('question_factual_review_missing');
    // L'origine ne peut pas être « corrigée » par l'enregistrement.
    const again = await save({ ...complete(), id: q.id, origin: 'human' }, r.question.version).catch((e: Error) => e);
    expect(String(again)).toMatch(/question_origin_immutable/);
  });

  it('corriger une question publiée la renvoie en vérification ; la version publiée reste dans l’historique', async () => {
    const id = (await save(complete())).question.id;
    const pub = await publish(id);
    const edited = await save({ ...complete(), id, explanation_fr: 'Explication corrigée.' }, pub.question.version);
    expect(edited.question).toMatchObject({ status: 'in_review', version: pub.question.version + 1, reviewed_by_email: null });
    const hist = await rpc(admin, 'admin_question_history', [id]);
    const published = hist.find((h: Json) => h.status === 'published');
    expect(published.snapshot.explanation_fr).toBe('Explication de test.');
  });

  it('suppression : brouillon jamais joué uniquement ; sinon archivage', async () => {
    const draft = (await save(complete())).question.id;
    await rpc(admin, 'admin_delete_draft_question', [draft]);
    await expect(rpc(admin, 'admin_get_question', [draft])).rejects.toThrow('question_not_found');
    const pub = (await save(complete())).question.id;
    await publish(pub);
    await expect(rpc(admin, 'admin_delete_draft_question', [pub])).rejects.toThrow('question_not_deletable');
  });

  it('avis des modérateurs : enregistrés, journalisés, sans changer le statut', async () => {
    const id = (await save(complete())).question.id;
    const r = await rpc(moderator, 'admin_add_question_review', [id, 'request_changes', 'La source ne cite pas cette date.']);
    expect(r.question.status).toBe('draft');
    expect(r.reviews[0]).toMatchObject({ verdict: 'request_changes', version: 1, reviewer_email: 'modo.qb@example.test' });
    await expect(rpc(moderator, 'admin_add_question_review', [id, 'request_changes', ''])).rejects.toThrow('question_reviews_comment_needed');
    await rpc(moderator, 'admin_add_question_review', [id, 'approve', null]);
    expect(await priv(`select action from public.audit_logs where target_id = $1 and action = 'question.review'`, [id])).toHaveLength(2);
  });

  it('chaque changement de statut est journalisé', async () => {
    const id = (await save(complete())).question.id;
    await setStatus(id, 'in_review', 1);
    const logs = await priv<{ details: Json; actor_id: string }>(
      `select details, actor_id from public.audit_logs where target_id = $1 and action = 'questions.update' order by id`,
      [id],
    );
    expect(logs.at(-1)).toMatchObject({ actor_id: admin, details: { from: 'draft', to: 'in_review' } });
  });
});

// =========================================================================================
describe('données invalides', () => {
  it.each([
    [{ options: [...options4(), { position: 5, label_fr: 'X', label_en: 'X', is_correct: false }] }, 'question_invalid_options'],
    [{ options: options4().map((o) => ({ ...o, is_correct: true })) }, 'question_invalid_options'],
    [{ options: options4().map((o) => ({ ...o, position: o.position === 4 ? 6 : o.position })) }, 'question_invalid_options'],
    [{ difficulty: 'extreme' }, 'foreign key'],
    [{ difficulty: null }, 'null value'],
    [{ category_key: 'inexistante' }, 'foreign key'],
    [{ format: 'free_text' }, 'check constraint'],
    [{ prompt_fr: '', prompt_en: '' }, 'questions_has_prompt'],
    [{ prompt_fr: 'x'.repeat(501) }, 'check constraint'],
    [{ media_path: 'https://exemple.test/a.webp' }, 'check constraint'],
    [{ destination_id: 'dest', region_code: 'NO' }, 'geo_hierarchy_mismatch'],
    [{ origin: 'robot' }, 'check constraint'],
  ])('%o → %s', async (patch, code) => {
    const q = complete(patch as Json);
    if (q.destination_id === 'dest') q.destination_id = destCE;
    await expect(save(q)).rejects.toThrow(code);
  });

  it('région déduite de la destination', async () => {
    const r = await save(complete({ destination_id: destCE }));
    expect(r.question.region_code).toBe('CE');
  });
});

// =========================================================================================
describe('recherche, filtres et pagination', () => {
  beforeAll(async () => {
    const tag = 'Recherche-zeta';
    for (let i = 0; i < 12; i++) await save(complete({ prompt_fr: `${tag} ${i} ?`, difficulty: i % 3 === 0 ? 'hard' : 'easy' }));
    await save(complete({ prompt_fr: `${tag} sans anglais ?`, prompt_en: null, category_key: 'history', format: 'true_false', options: [] }));
    const pub = (await save(complete({ prompt_fr: `${tag} publiée ?`, region_code: 'LT' }))).question.id;
    await publish(pub);
  });

  it('recherche par texte (FR ou EN) ou par référence, insensible à la casse', async () => {
    expect((await search(admin, { query: 'RECHERCHE-ZETA' })).total).toBe(14);
    const one = (await search(admin, { query: 'zeta 7 ?' })).items;
    expect(one).toHaveLength(1);
    expect((await search(admin, { query: one[0].ref })).items[0].id).toBe(one[0].id);
    // Les caractères spéciaux sont cherchés littéralement.
    expect((await search(admin, { query: '%' })).total).toBe(0);
  });

  it('filtres : catégorie, région, destination, difficulté, format, statut, langue, origine', async () => {
    const z = { query: 'recherche-zeta' };
    expect((await search(admin, { ...z, difficulty: 'hard' })).total).toBe(4);
    expect((await search(admin, { ...z, category: 'history' })).total).toBe(1);
    expect((await search(admin, { ...z, format: 'true_false' })).total).toBe(1);
    expect((await search(admin, { ...z, status: 'published' })).total).toBe(1);
    expect((await search(admin, { ...z, region: 'LT' })).total).toBe(1);
    expect((await search(admin, { ...z, language: 'missing_en' })).total).toBe(1);
    expect((await search(admin, { ...z, language: 'complete' })).total).toBe(13);
    expect((await search(admin, { ...z, origin: 'ai_generated' })).total).toBe(0);
    expect((await search(admin, { destination: destCE })).items.every((q: Json) => q.destination_id === destCE)).toBe(true);
    await expect(search(admin, { language: 'xx' })).rejects.toThrow('invalid_filter');
  });

  it('pagination : pages disjointes, total exact, taille plafonnée à 100', async () => {
    const z = { query: 'recherche-zeta', limit: 5 };
    const p1 = await search(admin, { ...z, offset: 0 });
    const p3 = await search(admin, { ...z, offset: 10 });
    expect(p1).toMatchObject({ total: 14, limit: 5, offset: 0 });
    expect(p1.items).toHaveLength(5);
    expect(p3.items).toHaveLength(4);
    expect(p1.items.map((q: Json) => q.id).filter((id: string) => p3.items.some((x: Json) => x.id === id))).toEqual([]);
    expect((await search(admin, { limit: 5000 })).limit).toBe(100);
    expect(p1.items[0]).toEqual(expect.objectContaining({ created_at: expect.any(String), updated_at: expect.any(String), ref: expect.any(String) }));
  });
});

// =========================================================================================
describe('permissions', () => {
  it('modérateur : consulte, cherche, voit l’historique ; ne crée, ne modifie ni ne publie', async () => {
    const id = (await save(complete())).question.id;
    expect((await rpc(moderator, 'admin_get_question', [id])).question.id).toBe(id);
    expect((await search(moderator)).total).toBeGreaterThan(0);
    expect(await rpc(moderator, 'admin_question_history', [id])).toHaveLength(1);
    await expect(save(complete(), null, moderator)).rejects.toThrow('forbidden');
    await expect(save({ ...complete(), id }, 1, moderator)).rejects.toThrow('forbidden');
    await expect(setStatus(id, 'in_review', 1, moderator)).rejects.toThrow('forbidden');
    await expect(rpc(moderator, 'admin_delete_draft_question', [id])).rejects.toThrow('forbidden');
  });

  it('joueur et administrateur suspendu : aucun accès ; visiteur : fonctions inaccessibles', async () => {
    const id = (await save(complete())).question.id;
    for (const uid of [player, suspended]) {
      await expect(rpc(uid, 'admin_get_question', [id])).rejects.toThrow('forbidden');
      await expect(search(uid)).rejects.toThrow('forbidden');
      await expect(rpc(uid, 'admin_question_history', [id])).rejects.toThrow('forbidden');
      await expect(rpc(uid, 'admin_add_question_review', [id, 'approve', null])).rejects.toThrow('forbidden');
      await expect(save(complete(), null, uid)).rejects.toThrow('forbidden');
    }
    await expect(rpc(null, 'admin_get_question', [id])).rejects.toThrow('permission denied');
    await expect(rpc(null, 'admin_save_question', [JSON.stringify(complete()), null])).rejects.toThrow('permission denied');
    expect((await t.as(player, () => t.db.query('select * from public.question_reviews'))).rows).toEqual([]);
  });

  it('les fonctions internes restent fermées aux clients', async () => {
    const id = (await save(complete())).question.id;
    await expect(t.as(admin, () => t.db.query('select public._question_snapshot_of($1)', [id]))).rejects.toThrow('permission denied');
    await expect(t.as(admin, () => t.db.query(`select public._require_role('moderator')`))).rejects.toThrow('permission denied');
  });
});

// =========================================================================================
describe('parties en cours et terminées', () => {
  /** Destination publiée avec 5 questions publiées. */
  async function playableDestination() {
    const slug = `qb-jeu-${n()}`;
    const d = (
      await t.as(admin, () =>
        t.db.query<{ id: string }>(
          // Jouable (migration 0010) : cartographiée, coordonnées de TEST vérifiées et sourcées.
          `insert into public.destinations (slug, region_code, categories, name_fr, name_en, summary_fr, summary_en,
             latitude, longitude, coordinates_source_id, coordinates_verified, on_map)
           values ($1, 'SU', '{city}', 'D', 'D', 'R.', 'S.', $2, $3, $4, true, true) returning id`,
          [slug, TEST_POINT.latitude, TEST_POINT.longitude, sourceA],
        ),
      )
    ).rows[0]!.id;
    await t.as(admin, () => t.db.query('insert into public.destination_sources (destination_id, source_id) values ($1, $2)', [d, sourceA]));
    await t.as(admin, () => t.db.query(`update public.destinations set status = 'published' where id = $1`, [d]));
    const ids: string[] = [];
    for (let i = 0; i < 5; i++) {
      const id = (await save(complete({ destination_id: d, prompt_fr: `Partie ${i} ?` }))).question.id;
      await publish(id);
      ids.push(id);
    }
    return d;
  }

  it('une question corrigée pendant une partie : la partie garde la version choisie au départ', async () => {
    const d = await playableDestination();
    const p = await t.createUser(`joueur.partie${n()}@example.test`);
    await t.as(p, () => t.db.query(`select public.create_my_profile($1, 'CE', 'fr')`, [`Partie_${n()}`]));
    const start = await rpc(p, 'quiz_start_adventure', [d, randomUUID()]);
    const attempt = start.attempt.id;
    const q = await rpc(p, 'quiz_next_question', [attempt]);
    const servedPrompt = q.question.prompt.fr;
    const row = (await priv<{ question_id: string; question_version: number; correct_option_id: string }>(
      'select question_id, question_version, correct_option_id from public.quiz_attempt_questions where attempt_id = $1 and position = 1',
      [attempt],
    ))[0]!;
    // L'administrateur corrige le texte, les propositions et la bonne réponse pendant la partie.
    const current = await rpc(admin, 'admin_get_question', [row.question_id]);
    await save(
      { ...complete(), id: row.question_id, destination_id: d, prompt_fr: 'Texte corrigé pendant la partie ?', explanation_fr: 'Nouvelle explication.', options: options4(2).map((o) => ({ ...o, label_fr: `Nouveau ${o.position}` })) },
      current.question.version,
    );
    const again = await rpc(p, 'quiz_next_question', [attempt]);
    expect(again.question.prompt.fr).toBe(servedPrompt);
    expect(again.question.options.map((o: Json) => o.label.fr)).not.toContain('Nouveau 1');
    const ans = await rpc(p, 'quiz_submit_answer', [attempt, 1, row.correct_option_id]);
    // Correction cohérente avec la version jouée.
    expect(ans.correction).toMatchObject({ is_correct: true, correct_option_id: row.correct_option_id, explanation: { fr: 'Explication de test.' } });
    // La question corrigée n'est plus publiée : elle ne sera pas proposée tant qu'elle n'est pas revalidée.
    expect((await rpc(admin, 'admin_get_question', [row.question_id])).question.status).toBe('in_review');
    expect((await rpc(admin, 'admin_get_question', [row.question_id])).usage).toEqual({ attempts: 1, in_progress: 1 });
  });

  it('une proposition déjà jouée ne peut pas disparaître (passage en vrai/faux refusé)', async () => {
    const d = await playableDestination();
    const p = await t.createUser(`joueur.partie${n()}@example.test`);
    await t.as(p, () => t.db.query(`select public.create_my_profile($1, 'CE', 'fr')`, [`Partie_${n()}`]));
    const start = await rpc(p, 'quiz_start_adventure', [d, randomUUID()]);
    const qid = (await priv<{ question_id: string }>('select question_id from public.quiz_attempt_questions where attempt_id = $1 and position = 1', [start.attempt.id]))[0]!.question_id;
    const current = await rpc(admin, 'admin_get_question', [qid]);
    await expect(
      save({ ...complete(), id: qid, destination_id: d, format: 'true_false', options: options4().slice(0, 2) }, current.question.version),
    ).rejects.toThrow('question_in_use');
    await expect(rpc(admin, 'admin_delete_draft_question', [qid])).rejects.toThrow('question_not_deletable');
  });
});
