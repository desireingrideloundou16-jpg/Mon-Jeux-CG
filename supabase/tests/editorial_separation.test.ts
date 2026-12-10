import { beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from './support/db';

/**
 * Migration 0031 : séparation des responsabilités éditoriales.
 * Auteur réel, avis obligatoires (factuel, bilingue) sur la version exacte, validation finale
 * par un administrateur distinct de l'auteur, quel que soit le chemin (fonction, lot, écriture
 * directe). Toutes les questions et tous les comptes sont des données de TEST.
 */
let t: TestDb;
let author: string; // administrateur qui rédige
let validator: string; // autre administrateur
let reviewer: string; // modérateur
let reviewer2: string; // second modérateur
let importer: string; // administrateur qui importe sans être l'auteur
let suspendedAdmin: string;
let sourceId: string;
let seq = 0;

type Json = Record<string, any>;
const rpc = async (uid: string | null, fn: string, args: unknown[]) => {
  const ph = args.map((_, i) => `$${i + 1}`).join(', ');
  return (await t.as(uid, () => t.db.query<{ r: Json }>(`select public.${fn}(${ph}) as r`, args))).rows[0]!.r;
};
const exec = (uid: string | null, sql: string, params: unknown[] = []) => t.as(uid, () => t.db.query<Json>(sql, params));
const priv = <T = Json>(sql: string, params: unknown[] = []) => t.db.query<T>(sql, params).then((r) => r.rows);
const err = (p: Promise<unknown>) => p.then(() => 'ok', (e: Error) => e.message);

async function member(email: string, role: string, status = 'active') {
  const id = await t.createUser(email);
  await t.db.query('insert into public.admin_members (user_id, role, status) values ($1, $2::public.admin_role, $3)', [id, role, status]);
  return id;
}

const complete = (o: Json = {}): Json => ({
  format: 'mcq',
  difficulty: 'easy',
  category_key: 'geography',
  prompt_fr: `Question de test ${++seq} ?`,
  prompt_en: `Test question ${seq}?`,
  explanation_fr: 'Explication de test.',
  explanation_en: 'Test explanation.',
  fact_fr: 'Fait de test.',
  fact_en: 'Test fact.',
  options: [1, 2, 3, 4].map((p) => ({ position: p, label_fr: `Proposition ${p}`, label_en: `Option ${p}`, is_correct: p === 1 })),
  sources: [{ source_id: sourceId, locator: 'p. 1' }],
  ...o,
});
const save = (uid: string, q: Json, version: number | null = null) => rpc(uid, 'admin_save_question', [JSON.stringify(q), version]);
const setStatus = (uid: string, id: string, status: string, version: number) => rpc(uid, 'admin_set_question_status', [id, status, version]);
const review = (uid: string, id: string, version: number, kind: string, decision: string, comment: string | null = null) =>
  rpc(uid, 'admin_add_editorial_review', [id, version, kind, decision, comment]);
// Question humaine : jamais concernée par le mode solo (migration 0032).
const noSolo = { mode: false, validated_at: null, pending: false, confirmed_by_email: null };
// État « bêta non relue » (0033) : mode désactivé par défaut, question jamais mise en bêta.
const noBeta = { mode: false, at: null, by_email: null, auto_check: null };
const cur = async (id: string) =>
  (await priv<{ status: string; version: number; author_id: string | null; reviewed_by: string | null }>(
    'select status, version, author_id, reviewed_by from public.questions where id = $1',
    [id],
  ))[0]!;

/** Question complète rédigée par l'auteur et soumise à vérification. */
async function submitted(uid = author) {
  const d = await save(uid, complete());
  const r = await setStatus(uid, d.question.id, 'in_review', d.question.version);
  return { id: r.question.id as string, version: r.question.version as number };
}
async function approveBoth(id: string, version: number, uid = reviewer) {
  await review(uid, id, version, 'factual', 'approved');
  return review(uid, id, version, 'bilingual', 'approved');
}

beforeAll(async () => {
  t = await createTestDb();
  author = await member('auteur.sep@example.test', 'admin');
  validator = await member('validateur.sep@example.test', 'admin');
  reviewer = await member('relecteur.sep@example.test', 'moderator');
  reviewer2 = await member('relecteur2.sep@example.test', 'moderator');
  importer = await member('importateur.sep@example.test', 'admin');
  suspendedAdmin = await member('suspendu.sep@example.test', 'admin', 'suspended');
  sourceId = (await exec(author, `insert into public.content_sources (kind, title) values ('book', 'Source de test') returning id`)).rows[0]!.id;
}, 60_000);

// =========================================================================================
describe('auteur réel', () => {
  it('fixé par le serveur à la création (personne connectée), date de déclaration enregistrée', async () => {
    const d = await save(author, complete({ author_id: validator }));
    expect(d.question.author_email).toBe('auteur.sep@example.test');
    const row = (await priv('select author_id, author_declared_at, created_by from public.questions where id = $1', [d.question.id]))[0]!;
    expect(row).toMatchObject({ author_id: author, created_by: author });
    expect(row.author_declared_at).toBeInstanceOf(Date);
  });

  it('falsification par une requête client : refusée (création et modification)', async () => {
    expect(
      await err(exec(author, `insert into public.questions (format, difficulty, category_key, prompt_fr, author_id) values ('mcq', 'easy', 'history', 'Q ?', $1)`, [validator])),
    ).toContain('question_author_forged');
    const { id } = await submitted();
    expect(await err(exec(author, 'update public.questions set author_id = $2 where id = $1', [id, validator]))).toContain('question_author_immutable');
    expect(await err(exec(validator, 'update public.questions set author_id = $2 where id = $1', [id, validator]))).toContain('question_author_immutable');
    expect(await err(exec(author, `update public.questions set author_declared_at = now() - interval '1 year' where id = $1`, [id]))).toContain(
      'question_author_immutable',
    );
    expect((await cur(id)).author_id).toBe(author);
  });

  it('question IA : aucun auteur humain', async () => {
    const d = await save(author, complete({ origin: 'ai_generated' }));
    expect((await cur(d.question.id)).author_id).toBeNull();
  });
});

// =========================================================================================
describe('avis obligatoires', () => {
  it('l’auteur ne peut pas produire un avis obligatoire sur sa propre question', async () => {
    const { id, version } = await submitted();
    expect(await err(review(author, id, version, 'factual', 'approved'))).toContain('review_by_author_forbidden');
    expect(await err(review(author, id, version, 'bilingual', 'approved'))).toContain('review_by_author_forbidden');
  });

  it('version exacte, question en vérification, type et décision contrôlés, commentaire pour une demande de correction', async () => {
    const draft = await save(author, complete());
    expect(await err(review(reviewer, draft.question.id, 1, 'factual', 'approved'))).toContain('review_question_not_in_review');
    const { id, version } = await submitted();
    expect(await err(review(reviewer, id, version + 1, 'factual', 'approved'))).toContain('question_version_conflict');
    expect(await err(review(reviewer, id, version, 'general', 'approved'))).toContain('review_invalid_kind');
    expect(await err(review(reviewer, id, version, 'factual', 'approve'))).toContain('review_invalid_decision');
    expect(await err(review(reviewer, id, version, 'factual', 'changes_requested', ' '))).toContain('question_reviews_comment_needed');
    // Un joueur ou un administrateur suspendu ne donne pas d'avis.
    const player = await t.createUser(`joueur${++seq}.sep@example.test`);
    expect(await err(review(player, id, version, 'factual', 'approved'))).toContain('forbidden');
    expect(await err(review(suspendedAdmin, id, version, 'factual', 'approved'))).toContain('forbidden');
  });

  it('enregistrés séparément, journalisés, non modifiables, jamais écrits directement par un client', async () => {
    const { id, version } = await submitted();
    const d = await approveBoth(id, version);
    expect(d.reviews.map((r: Json) => [r.kind, r.verdict, r.version, r.reviewer_email])).toEqual([
      ['bilingual', 'approve', version, 'relecteur.sep@example.test'],
      ['factual', 'approve', version, 'relecteur.sep@example.test'],
    ]);
    expect(await priv(`select details from public.audit_logs where action = 'question.editorial_review' and target_id = $1 order by id`, [id])).toEqual([
      { details: { kind: 'factual', decision: 'approved', version } },
      { details: { kind: 'bilingual', decision: 'approved', version } },
    ]);
    expect(await err(exec(validator, `insert into public.question_reviews (question_id, version, reviewer_id, verdict, kind) values ($1, $2, $3, 'approve', 'factual')`, [id, version, reviewer2]))).toContain(
      'permission denied',
    );
    expect(await err(exec(reviewer, `update public.question_reviews set verdict = 'approve' where question_id = $1`, [id]))).toContain('permission denied');
    expect(await err(exec(reviewer, `delete from public.question_reviews where question_id = $1`, [id]))).toContain('permission denied');
    // Même le propriétaire de la base ne réécrit pas un avis.
    expect(await err(priv(`update public.question_reviews set comment = 'réécrit' where question_id = $1`, [id]))).toContain('question_review_immutable');
  });

  it('une remarque libre « favorable » (ancien avis sans type) ne compte jamais', async () => {
    const { id, version } = await submitted();
    await rpc(reviewer, 'admin_add_question_review', [id, 'approve', null]);
    await review(reviewer, id, version, 'bilingual', 'approved');
    expect(await err(setStatus(validator, id, 'validated', version))).toContain('question_factual_review_missing');
  });
});

// =========================================================================================
describe('validation finale : cas obligatoires', () => {
  it('un administrateur tente de valider sa propre question → REFUS (fonction et écriture directe)', async () => {
    const { id, version } = await submitted();
    await approveBoth(id, version);
    expect(await err(setStatus(author, id, 'validated', version))).toContain('question_self_validation_forbidden');
    expect(await err(exec(author, `update public.questions set status = 'validated' where id = $1`, [id]))).toContain('question_self_validation_forbidden');
    expect((await cur(id)).status).toBe('in_review');
  });

  it('un autre administrateur valide sans avis factuel → REFUS', async () => {
    const { id, version } = await submitted();
    await review(reviewer, id, version, 'bilingual', 'approved');
    expect(await err(setStatus(validator, id, 'validated', version))).toContain('question_factual_review_missing');
  });

  it('un autre administrateur valide sans avis bilingue → REFUS', async () => {
    const { id, version } = await submitted();
    await review(reviewer, id, version, 'factual', 'approved');
    expect(await err(setStatus(validator, id, 'validated', version))).toContain('question_bilingual_review_missing');
  });

  it('un modérateur valide directement → REFUS', async () => {
    const { id, version } = await submitted();
    await approveBoth(id, version, reviewer2);
    expect(await err(setStatus(reviewer, id, 'validated', version))).toContain('forbidden');
    // Écriture directe : la politique d'accès ne lui laisse aucune ligne.
    const r = await exec(reviewer, `update public.questions set status = 'validated' where id = $1`, [id]);
    expect(r.affectedRows).toBe(0);
    expect((await cur(id)).status).toBe('in_review');
  });

  it('deux avis favorables sur la version actuelle → AUTORISATION ; relecteur et validateur enregistrés', async () => {
    const { id, version } = await submitted();
    const before = await rpc(validator, 'admin_get_question', [id]);
    expect(before.editorial).toEqual({ version, factual: 'missing', bilingual: 'missing', blockers: ['question_factual_review_missing', 'question_bilingual_review_missing'], solo: noSolo, beta_unreviewed: noBeta });
    // Une même personne peut cumuler vérification et relecture : deux avis distincts.
    await approveBoth(id, version);
    expect((await rpc(validator, 'admin_get_question', [id])).editorial).toEqual({ version, factual: 'approved', bilingual: 'approved', blockers: [], solo: noSolo, beta_unreviewed: noBeta });
    expect((await rpc(author, 'admin_get_question', [id])).editorial.blockers).toEqual(['question_self_validation_forbidden']);
    const v = await setStatus(validator, id, 'validated', version);
    expect(v.question).toMatchObject({ status: 'validated', version, reviewed_by_email: 'validateur.sep@example.test', author_email: 'auteur.sep@example.test' });
    const p = await setStatus(validator, id, 'published', version);
    expect(p.question.status).toBe('published');
  });

  it('les avis portent sur une ancienne version → REFUS ; nouveaux avis obligatoires, historique conservé', async () => {
    const { id, version } = await submitted();
    await approveBoth(id, version);
    const edited = await save(author, { ...complete(), id, explanation_fr: 'Explication corrigée.' }, version);
    expect(edited.question).toMatchObject({ status: 'in_review', version: version + 1 });
    expect(edited.editorial).toMatchObject({ factual: 'missing', bilingual: 'missing' });
    expect(await err(setStatus(validator, id, 'validated', version + 1))).toContain('question_factual_review_missing');
    // L'avis porte sur la version lue : une version dépassée est refusée.
    expect(await err(review(reviewer, id, version, 'factual', 'approved'))).toContain('question_version_conflict');
    await approveBoth(id, version + 1);
    expect((await setStatus(validator, id, 'validated', version + 1)).question.status).toBe('validated');
    expect((await rpc(validator, 'admin_get_question', [id])).reviews.map((r: Json) => r.version)).toEqual([version + 1, version + 1, version, version]);
  });

  it('avis factuel défavorable → REFUS, même suivi d’un avis favorable sur la même version', async () => {
    const { id, version } = await submitted();
    await review(reviewer, id, version, 'factual', 'changes_requested', 'La source ne confirme pas la réponse.');
    await review(reviewer2, id, version, 'factual', 'approved');
    await review(reviewer2, id, version, 'bilingual', 'approved');
    expect(await err(setStatus(validator, id, 'validated', version))).toContain('question_factual_changes_requested');
    // Correction → nouvelle version → nouveaux avis.
    const fixed = await save(author, { ...complete(), id, fact_fr: 'Fait corrigé.' }, version);
    await approveBoth(id, fixed.question.version);
    expect((await setStatus(validator, id, 'validated', fixed.question.version)).question.status).toBe('validated');
  });

  it('avis bilingue défavorable → REFUS', async () => {
    const { id, version } = await submitted();
    await review(reviewer, id, version, 'factual', 'approved');
    await review(reviewer2, id, version, 'bilingual', 'changes_requested', 'La proposition 3 n’a pas le même sens en anglais.');
    expect(await err(setStatus(validator, id, 'validated', version))).toContain('question_bilingual_changes_requested');
  });

  it('auteur absent (question ancienne) → REFUS, et aucun avis obligatoire possible', async () => {
    // Écriture du propriétaire de la base, sans session : simule une question antérieure à 0031.
    const id = (
      await priv<{ id: string }>(
        `insert into public.questions (format, difficulty, category_key, prompt_fr, prompt_en, explanation_fr, explanation_en, fact_fr, fact_en)
         values ('mcq', 'easy', 'geography', 'Question ancienne ?', 'Old question?', 'E.', 'E.', 'F.', 'F.') returning id`,
      )
    )[0]!.id;
    for (const p of [1, 2, 3, 4]) {
      await priv('insert into public.question_options (question_id, position, label_fr, label_en, is_correct) values ($1, $2, $3, $3, $4)', [id, p, `P${p}`, p === 1]);
    }
    await priv('insert into public.question_sources (question_id, source_id) values ($1, $2)', [id, sourceId]);
    expect((await cur(id)).author_id).toBeNull();
    await exec(validator, `update public.questions set status = 'in_review' where id = $1`, [id]);
    const { version } = await cur(id);
    expect(await err(review(reviewer, id, version, 'factual', 'approved'))).toContain('question_author_missing');
    expect(await err(setStatus(validator, id, 'validated', version))).toContain('question_author_missing');
  });

  it('validateur distinct de l’auteur, mais un avis provient de l’auteur → REFUS', async () => {
    const { id, version } = await submitted();
    await review(reviewer, id, version, 'bilingual', 'approved');
    // La fonction refuse l'auteur ; on simule ici une ligne écrite en contournant la fonction
    // (propriétaire de la base) : la validation ne la compte toujours pas.
    await priv(`insert into public.question_reviews (question_id, version, reviewer_id, verdict, kind) values ($1, $2, $3, 'approve', 'factual')`, [id, version, author]);
    expect(await err(setStatus(validator, id, 'validated', version))).toContain('question_factual_review_missing');
  });

  // Question « ai_generated » : circuit couvert par ai_reviewed_publication.test.ts (migration 0032).
  it('question « ai_generated » : avis possibles, validateur distinct exigé hors mode solo', async () => {
    await priv(`update public.app_settings set value = '{"ai_solo_mode": false, "solo_min_delay_hours": 24}' where key = 'editorial_rules'`);
    const d = await save(author, complete({ origin: 'ai_generated' }));
    const r = await setStatus(author, d.question.id, 'in_review', d.question.version);
    await approveBoth(d.question.id, r.question.version);
    expect(await err(setStatus(reviewer, d.question.id, 'validated', r.question.version))).toContain('forbidden');
    expect((await setStatus(validator, d.question.id, 'validated', r.question.version)).question.status).toBe('validated');
  });

  it('origine modifiée artificiellement → REFUS', async () => {
    const d = await save(author, complete({ origin: 'ai_generated' }));
    expect(await err(exec(validator, `update public.questions set origin = 'human' where id = $1`, [d.question.id]))).toContain('question_origin_immutable');
    expect(await err(save(author, { ...complete(), id: d.question.id, origin: 'human' }, d.question.version))).toContain('question_origin_immutable');
    expect(await err(priv(`update public.questions set origin = 'human' where id = $1`, [d.question.id]))).toContain('question_origin_immutable');
  });

  it('modification après validation : retour en vérification, nouveaux avis et nouvelle validation', async () => {
    const { id, version } = await submitted();
    await approveBoth(id, version);
    await setStatus(validator, id, 'validated', version);
    const edited = await save(author, { ...complete(), id, prompt_en: 'Corrected question?' }, version);
    expect(edited.question).toMatchObject({ status: 'in_review', version: version + 1, reviewed_by_email: null });
    expect(await err(setStatus(validator, id, 'validated', version + 1))).toContain('question_factual_review_missing');
  });

  it('modifier et publier dans la même écriture → REFUS (version non contrôlée)', async () => {
    const { id, version } = await submitted();
    await approveBoth(id, version);
    await setStatus(validator, id, 'validated', version);
    expect(
      await err(exec(validator, `update public.questions set prompt_fr = 'Texte non relu ?', status = 'published' where id = $1`, [id])),
    ).toContain('question_changed_needs_review');
    // Modifier et valider dans la même écriture : la nouvelle version n'a aucun avis.
    const other = await submitted();
    await approveBoth(other.id, other.version);
    expect(
      await err(exec(validator, `update public.questions set prompt_fr = 'Texte non relu ?', status = 'validated' where id = $1`, [other.id])),
    ).toContain('question_factual_review_missing');
    expect(await cur(id)).toMatchObject({ status: 'validated', version });
  });

  it('validation par lot : impossible ; une écriture groupée contenant une question non conforme ne valide rien', async () => {
    const ok = await submitted();
    await approveBoth(ok.id, ok.version);
    const bad = await submitted();
    const lot = (
      await priv<{ id: string }>(
        `insert into public.content_batches (key, title_fr, origin) values ('lot-sep-${++seq}', 'Lot de test', 'human') returning id`,
      )
    )[0]!.id;
    await priv('update public.questions set batch_id = $1 where id = any($2::uuid[])', [lot, [ok.id, bad.id]]);
    expect(await err(rpc(validator, 'admin_batch_set_status', [lot, 'in_review', 'validated']))).toContain('batch_transition_forbidden');
    expect(
      await err(exec(validator, `update public.questions set status = 'validated' where id = any($1::uuid[])`, [[ok.id, bad.id]])),
    ).toContain('question_factual_review_missing');
    expect((await cur(bad.id)).status).toBe('in_review');
    expect((await cur(ok.id)).status).toBe('in_review');
    // Question par question : seule la conforme passe ; la publication groupée ne prend que les validées.
    await setStatus(validator, ok.id, 'validated', ok.version);
    expect(await rpc(validator, 'admin_batch_set_status', [lot, 'validated', 'published'])).toEqual({ changed: 1, failed: [] });
    expect((await cur(bad.id)).status).toBe('in_review');
  });

  it('sans session authentifiée (propriétaire de la base) ou par un administrateur suspendu → REFUS', async () => {
    const { id, version } = await submitted();
    await approveBoth(id, version);
    expect(await err(priv(`update public.questions set status = 'validated' where id = $1`, [id]))).toContain('question_validator_not_allowed');
    expect(await err(setStatus(suspendedAdmin, id, 'validated', version))).toContain('forbidden');
    expect((await exec(suspendedAdmin, `update public.questions set status = 'validated' where id = $1`, [id])).affectedRows).toBe(0);
    expect((await cur(id)).status).toBe('in_review');
  });

  it('les fonctions internes restent fermées aux clients', async () => {
    const { id } = await submitted();
    for (const sql of [
      `select public._question_validation_blockers(q, $2) from public.questions q where q.id = $1`,
      `select public._question_review_state(q, 'factual') from public.questions q where q.id = $1 and $2::uuid is not null`,
    ]) {
      expect(await err(exec(validator, sql, [id, validator]))).toContain('permission denied');
    }
  });
});

// =========================================================================================
describe('import d’un lot', () => {
  const SOURCES = { ref: { kind: 'official', title: 'Référence de test', url: 'https://example.test/sep', accessedOn: '2026-12-09' } };
  const item = (key: string): Json => ({
    key,
    format: 'mcq',
    difficulty: 'easy',
    category: 'geography',
    promptFr: `Question importée ${key} ?`,
    promptEn: `Imported question ${key}?`,
    options: [
      { fr: 'A', en: 'A', correct: true },
      { fr: 'B', en: 'B' },
      { fr: 'C', en: 'C' },
      { fr: 'D', en: 'D' },
    ],
    explanationFr: 'Explication.',
    explanationEn: 'Explanation.',
    factFr: 'Fait.',
    factEn: 'Fact.',
    sources: [{ key: 'ref', locator: 'p. 2' }],
    evidence: 'Passage de test.',
  });
  const batch = (key: string, origin: string, over: Json = {}) => ({ key, titleFr: `Lot ${key}`, origin, region: 'CE', sources: SOURCES, ...over });
  const imp = (b: Json, items: Json[], dry = false) => rpc(importer, 'admin_import_questions', [b, items, dry]);

  it('lot « human » : auteur obligatoire, membre actif ; aucun auteur pour un lot IA', async () => {
    expect(await err(imp(batch('sep-h-0', 'human'), [item('sep-h0')], true))).toContain('import_author_required');
    expect(await err(imp(batch('sep-h-0', 'human', { authorEmail: 'inconnu@example.test' }), [item('sep-h0')], true))).toContain('import_author_invalid');
    expect(await err(imp(batch('sep-h-0', 'human', { authorEmail: 'suspendu.sep@example.test' }), [item('sep-h0')], true))).toContain('import_author_invalid');
    await t.createUser('non.membre.sep@example.test');
    expect(await err(imp(batch('sep-h-0', 'human', { authorEmail: 'non.membre.sep@example.test' }), [item('sep-h0')], true))).toContain('import_author_invalid');
    expect(await err(imp(batch('sep-ia-0', 'ai_generated', { authorEmail: 'auteur.sep@example.test' }), [item('sep-ia0')], true))).toContain('import_author_invalid');
    expect((await imp(batch('sep-ia-1', 'ai_generated'), [item('sep-ia1')])).ok).toBe(true);
    expect((await priv(`select author_id from public.questions where content_key = 'sep-ia1'`))[0]!.author_id).toBeNull();
  });

  it('auteur réel distinct de l’importateur ; l’auteur ne relit pas, l’importateur peut valider après les avis', async () => {
    const r = await imp(batch('sep-h-1', 'human', { authorEmail: 'Relecteur2.SEP@example.test' }), [item('sep-h1')]);
    expect(r).toMatchObject({ ok: true, imported: 1 });
    const q = (
      await priv<Json>(
        `select q.id, q.version, q.author_id, q.author_declared_at, q.created_by, b.created_by batch_by
         from public.questions q join public.content_batches b on b.id = q.batch_id where q.content_key = 'sep-h1'`,
      )
    )[0]!;
    expect(q).toMatchObject({ author_id: reviewer2, created_by: importer, batch_by: importer });
    expect(q.author_declared_at).toBeInstanceOf(Date);
    expect((await rpc(importer, 'admin_get_question', [q.id])).question).toMatchObject({
      author_email: 'relecteur2.sep@example.test',
      created_by_email: 'importateur.sep@example.test',
    });
    await setStatus(importer, q.id, 'in_review', q.version);
    expect(await err(review(reviewer2, q.id, q.version, 'factual', 'approved'))).toContain('review_by_author_forbidden');
    await approveBoth(q.id, q.version);
    expect((await setStatus(importer, q.id, 'validated', q.version)).question.status).toBe('validated');
  });
});

// =========================================================================================
describe('validateur distinct des auteurs des avis obligatoires', () => {
  it('le validateur a donné l’avis factuel → REFUS (fonction et écriture directe)', async () => {
    const { id, version } = await submitted();
    await review(validator, id, version, 'factual', 'approved');
    await review(reviewer, id, version, 'bilingual', 'approved');
    expect((await rpc(validator, 'admin_get_question', [id])).editorial.blockers).toEqual(['question_validator_is_reviewer']);
    expect(await err(setStatus(validator, id, 'validated', version))).toContain('question_validator_is_reviewer');
    expect(await err(exec(validator, `update public.questions set status = 'validated' where id = $1`, [id]))).toContain('question_validator_is_reviewer');
    // Un troisième administrateur, qui n'a produit aucun avis, peut valider.
    expect((await setStatus(importer, id, 'validated', version)).question.reviewed_by_email).toBe('importateur.sep@example.test');
  });

  it('le validateur a donné l’avis bilingue → REFUS', async () => {
    const { id, version } = await submitted();
    await review(reviewer, id, version, 'factual', 'approved');
    await review(validator, id, version, 'bilingual', 'approved');
    expect(await err(setStatus(validator, id, 'validated', version))).toContain('question_validator_is_reviewer');
  });

  it('le validateur a donné les deux avis → REFUS, même dans une écriture groupée', async () => {
    const { id, version } = await submitted();
    await approveBoth(id, version, validator);
    expect(await err(setStatus(validator, id, 'validated', version))).toContain('question_validator_is_reviewer');
    const other = await submitted();
    await approveBoth(other.id, other.version);
    expect(
      await err(exec(validator, `update public.questions set status = 'validated' where id = any($1::uuid[])`, [[other.id, id]])),
    ).toContain('question_validator_is_reviewer');
    expect((await cur(other.id)).status).toBe('in_review');
  });

  it('un avis défavorable du validateur compte aussi : il ne valide pas cette version', async () => {
    const { id, version } = await submitted();
    await review(validator, id, version, 'factual', 'changes_requested', 'Source à préciser.');
    await approveBoth(id, version);
    expect(await err(setStatus(validator, id, 'validated', version))).toContain('question_validator_is_reviewer');
  });

  it('contournement : une ligne d’avis écrite hors de la fonction au nom du validateur est prise en compte', async () => {
    const { id, version } = await submitted();
    await approveBoth(id, version);
    await priv(`insert into public.question_reviews (question_id, version, reviewer_id, verdict, kind) values ($1, $2, $3, 'approve', 'factual')`, [id, version, validator]);
    expect(await err(setStatus(validator, id, 'validated', version))).toContain('question_validator_is_reviewer');
  });

  it('un avis donné sur une version précédente n’empêche pas de valider la version actuelle contrôlée par d’autres', async () => {
    const { id, version } = await submitted();
    await review(validator, id, version, 'factual', 'changes_requested', 'Date à corriger.');
    const fixed = await save(author, { ...complete(), id, fact_fr: 'Fait corrigé.' }, version);
    await approveBoth(id, fixed.question.version);
    expect((await setStatus(validator, id, 'validated', fixed.question.version)).question.status).toBe('validated');
  });
});

// =========================================================================================
describe('historique : auteur réel, créateur et modificateur distingués', () => {
  it('question importée : la révision 1 porte déjà l’auteur réel ; l’importateur reste le créateur', async () => {
    const SOURCES = { ref: { kind: 'official', title: 'Référence de test', url: 'https://example.test/sep-hist', accessedOn: '2026-12-09' } };
    const it1 = {
      key: 'sep-hist-1', format: 'mcq', difficulty: 'easy', category: 'geography',
      promptFr: 'Question historique de test ?', promptEn: 'History test question?',
      options: [{ fr: 'A', en: 'A', correct: true }, { fr: 'B', en: 'B' }, { fr: 'C', en: 'C' }, { fr: 'D', en: 'D' }],
      explanationFr: 'Explication.', explanationEn: 'Explanation.', factFr: 'Fait.', factEn: 'Fact.',
      sources: [{ key: 'ref', locator: 'p. 3' }], evidence: 'Passage de test.',
    };
    await rpc(importer, 'admin_import_questions', [
      { key: 'sep-hist', titleFr: 'Lot historique', origin: 'human', authorEmail: 'relecteur2.sep@example.test', region: 'CE', sources: SOURCES }, [it1], false,
    ]);
    const qid = (await priv<{ id: string }>(`select id from public.questions where content_key = 'sep-hist-1'`))[0]!.id;
    const revs = await priv<Json>('select version, snapshot, changed_by from public.question_revisions where question_id = $1 order by id', [qid]);
    expect(revs).toHaveLength(1);
    expect(revs[0]!.snapshot).toMatchObject({ author_id: reviewer2, created_by: importer });
    expect(revs[0]!.changed_by).toBe(importer);
    await setStatus(importer, qid, 'in_review', 1);
    const hist = await rpc(reviewer, 'admin_question_history', [qid]);
    expect(hist.map((h: Json) => [h.version, h.status, h.author_email, h.created_by_email, h.changed_by_email])).toEqual([
      [1, 'in_review', 'relecteur2.sep@example.test', 'importateur.sep@example.test', 'importateur.sep@example.test'],
      [1, 'draft', 'relecteur2.sep@example.test', 'importateur.sep@example.test', 'importateur.sep@example.test'],
    ]);
    expect(hist[0].snapshot.author_id).toBeUndefined();
  });

  it('question du back-office : auteur = créateur ; une modification par un autre administrateur est attribuée à celui-ci', async () => {
    const d = await save(author, complete());
    await save(validator, { ...complete(), id: d.question.id, explanation_fr: 'Corrigée par un autre.' }, d.question.version);
    const hist = await rpc(author, 'admin_question_history', [d.question.id]);
    expect(hist.map((h: Json) => [h.version, h.author_email, h.created_by_email, h.changed_by_email])).toEqual([
      [2, 'auteur.sep@example.test', 'auteur.sep@example.test', 'validateur.sep@example.test'],
      [1, 'auteur.sep@example.test', 'auteur.sep@example.test', 'auteur.sep@example.test'],
    ]);
  });

  it('auteur jamais réattribué, même par une fonction serveur ou le propriétaire ; fonction interne fermée', async () => {
    const d = await save(author, complete());
    expect(await err(priv('update public.questions set author_id = $2 where id = $1', [d.question.id, validator]))).toContain('question_author_immutable');
    expect(await err(exec(author, `select public._question_save($1::jsonb, null, $2)`, [JSON.stringify(complete()), validator]))).toContain('permission denied');
    // Seule exception : effacement (suppression du compte, clé étrangère « on delete set null »).
    await priv('update public.questions set author_id = null where id = $1', [d.question.id]);
    expect((await cur(d.question.id)).author_id).toBeNull();
  });
});
