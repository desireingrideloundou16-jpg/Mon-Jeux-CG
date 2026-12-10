import { beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from './support/db';

/**
 * Migration 0022 : production du contenu (lots, identifiants stables, import contrôlé avec aperçu,
 * contrôles de qualité, actions groupées sans validation groupée, tableau de suivi, catalogue).
 * Données de TEST uniquement (sources « example.test »).
 */
let t: TestDb;
let admin: string;
let moderator: string;
/** Auteur réel déclaré des lots « human » (migration 0031) : membre actif, distinct de l'importateur. */
let author: string;
let player: string;
type Json = Record<string, any>;
const q1 = async <T = Json>(uid: string | null, sql: string, params: unknown[] = []) => (await t.as(uid, () => t.db.query<T>(sql, params))).rows[0]!;
const priv = <T = Json>(sql: string, params: unknown[] = []) => t.db.query<T>(sql, params).then((r) => r.rows);
const rpc = async (uid: string | null, fn: string, args: unknown[] = []) => {
  const ph = args.map((_, i) => `$${i + 1}`).join(', ');
  return (await q1<{ r: Json }>(uid, `select public.${fn}(${ph}) as r`, args)).r;
};
const err = (p: Promise<unknown>) => p.then(() => 'ok', (e: Error) => e.message);

async function member(email: string, role: string) {
  const id = await t.createUser(email);
  await t.db.query(`insert into public.admin_members (user_id, role, status) values ($1, $2::public.admin_role, 'active')`, [id, role]);
  return id;
}

const SOURCES = {
  ref: { kind: 'official', title: 'Référence de test', publisher: 'Éditeur de test', url: 'https://example.test/reference', accessedOn: '2026-12-07' },
};
const item = (key: string, promptFr: string, over: Json = {}): Json => ({
  key,
  format: 'mcq',
  difficulty: 'easy',
  category: 'geography',
  promptFr,
  promptEn: `EN ${promptFr}`,
  options: [
    { fr: 'Réponse A', en: 'Answer A', correct: true },
    { fr: 'Réponse B', en: 'Answer B' },
    { fr: 'Réponse C', en: 'Answer C' },
    { fr: 'Réponse D', en: 'Answer D' },
  ],
  explanationFr: 'Explication.',
  explanationEn: 'Explanation.',
  factFr: 'Information complémentaire.',
  factEn: 'Additional fact.',
  sources: [{ key: 'ref', locator: 'p. 12' }],
  evidence: 'Passage de la source de test.',
  ...over,
});
const batch = (key: string, origin: string | null = 'ai_generated', over: Json = {}) => ({ key, titleFr: `Lot ${key}`, origin, region: 'CE', sources: SOURCES, ...over });

beforeAll(async () => {
  t = await createTestDb();
  admin = await member('admin.content@example.test', 'admin');
  moderator = await member('moderateur.content@example.test', 'moderator');
  author = await member('auteur.content@example.test', 'moderator');
  player = await t.createUser('joueur.content@example.test');
}, 60_000);

describe('import contrôlé', () => {
  it('aperçu sans écriture : erreurs par question, doublons, questions proches, origine obligatoire', async () => {
    expect(await err(rpc(admin, 'admin_import_questions', [batch('lot-sans-origine', null), [item('q-a', 'Question a')], true]))).toContain('import_origin_required');
    expect(await err(rpc(player, 'admin_import_questions', [batch('lot-joueur'), [item('q-a', 'Question a')], true]))).toContain('forbidden');
    expect(await err(rpc(moderator, 'admin_import_questions', [batch('lot-mod'), [item('q-a', 'Question a')], true]))).toContain('forbidden');

    const items = [
      item('cp-chef-lieu-centre', 'Quelle ville est le chef-lieu de la région du Centre ?'),
      item('cp-chef-lieu-centre-bis', 'Quelle ville est le chef lieu de la region du Centre ?'), // doublon exact une fois normalisé
      item('cp-bad', 'Question incomplète', { options: [{ fr: 'Oui', en: 'Yes', correct: true }, { fr: 'Oui', en: 'Yes', correct: true }], factEn: '', sources: ['inconnue'] }),
      item('cp-photo', 'Qui voit-on sur cette photo ?', { format: 'photo_id' }),
      item('cp-nombres', 'Combien de départements compte la région du Centre ?', { promptEn: 'How many departments does the Centre region have? (11)' }),
      item('cp-proche', 'Quelle ville est le chef-lieu administratif de la grande région du Centre ?'),
      item('cp-demo', '[DÉMO] Question de démonstration'),
    ];
    const before = (await priv('select count(*)::int n from public.questions'))[0]!.n;
    const r = await rpc(admin, 'admin_import_questions', [batch('lot-test-1'), items, true]);
    expect((await priv('select count(*)::int n from public.questions'))[0]!.n).toBe(before);
    expect(r).toMatchObject({ dry_run: true, ok: false, imported: 0, total: 7, origin: 'ai_generated' });
    const by = Object.fromEntries((r.items as Json[]).map((x) => [x.key, x]));
    expect(by['cp-chef-lieu-centre'].errors).toEqual(['duplicate_in_batch']);
    expect(by['cp-bad'].errors).toEqual(expect.arrayContaining(['correct_count', 'duplicate_option', 'missing_factEn', 'options_count', 'unknown_source']));
    expect(by['cp-photo'].errors).toContain('photo_requires_editor');
    expect(by['cp-nombres'].errors).toEqual([]);
    expect(by['cp-nombres'].warnings).toContain('numbers_mismatch_prompt');
    expect(by['cp-proche'].warnings).toContain('similar');
    expect(by['cp-proche'].similar[0]).toMatchObject({ key: 'cp-chef-lieu-centre', status: 'batch' });
    expect(by['cp-demo'].errors).toContain('demo_marker');
    // Avec des erreurs, même hors aperçu, rien n'est écrit.
    expect(await rpc(admin, 'admin_import_questions', [batch('lot-test-1'), items, false])).toMatchObject({ ok: false, imported: 0 });
    expect((await priv(`select count(*)::int n from public.content_batches`))[0]!.n).toBe(0);
  });

  it('import réel : brouillons, origine du lot conservée, clé stable, sources et références, aucune nouvelle version', async () => {
    const items = [
      item('cp-region-centre', 'Quelle ville est le chef-lieu de la région du Centre ?'),
      item('cp-vrai-faux', 'Le Mfoundi est un département de la région du Centre.', {
        format: 'true_false', difficulty: 'medium',
        options: [{ fr: 'Vrai', en: 'True', correct: true }, { fr: 'Faux', en: 'False' }],
      }),
    ];
    const r = await rpc(admin, 'admin_import_questions', [batch('lot-centre-1'), items, false]);
    expect(r).toMatchObject({ ok: true, imported: 2, dry_run: false });
    const rows = await priv(`select q.content_key, q.status, q.origin, q.version, q.region_code, q.editor_notes, b.key batch,
                                    (select count(*)::int from public.question_options o where o.question_id = q.id) opts,
                                    (select s.locator from public.question_sources s where s.question_id = q.id) locator,
                                    (select count(*)::int from public.question_revisions v where v.question_id = q.id) revisions
                             from public.questions q join public.content_batches b on b.id = q.batch_id order by q.content_key`);
    expect(rows).toEqual([
      expect.objectContaining({ content_key: 'cp-region-centre', status: 'draft', origin: 'ai_generated', version: 1, region_code: 'CE', batch: 'lot-centre-1', opts: 4, locator: 'p. 12', revisions: 1 }),
      expect.objectContaining({ content_key: 'cp-vrai-faux', status: 'draft', origin: 'ai_generated', version: 1, opts: 2 }),
    ]);
    expect(rows[0]!.editor_notes).toContain('[cp-region-centre] Preuve : Passage de la source de test.');
    expect((await priv(`select count(*)::int n from public.content_sources where url = 'https://example.test/reference'`))[0]!.n).toBe(1);

    // Réimport : clés prises, doublons exacts, lot existant → refus sans écriture.
    const again = await rpc(admin, 'admin_import_questions', [batch('lot-centre-1'), items, true]);
    expect(again).toMatchObject({ ok: false, batch_exists: true });
    expect(again.items[0].errors).toEqual(expect.arrayContaining(['duplicate_exact', 'key_exists']));

    // Un lot humain réutilise la source existante (par adresse).
    // Migration 0031 : un lot humain déclare son auteur réel (authorEmail).
    const h = await rpc(admin, 'admin_import_questions', [batch('lot-humain-1', 'human', { authorEmail: 'auteur.content@example.test' }),
      [item('cp-humain', 'Quel fleuve traverse la ville d’Édéa ?', { category: 'geography', region: 'LT' })], false]);
    expect(h).toMatchObject({ ok: true, imported: 1 });
    expect((await priv(`select author_id, created_by from public.questions where content_key = 'cp-humain'`))[0]).toEqual({ author_id: author, created_by: admin });
    expect((await priv(`select count(*)::int n from public.content_sources where url = 'https://example.test/reference'`))[0]!.n).toBe(1);
  });
});

describe('actions groupées', () => {
  it('soumission du lot, jamais de validation groupée ; question IA sans avis refusée ; validation individuelle humaine', async () => {
    const ai = (await priv(`select id from public.content_batches where key = 'lot-centre-1'`))[0]!.id;
    const hu = (await priv(`select id from public.content_batches where key = 'lot-humain-1'`))[0]!.id;
    expect(await err(rpc(admin, 'admin_batch_set_status', [ai, 'in_review', 'validated']))).toContain('batch_transition_forbidden');
    expect(await err(rpc(moderator, 'admin_batch_set_status', [ai, 'draft', 'in_review']))).toContain('forbidden');
    expect(await rpc(admin, 'admin_batch_set_status', [ai, 'draft', 'in_review'])).toEqual({ changed: 2, failed: [] });
    // Migration 0032 : une question IA suit le circuit normal ; sans avis obligatoires, refusée.
    const aiQ = (await priv(`select id, version from public.questions where content_key = 'cp-region-centre'`))[0]!;
    expect(await err(rpc(admin, 'admin_set_question_status', [aiQ.id, 'validated', aiQ.version]))).toContain('question_factual_review_missing');
    // Lot humain : soumis, validé question par question, puis publié en groupe.
    await rpc(admin, 'admin_batch_set_status', [hu, 'draft', 'in_review']);
    const huQ = (await priv(`select id, version from public.questions where content_key = 'cp-humain'`))[0]!;
    // Migration 0031 : deux avis favorables (modérateur), puis validation par l'importateur, qui n'est pas l'auteur.
    for (const kind of ['factual', 'bilingual']) await rpc(moderator, 'admin_add_editorial_review', [huQ.id, huQ.version, kind, 'approved', null]);
    await rpc(admin, 'admin_set_question_status', [huQ.id, 'validated', huQ.version]);
    expect(await rpc(admin, 'admin_batch_set_status', [hu, 'validated', 'published'])).toEqual({ changed: 1, failed: [] });
    expect((await priv(`select status from public.questions where id = $1`, [huQ.id]))[0]!.status).toBe('published');
    // L'origine reste celle du lot.
    expect(await err(priv(`update public.questions set origin = 'human' where content_key = 'cp-region-centre'`))).toContain('question_origin_immutable');
  });
});

describe('qualité et suivi', () => {
  it('rapport de qualité : origine IA, nombres, doublons et questions proches existantes', async () => {
    const r = await rpc(moderator, 'admin_content_quality', [null, 300]);
    expect(r.checked).toBeGreaterThanOrEqual(3);
    expect(r.counts.ai_origin).toBe(2);
    const kinds = (r.issues as Json[]).filter((i) => i.key === 'cp-region-centre').map((i) => i.kind);
    expect(kinds).toContain('ai_origin');
    expect(await err(rpc(player, 'admin_content_quality', [null, 10]))).toContain('forbidden');
    // Un doublon saisi hors import est détecté.
    await priv(`update public.questions set prompt_fr = 'QUEL fleuve traverse la ville d''Edea' where content_key = 'cp-vrai-faux'`);
    const d = await rpc(moderator, 'admin_content_quality', [null, 300]);
    expect((d.issues as Json[]).find((i) => i.key === 'cp-vrai-faux' && i.kind === 'duplicate_exact')?.detail).toBe('cp-humain');
  });

  it('tableau de suivi : objectifs, statuts, bilingues, catégories, régions, lots, démonstration exclue', async () => {
    // Contenu de démonstration (autorisé seulement dans le backend local : schéma devlocal simulé ici).
    await priv('create schema if not exists devlocal');
    await priv(`insert into public.questions (format, difficulty, category_key, prompt_fr, prompt_en) values ('mcq', 'easy', 'culture', '[DÉMO] Démo', '[DEMO] Demo')`);
    await priv('drop schema devlocal');
    const d = await rpc(moderator, 'admin_content_dashboard');
    expect(d.targets).toMatchObject({ questions_total: 10000, destinations_total: 170, by_category: {}, by_region: {} });
    expect(d.questions).toMatchObject({ total: 3, bilingual: 3, demo_excluded: 1, by_origin: { ai_generated: 2, human: 1 } });
    expect(d.questions.by_status).toMatchObject({ in_review: 2, published: 1 });
    expect(d.questions.by_category.find((c: Json) => c.key === 'geography')).toMatchObject({ total: 3, published: 1, target: null });
    expect(d.questions.by_region.find((c: Json) => c.code === 'LT')).toMatchObject({ total: 1, published: 1 });
    expect(d.questions.by_region).toHaveLength(10);
    expect(d.batches.map((b: Json) => b.key).sort()).toEqual(['lot-centre-1', 'lot-humain-1']);
    expect(d.destinations).toMatchObject({ total: 0, playable: 0 });
    expect(await err(rpc(player, 'admin_content_dashboard'))).toContain('forbidden');
  });

  it('rubriques incomplètes d’une destination ; catalogue rattaché et motif de rejet', async () => {
    await priv(`insert into public.destinations (slug, region_code, categories, name_fr, name_en, overview_fr, overview_en, history_fr)
                values ('test-ville', 'CE', '{city}', 'Ville test', 'Test town', 'Présentation', 'Overview', 'Histoire')`);
    await priv(`insert into public.destination_plan (key, region_code, name_fr, name_en, kind, basis) values
                ('test-ville', 'CE', 'Ville test', 'Test town', 'town', 'Test'), ('test-site', 'CE', 'Site test', 'Test site', 'natural_site', 'Test')`);
    const d = await rpc(moderator, 'admin_content_dashboard');
    const inc = (d.destinations.incomplete as Json[]).find((x) => x.slug === 'test-ville')!;
    expect(inc.missing).toHaveLength(11);
    expect(inc.missing[0]).toBe('history');
    expect(d.destinations).toMatchObject({ total: 1, documented: 0, ready_for_validation: 0 });
    expect(await err(rpc(moderator, 'admin_plan_update', ['test-ville', 'test-ville', 'candidate', null]))).toContain('forbidden');
    expect(await err(rpc(admin, 'admin_plan_update', ['test-site', null, 'rejected', '']))).toContain('plan_reason_required');
    expect(await err(rpc(admin, 'admin_plan_update', ['test-site', 'inconnue', 'candidate', null]))).toContain('unknown_destination');
    const linked = await rpc(admin, 'admin_plan_update', ['test-ville', 'test-ville', 'candidate', null]);
    expect(linked.destination).toMatchObject({ slug: 'test-ville', status: 'draft', playable: false, questions: 0 });
    await rpc(admin, 'admin_plan_update', ['test-site', null, 'rejected', 'Doublon de test']);
    const p = await rpc(moderator, 'admin_content_dashboard');
    expect(p.plan).toMatchObject({ total: 1, rejected: 1, linked: 1 });
    expect(p.plan.by_region.find((r: Json) => r.code === 'CE')).toMatchObject({ planned: 1, linked: 1, playable: 0 });
    // Jamais lisible par un joueur.
    expect(await priv(`select 1`)).toHaveLength(1);
    expect((await t.as(player, () => t.db.query('select * from public.destination_plan'))).rows).toHaveLength(0);
  });
});
