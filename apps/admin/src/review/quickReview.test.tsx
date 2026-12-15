// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { emptyQuestionForm, formToPayload, type QuestionForm } from '@jcc/shared';
import { MockQuestionBank } from '../questions/mockBank';
import { AuthProvider } from '../auth/AuthContext';
import { MockAuthAdapter } from '../auth/mockAdapter';
import { LocaleContext } from '../i18n';
import { QuickReviewPage } from './QuickReviewPage';
import { ListTab } from './ListTab';
import { ReviewQueue, approve, loadBatch, needsReview, publish, readyToPublish, reject, scanPublishable, splitNotes, waitingDelay } from './quickReview';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const flush = () => act(() => new Promise((r) => setTimeout(r, 0)));

const ai = (n: number, o: Partial<QuestionForm> = {}): Record<string, unknown> =>
  formToPayload({
    ...emptyQuestionForm(),
    origin: 'ai_generated',
    category_key: 'geography',
    prompt_fr: `Question ${n} ?`,
    prompt_en: `Question ${n}?`,
    explanation_fr: 'Explication.',
    explanation_en: 'Explanation.',
    fact_fr: 'Fait.',
    fact_en: 'Fact.',
    options: [1, 2, 3, 4].map((p) => ({ position: p, label_fr: `P${p}`, label_en: `O${p}`, is_correct: p === 1 })),
    sources: [{ source_id: 'mock-source-1', locator: 'p. 1' }],
    editor_notes: `[q${n}] Preuve : texte de la source — À vérifier : une date`,
    ...o,
  });

describe('relecture rapide : enchaînement des appels existants', () => {
  let now = Date.now();
  beforeEach(() => {
    now = Date.now();
    vi.spyOn(Date, 'now').mockImplementation(() => now);
  });
  afterEach(() => vi.restoreAllMocks());
  const bank = () => new MockQuestionBank(() => 'super_admin', () => 'porteur@example.invalid', false);

  it('« c’est juste » : brouillon → en vérification, avis factuel ET bilingue favorables', async () => {
    const b = bank();
    const d = await b.save(ai(1), null);
    expect(needsReview(d)).toBe(true);
    const r = await approve(b, d);
    expect(r.question.status).toBe('in_review');
    expect(r.editorial).toMatchObject({ factual: 'approved', bilingual: 'approved' });
    expect(needsReview(r)).toBe(false);
    // Mode solo : relecture à froid de 24 h avant la mise en ligne.
    expect(readyToPublish(r)).toBe(false);
    expect(waitingDelay(r)).toBe(true);
  });

  it('« il y a une erreur » : demande de correction avec le motif ; l’anglais vise la relecture bilingue', async () => {
    const b = bank();
    const r1 = await reject(b, await b.save(ai(1), null), 'wrong_answer', 'La bonne réponse est fausse', 'c’est P2');
    expect(r1.editorial.factual).toBe('changes_requested');
    expect(r1.reviews[0]!.comment).toBe('La bonne réponse est fausse — c’est P2');
    const r2 = await reject(b, await b.save(ai(2), null), 'english', 'L’anglais est faux', '');
    expect(r2.editorial).toMatchObject({ bilingual: 'changes_requested', factual: 'missing' });
    expect(readyToPublish(r1) || readyToPublish(r2)).toBe(false);
  });

  it('mise en ligne après 24 h : validée puis publiée ; rien avant le délai', async () => {
    const b = bank();
    const ok = await approve(b, await b.save(ai(1), null));
    await reject(b, await b.save(ai(2), null), 'unclear', 'Pas clair', '');
    let scan = await scanPublishable(b, () => {});
    expect(scan).toMatchObject({ ready: [], waiting: 1 });
    now += 25 * 3600 * 1000;
    scan = await scanPublishable(b, () => {});
    expect(scan.ready.map((d) => d.question.id)).toEqual([ok.question.id]);
    const p = await publish(b, scan.ready[0]!);
    expect(p.question.status).toBe('published');
  });

  it('file : brouillons puis questions sans avis ; une question passée ne revient pas', async () => {
    const b = bank();
    const ids = [];
    for (let n = 1; n <= 4; n++) ids.push((await b.save(ai(n), null)).question.id);
    await approve(b, await b.get(ids[0]!));
    const q = new ReviewQueue(b, 2);
    const seen: string[] = [];
    for (let d = await q.next(); d; d = await q.next()) {
      seen.push(d.question.id);
      if (d.question.id === ids[1]) await approve(b, d);
      else q.skip(d.question.id);
    }
    expect(seen.sort()).toEqual(ids.slice(1).sort());
  });

  it('notes d’import découpées : preuve et point à vérifier', () => {
    expect(splitNotes('[k] Preuve : la phrase — À vérifier : une date')).toEqual({ evidence: 'la phrase', check: 'une date' });
    expect(splitNotes('[k] Preuve : seule')).toEqual({ evidence: 'seule', check: null });
    expect(splitNotes(null)).toEqual({ evidence: null, check: null });
  });
});

describe('écran de relecture rapide', () => {
  let root: Root;
  let el: HTMLDivElement;
  beforeEach(() => {
    el = document.createElement('div');
    document.body.appendChild(el);
    root = createRoot(el);
  });
  afterEach(() => {
    act(() => root.unmount());
    el.remove();
  });

  it('affiche la question, la bonne réponse, la preuve, et passe à la suivante après « C’est juste »', async () => {
    const adapter = new MockAuthAdapter();
    await adapter.signIn('porteur@example.invalid');
    adapter.setRole?.('super_admin');
    // Banque sans questions de démonstration, avec deux questions IA.
    const b = new MockQuestionBank(() => 'super_admin', () => 'porteur@example.invalid', false);
    Object.defineProperty(adapter, 'questions', { value: b });
    await b.save(ai(1), null);
    await b.save(ai(2), null);
    await act(async () => {
      root.render(
        <LocaleContext.Provider value={{ locale: 'fr', setLocale: () => {} }}>
          <AuthProvider adapter={adapter}><QuickReviewPage /></AuthProvider>
        </LocaleContext.Provider>,
      );
    });
    for (let i = 0; i < 5; i++) await flush();
    const oneByOne = [...el.querySelectorAll('[role=tab]')].find((x) => x.textContent?.includes('Une par une'))!;
    await act(async () => (oneByOne as HTMLButtonElement).click());
    for (let i = 0; i < 5; i++) await flush();
    const text = () => el.textContent ?? '';
    const first = el.querySelector('.quick-prompt')!.textContent;
    expect(first).toMatch(/Question [12] \?/);
    expect(el.querySelector('.quick-options li.right')!.textContent).toContain('P1');
    expect(text()).toContain('texte de la source');
    expect(text()).toContain('une date');
    const ok = [...el.querySelectorAll('button')].find((x) => x.textContent?.includes('C’est juste'))!;
    await act(async () => ok.click());
    for (let i = 0; i < 5; i++) await flush();
    expect(el.querySelector('.quick-prompt')!.textContent).not.toBe(first);
    expect(text()).toContain('✅ 1');
  });

  it('à l’ouverture : publie toute seule une question relue dont le délai est passé', async () => {
    let now = Date.now();
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    localStorage.removeItem('quick.autoPublish');
    const adapter = new MockAuthAdapter();
    await adapter.signIn('porteur@example.invalid');
    adapter.setRole?.('super_admin');
    const b = new MockQuestionBank(() => 'super_admin', () => 'porteur@example.invalid', false);
    Object.defineProperty(adapter, 'questions', { value: b });
    const reviewed = await approve(b, await b.save(ai(1), null));
    now += 25 * 3600 * 1000;
    await act(async () => {
      root.render(
        <LocaleContext.Provider value={{ locale: 'fr', setLocale: () => {} }}>
          <AuthProvider adapter={adapter}><QuickReviewPage /></AuthProvider>
        </LocaleContext.Provider>,
      );
    });
    for (let i = 0; i < 10; i++) await flush();
    expect((await b.get(reviewed.question.id)).question.status).toBe('published');
    expect(el.querySelector('.quick-banner')!.textContent).toContain('1 question(s) relue(s) mises en ligne');
    vi.restoreAllMocks();
  });

  it('liste : tout est juste par défaut, une erreur marquée, un seul bouton valide et publie le reste', async () => {
    const b = new MockQuestionBank(() => 'super_admin', () => 'porteur@example.invalid', false);
    for (let n = 1; n <= 3; n++) await b.save(ai(n), null);
    const batch = await loadBatch(b, 20, new Set());
    expect(batch.items).toHaveLength(3);
    await act(async () => {
      root.render(
        <LocaleContext.Provider value={{ locale: 'fr', setLocale: () => {} }}>
          <ListTab bank={b} disabled={false} auto />
        </LocaleContext.Provider>,
      );
    });
    for (let i = 0; i < 10; i++) await flush();
    const rows = [...el.querySelectorAll('.quick-row')];
    expect(rows).toHaveLength(3);
    const ko = [...rows[1]!.querySelectorAll('button')].find((x) => x.textContent?.includes('Il y a une erreur'))!;
    await act(async () => ko.click());
    const submit = () => el.querySelector<HTMLButtonElement>('.quick-submit .quick-ok')!;
    expect(submit().disabled).toBe(true);
    const chip = [...el.querySelectorAll('.quick-chips button')].find((x) => x.textContent?.includes('La bonne réponse est fausse'))!;
    await act(async () => (chip as HTMLButtonElement).click());
    expect(submit().disabled).toBe(false);
    expect(submit().textContent).toContain('Valider et publier les 2 questions justes');
    await act(async () => submit().click());
    for (let i = 0; i < 15; i++) await flush();
    const all = await Promise.all(batch.items.map((d) => b.get(d.question.id)));
    // Banque simulée : délai fixe de 24 h, donc relues mais pas encore publiées (préproduction : délai 0).
    expect(all.map((d) => d.editorial.factual).sort()).toEqual(['approved', 'approved', 'changes_requested']);
    expect(all.every((d) => d.question.status === 'in_review')).toBe(true);
    expect(el.textContent).toContain('✅ 2 · ✏️ 1');
  });
});
