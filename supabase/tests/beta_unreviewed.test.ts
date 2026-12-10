import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from './support/db';

/**
 * Migration 0033 : questions IA « jouables en bêta, non relues » (décision du 10/12/2026,
 * docs/decisions/2026-12-10-proposition-ia-non-relue.md).
 * Toutes les questions et tous les comptes sont des données de TEST.
 */
let t: TestDb;
let owner: string; // super-administrateur (porteur du projet)
let admin2: string;
let moderator: string;
let sourceId: string;
let seq = 0;

type Json = Record<string, any>;
const rpc = async (uid: string | null, fn: string, args: unknown[] = []) => {
  const ph = args.map((_, i) => `$${i + 1}`).join(', ');
  return (await t.as(uid, () => t.db.query<{ r: Json }>(`select public.${fn}(${ph}) as r`, args))).rows[0]!.r;
};
const priv = <T = Json>(sql: string, params: unknown[] = []) => t.db.query<T>(sql, params).then((r) => r.rows);
const err = (p: Promise<unknown>) => p.then(() => 'ok', (e: Error) => e.message);
const setMode = (enabled: boolean) =>
  priv(`update public.app_settings set value = jsonb_set(value, '{beta_unreviewed_mode}', to_jsonb($1::boolean)) where key = 'editorial_rules'`, [enabled]);

async function member(email: string, role: string) {
  const id = await t.createUser(email);
  await t.db.query(`insert into public.admin_members (user_id, role, status) values ($1, $2::public.admin_role, 'active')`, [id, role]);
  return id;
}

const complete = (o: Json = {}): Json => ({
  format: 'mcq',
  difficulty: 'easy',
  category_key: 'geography',
  origin: 'ai_generated',
  prompt_fr: `Question bêta de test ${++seq} ?`,
  prompt_en: `Beta test question ${seq}?`,
  explanation_fr: 'Explication de test.',
  explanation_en: 'Test explanation.',
  fact_fr: 'Fait de test.',
  fact_en: 'Test fact.',
  options: [1, 2, 3, 4].map((p) => ({ position: p, label_fr: `Proposition ${p}`, label_en: `Option ${p}`, is_correct: p === 1 })),
  sources: [{ source_id: sourceId, locator: 'p. 1' }],
  ...o,
});

/** Question enregistrée avec une clé de contenu (comme après un import). */
async function draft(o: Json = {}) {
  const d = await rpc(owner, 'admin_save_question', [JSON.stringify(complete(o)), null]);
  const key = `test-beta-${seq}`;
  await priv('update public.questions set content_key = $2 where id = $1', [d.question.id, key]);
  return { id: d.question.id as string, key, prompt: d.question.prompt_fr as string, version: d.question.version as number };
}
const report = (items: Json[], o: Json = {}) =>
  JSON.stringify({ tool: 'auto-check test', generated_at: '2026-12-10T12:00:00Z', items, ...o });
const okItem = (q: { key: string; prompt: string }) => ({ key: q.key, prompt_fr: q.prompt, ok: true, checks: [{ url: 'https://example.test', status: 200, evidence_found: true }] });
const publish = (uid: string, items: Json[], dryRun = false) => rpc(uid, 'admin_beta_unreviewed_publish', [report(items), dryRun]);
const cur = async (id: string) =>
  (await priv<{ status: string; version: number; beta_unreviewed_at: string | null; beta_unreviewed_by: string | null }>(
    'select status, version, beta_unreviewed_at, beta_unreviewed_by from public.questions where id = $1',
    [id],
  ))[0]!;

beforeAll(async () => {
  t = await createTestDb();
  owner = await member('porteur.beta@example.test', 'super_admin');
  admin2 = await member('admin2.beta@example.test', 'admin');
  moderator = await member('modo.beta@example.test', 'moderator');
  sourceId = (await t.as(owner, () => t.db.query<Json>(`insert into public.content_sources (kind, title) values ('book', 'Source de test') returning id`))).rows[0]!.id;
}, 60_000);
beforeEach(() => setMode(true));

// =========================================================================================
describe('mode « bêta non relue »', () => {
  it('désactivé par défaut après la migration', async () => {
    await priv(`update public.app_settings set value = value - 'beta_unreviewed_mode' || '{"beta_unreviewed_mode": false}' where key = 'editorial_rules'`);
    expect(await rpc(moderator, 'admin_beta_unreviewed_status')).toEqual({ enabled: false, published: 0 });
    const [{ v }] = await priv<{ v: Json }>(`select value as v from public.app_settings where key = 'editorial_rules'`);
    expect(v).toMatchObject({ ai_solo_mode: true, beta_unreviewed_mode: false });
  });

  it('mode désactivé → REFUS de mise en bêta', async () => {
    await setMode(false);
    const q = await draft();
    expect(await err(publish(owner, [okItem(q)]))).toContain('beta_unreviewed_mode_off');
    expect((await cur(q.id)).status).toBe('draft');
  });

  it('réservé au super-administrateur', async () => {
    const q = await draft();
    expect(await err(publish(admin2, [okItem(q)]))).toContain('forbidden');
    expect(await err(publish(moderator, [okItem(q)]))).toContain('forbidden');
    expect(await err(rpc(admin2, 'admin_set_beta_unreviewed_mode', [true]))).toContain('forbidden');
  });

  it('rapport invalide → REFUS', async () => {
    expect(await err(rpc(owner, 'admin_beta_unreviewed_publish', [report([], {}), false]))).toContain('auto_check_report_invalid');
    expect(await err(rpc(owner, 'admin_beta_unreviewed_publish', [report([{ key: 'x' }], { tool: '' }), false]))).toContain('auto_check_report_invalid');
  });
});

// =========================================================================================
describe('mise en bêta à partir du contrôle automatique', () => {
  it('aperçu : rien n’est écrit', async () => {
    const q = await draft();
    const r = await publish(owner, [okItem(q)], true);
    expect(r).toMatchObject({ dry_run: true, published: 0, eligible: 1 });
    expect((await cur(q.id)).status).toBe('draft');
  });

  it('brouillon et « en vérification » : publiés, marqués, contrôle enregistré, AUCUN avis créé', async () => {
    const a = await draft();
    const b = await draft();
    const s = await rpc(owner, 'admin_set_question_status', [b.id, 'in_review', b.version]);
    expect(s.question.status).toBe('in_review');
    const r = await publish(owner, [okItem(a), okItem(b)]);
    expect(r).toMatchObject({ dry_run: false, published: 2 });
    for (const q of [a, b]) {
      const c = await cur(q.id);
      expect(c).toMatchObject({ status: 'published', beta_unreviewed_by: owner });
      expect(c.beta_unreviewed_at).not.toBeNull();
    }
    expect(await priv('select * from public.question_reviews where question_id in ($1, $2)', [a.id, b.id])).toHaveLength(0);
    expect(await priv('select ok, tool from public.question_auto_checks where question_id = $1', [a.id])).toEqual([{ ok: true, tool: 'auto-check test' }]);
    const g = await rpc(moderator, 'admin_get_question', [a.id]);
    expect(g.question.status).toBe('published');
    expect(g.question).not.toHaveProperty('beta_unreviewed_by');
    expect(g.editorial.beta_unreviewed).toMatchObject({ mode: true, by_email: 'porteur.beta@example.test', auto_check: { ok: true } });
    expect(g.editorial).toMatchObject({ factual: 'missing', bilingual: 'missing' });
    expect(await rpc(moderator, 'admin_beta_unreviewed_status')).toMatchObject({ enabled: true });
  });

  it('contrôle échoué, énoncé modifié, question humaine, statut non admis, clé inconnue → refusés un par un', async () => {
    const failed = await draft();
    const edited = await draft();
    const human = await draft({ origin: 'human' });
    const archived = await draft();
    await rpc(owner, 'admin_set_question_status', [archived.id, 'archived', archived.version]);
    const good = await draft();
    const r = await publish(owner, [
      { ...okItem(failed), ok: false },
      { ...okItem(edited), prompt_fr: 'Autre énoncé contrôlé ?' },
      okItem(human),
      okItem(archived),
      { key: 'cle-inconnue', prompt_fr: 'x', ok: true },
      okItem(good),
    ]);
    expect(r.published).toBe(1);
    expect(r.items.map((i: Json) => i.reason)).toEqual([
      'auto_check_failed', 'auto_check_outdated', 'beta_unreviewed_human_question', 'beta_unreviewed_invalid_status', 'question_not_found', null,
    ]);
    for (const q of [failed, edited, human]) expect((await cur(q.id)).status).toBe('draft');
    expect(await priv('select * from public.question_auto_checks where question_id = $1', [failed.id])).toHaveLength(0);
  });

  it('déjà en bêta → ignorée', async () => {
    const q = await draft();
    await publish(owner, [okItem(q)]);
    const r = await publish(owner, [okItem(q)]);
    expect(r.items[0]).toMatchObject({ ok: false, reason: 'beta_unreviewed_already' });
  });

  it('question incomplète : refusée par les règles de publication, aucun contrôle enregistré', async () => {
    const q = await draft({ fact_en: '' });
    const r = await publish(owner, [okItem(q)]);
    expect(r.published).toBe(0);
    expect(r.items[0].reason).toContain('question_incomplete');
    expect((await cur(q.id)).status).toBe('draft');
    expect(await priv('select * from public.question_auto_checks where question_id = $1', [q.id])).toHaveLength(0);
  });
});

// =========================================================================================
describe('aucun contournement', () => {
  it('brouillon → publiée sans la mise en bêta : REFUS', async () => {
    const q = await draft();
    expect(await err(rpc(owner, 'admin_set_question_status', [q.id, 'published', q.version]))).toContain('question_invalid_status');
    expect(await err(priv(`update public.questions set status = 'published' where id = $1`, [q.id]))).toContain('question_invalid_status');
  });

  it('le marquage ne s’écrit pas directement', async () => {
    const q = await draft();
    await priv('update public.questions set beta_unreviewed_at = now() where id = $1', [q.id]);
    expect((await cur(q.id)).beta_unreviewed_at).toBeNull();
  });

  it('une modification du contenu efface l’état « non relue » et renvoie en vérification', async () => {
    const q = await draft();
    await publish(owner, [okItem(q)]);
    const g = await rpc(owner, 'admin_get_question', [q.id]);
    await rpc(owner, 'admin_save_question', [JSON.stringify({ ...complete(), id: q.id, prompt_fr: 'Énoncé corrigé ?' }), g.question.version]);
    expect(await cur(q.id)).toMatchObject({ status: 'in_review', beta_unreviewed_at: null });
  });

  it('une question non relue ne passe pas pour validée : sa validation exige toujours les avis humains', async () => {
    const q = await draft();
    await publish(owner, [okItem(q)]);
    const v = (await cur(q.id)).version;
    await rpc(owner, 'admin_set_question_status', [q.id, 'in_review', v]);
    expect(await err(rpc(admin2, 'admin_set_question_status', [q.id, 'validated', v]))).toContain('question_factual_review_missing');
  });
});

// =========================================================================================
describe('jeu et signalements', () => {
  it('le jeu reçoit « unreviewed » avec chaque question servie', async () => {
    const [{ d }] = await priv<{ d: string }>(`select pg_get_functiondef('public._quiz_question_json(uuid, integer)'::regprocedure) as d`);
    expect(d).toContain("'unreviewed'");
    expect(d).toContain('beta_unreviewed_at is not null');
  });

  it('signalement d’erreur : question non relue retirée du jeu', async () => {
    const player = await t.createUser('joueur.beta@example.test');
    await t.as(player, () => t.db.query(`select public.create_my_profile('Joueur_Beta', 'CE', 'fr')`));
    await priv(`create or replace function public._has_answered(p_player uuid, p_question uuid) returns boolean
                language sql stable as $$ select true $$`);
    const q = await draft();
    await publish(owner, [okItem(q)]);
    const s = await rpc(player, 'suggestion_create', ['correction', q.id, null, 'La réponse indiquée me semble fausse.']);
    expect(s).toMatchObject({ status: 'open', question_withdrawn: true });
    expect(await cur(q.id)).toMatchObject({ status: 'in_review', beta_unreviewed_at: null });
  });
});

// =========================================================================================
describe('fin du mode (ouverture publique)', () => {
  it('toutes les questions non relues quittent le jeu ; les questions relues restent', async () => {
    const a = await draft();
    const b = await draft();
    await publish(owner, [okItem(a), okItem(b)]);
    const before = (await rpc(moderator, 'admin_beta_unreviewed_status')).published as number;
    expect(before).toBeGreaterThanOrEqual(2);
    const r = await rpc(owner, 'admin_set_beta_unreviewed_mode', [false]);
    expect(r).toEqual({ enabled: false, withdrawn: before });
    for (const q of [a, b]) expect(await cur(q.id)).toMatchObject({ status: 'in_review', beta_unreviewed_at: null });
    expect(await rpc(moderator, 'admin_beta_unreviewed_status')).toEqual({ enabled: false, published: 0 });
    const [{ n }] = await priv<{ n: number }>(`select count(*)::int as n from public.audit_logs where action = 'editorial.beta_unreviewed_mode'`);
    expect(n).toBe(1);
  });
});
