import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { emptyQuestionForm, formToPayload, questionBankErrorCode } from '@jcc/shared';
import { SupabaseQuestionBank } from '../../apps/admin/src/questions/supabaseBank';
import { LOCAL_PUBLISHABLE_KEY, startLocalBackend, type LocalBackend } from '../../scripts/local-backend/server.mjs';

/**
 * Catégories et circuit de validation par l'adaptateur RÉEL du back-office, sur le backend local
 * (vraies migrations, RLS, journal). Données de test, base en mémoire.
 */
let b: LocalBackend;
const { accounts } = JSON.parse(readFileSync(join(process.cwd(), 'scripts/local-backend/dev-accounts.json'), 'utf8')) as {
  accounts: { email: string; password: string }[];
};
async function bankAs(email: string) {
  const c = createClient(b.url, LOCAL_PUBLISHABLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error } = await c.auth.signInWithPassword({ email, password: accounts.find((a) => a.email === email)!.password });
  if (error) throw error;
  return new SupabaseQuestionBank(c);
}
const code = async (p: Promise<unknown>) => p.then(() => 'ok', (e) => questionBankErrorCode(e));

beforeAll(async () => {
  b = await startLocalBackend({ port: 0, log: () => {} });
});
afterAll(() => b?.close());

describe('catégories (back-office réel)', () => {
  it('administrateur : création d’une sous-catégorie, renommage, journal ; doublon et 3e niveau refusés', async () => {
    const admin = await bankAs('admin@local.test');
    const sub = { key: 'history_test_sub', parentKey: 'history', nameFr: 'Sous-catégorie de test', nameEn: 'Test subcategory', sortOrder: 5, isActive: true };
    await admin.saveCategory(sub, true);
    expect((await admin.categories()).find((c) => c.key === sub.key)).toMatchObject({ parentKey: 'history', sortOrder: 5 });
    await admin.saveCategory({ ...sub, nameFr: 'Renommée' }, false);
    expect((await admin.categories()).find((c) => c.key === sub.key)!.nameFr).toBe('Renommée');
    expect(await code(admin.saveCategory(sub, true))).toBe('category_exists');
    expect(await code(admin.saveCategory({ ...sub, key: 'trop_profond', parentKey: sub.key }, true))).toBe('category_too_deep');
    const logs = await b.db.query<{ n: number }>(`select count(*)::int as n from public.audit_logs where target_type = 'quiz_categories' and target_id = $1`, [sub.key]);
    expect(logs.rows[0]!.n).toBeGreaterThanOrEqual(2);
  });

  it('modérateur : lecture seule (création et modification refusées)', async () => {
    const mod = await bankAs('moderateur@local.test');
    expect((await mod.categories()).length).toBeGreaterThan(10);
    expect(await code(mod.saveCategory({ key: 'mod_try', parentKey: null, nameFr: 'X', nameEn: 'X', sortOrder: 0, isActive: true }, true))).toBe('forbidden');
    expect(await code(mod.saveCategory({ key: 'geography', parentKey: null, nameFr: 'Piratée', nameEn: 'X', sortOrder: 0, isActive: true }, false))).toBe('forbidden');
  });

  it('circuit complet : brouillon → vérification → validée → publiée ; sous-catégorie désactivée = validation refusée', async () => {
    const admin = await bankAs('admin@local.test');
    const sub = { key: 'geo_test_sub', parentKey: 'geography', nameFr: 'Relief (test)', nameEn: 'Relief (test)', sortOrder: 1, isActive: true };
    await admin.saveCategory(sub, true);
    const [source] = await admin.sources();
    const payload = formToPayload({
      ...emptyQuestionForm(),
      category_key: 'geography',
      subcategory_key: sub.key,
      prompt_fr: '[DÉMO] Question de test ?',
      prompt_en: '[DEMO] Test question?',
      explanation_fr: 'Explication de test.',
      explanation_en: 'Test explanation.',
      fact_fr: 'Fait de test.',
      fact_en: 'Test fact.',
      options: [1, 2, 3, 4].map((p) => ({ position: p, label_fr: `P${p}`, label_en: `O${p}`, is_correct: p === 1 })),
      sources: [{ source_id: source!.id, locator: 'p. 1' }],
    });
    let d = await admin.save(payload, null);
    d = await admin.setStatus(d.question.id, 'in_review', d.question.version);
    await admin.saveCategory({ ...sub, isActive: false }, false);
    expect(await code(admin.setStatus(d.question.id, 'validated', d.question.version))).toBe('question_invalid_category');
    await admin.saveCategory(sub, false);
    // Migration 0031 : l'auteur (admin) ne valide pas lui-même. Avis obligatoires du modérateur,
    // puis validation et publication par le super administrateur local.
    expect(await code(admin.setStatus(d.question.id, 'validated', d.question.version))).toBe('question_self_validation_forbidden');
    const mod = await bankAs('moderateur@local.test');
    await mod.addEditorialReview(d.question.id, d.question.version, 'factual', 'approved', '');
    d = await mod.addEditorialReview(d.question.id, d.question.version, 'bilingual', 'approved', '');
    expect(d.editorial).toMatchObject({ factual: 'approved', bilingual: 'approved' });
    const sup = await bankAs('superadmin@local.test');
    d = await sup.setStatus(d.question.id, 'validated', d.question.version);
    expect(d.question).toMatchObject({ reviewed_by_email: 'superadmin@local.test', author_email: 'admin@local.test' });
    d = await admin.setStatus(d.question.id, 'published', d.question.version);
    expect(d.question.status).toBe('published');
    const page = await admin.search({ category: sub.key, limit: 25, offset: 0 });
    expect(page.total).toBe(1);
    expect((await admin.history(d.question.id)).map((r) => r.status)).toEqual(expect.arrayContaining(['draft', 'in_review', 'validated', 'published']));
  });
});
