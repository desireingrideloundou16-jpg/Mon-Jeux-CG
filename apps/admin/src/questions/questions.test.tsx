// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { emptyQuestionForm, formToPayload, type AdminRole, type QuestionForm } from '@jcc/shared';
import { AuthProvider } from '../auth/AuthContext';
import { MockAuthAdapter } from '../auth/mockAdapter';
import { LocaleContext } from '../i18n';
import { MockQuestionBank } from './mockBank';
import { QuestionsPage } from './QuestionsPage';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const flush = () => act(() => new Promise((r) => setTimeout(r, 0)));

const complete = (o: Partial<QuestionForm> = {}): Record<string, unknown> =>
  formToPayload({
    ...emptyQuestionForm(),
    category_key: 'geography',
    prompt_fr: 'Question de test ?',
    prompt_en: 'Test question?',
    explanation_fr: 'Explication.',
    explanation_en: 'Explanation.',
    fact_fr: 'Fait.',
    fact_en: 'Fact.',
    options: [1, 2, 3, 4].map((p) => ({ position: p, label_fr: `P${p}`, label_en: `O${p}`, is_correct: p === 1 })),
    sources: [{ source_id: 'mock-source-1', locator: 'p. 1' }],
    ...o,
  });

// =========================================================================================
describe('banque simulée : mêmes refus que le serveur', () => {
  let role: AdminRole | null = 'admin';
  let email = 'test@example.invalid';
  const bank = () => new MockQuestionBank(() => role, () => email, false);
  beforeEach(() => {
    role = 'admin';
    email = 'test@example.invalid';
  });
  /** Exécute fn sous une autre identité (relecteur, validateur), puis revient à l'auteur. */
  async function asMember<T>(r: AdminRole, e: string, fn: () => Promise<T>) {
    const prev = [role, email] as const;
    [role, email] = [r, e];
    try {
      return await fn();
    } finally {
      [role, email] = prev;
    }
  }

  /** Migration 0031 : avis d'un modérateur, validation et publication par un autre administrateur. */
  async function publish(b: MockQuestionBank, id: string) {
    let d = await b.setStatus(id, 'in_review', (await b.get(id)).question.version);
    for (const kind of ['factual', 'bilingual'] as const) {
      d = await asMember('moderator', 'relecteur@example.invalid', () => b.addEditorialReview(id, d.question.version, kind, 'approved', ''));
    }
    for (const s of ['validated', 'published'] as const) {
      d = await asMember('admin', 'validateur@example.invalid', () => b.setStatus(id, s, d.question.version));
    }
    return d;
  }

  it('création, modification (une version), circuit complet, archivage, historique conservé', async () => {
    const b = bank();
    const d = await b.save(complete(), null);
    expect(d.question).toMatchObject({ status: 'draft', version: 1, created_by_email: 'test@example.invalid' });
    expect(d.question.ref).toMatch(/^Q\d{6}$/);
    const e = await b.save({ ...complete({ prompt_fr: 'Corrigée ?' }), id: d.question.id }, 1);
    expect(e.question.version).toBe(2);
    const p = await publish(b, d.question.id);
    expect(p.question.status).toBe('published');
    const c = await b.save({ ...complete({ explanation_fr: 'Autre.' }), id: d.question.id }, p.question.version);
    expect(c.question.status).toBe('in_review');
    await b.setStatus(d.question.id, 'archived', c.question.version);
    const h = await b.history(d.question.id);
    expect(h.map((r) => r.status)).toEqual(['archived', 'in_review', 'published', 'validated', 'in_review', 'draft', 'draft']);
    expect(h.find((r) => r.status === 'published')!.snapshot.explanation_fr).toBe('Explication.');
  });

  it('contrôles de qualité, question IA sans avis refusée, origine définitive, conflit de version', async () => {
    const b = bank();
    const inc = await b.save(complete({ fact_en: '' }), null);
    await b.setStatus(inc.question.id, 'in_review', 1);
    await expect(b.setStatus(inc.question.id, 'validated', 1)).rejects.toThrow('question_incomplete');
    await expect(b.setStatus(inc.question.id, 'published', 1)).rejects.toThrow('question_invalid_status');
    const ai = await b.save(complete({ origin: 'ai_generated' }), null);
    await b.setStatus(ai.question.id, 'in_review', 1);
    await expect(b.setStatus(ai.question.id, 'validated', 1)).rejects.toThrow('question_factual_review_missing');
    await expect(b.save({ ...complete({ origin: 'human' }), id: ai.question.id }, 1)).rejects.toThrow('question_origin_immutable');
    await expect(b.save({ ...complete(), id: inc.question.id }, 0)).rejects.toThrow('question_version_conflict');
    await expect(b.save(complete({ options: [1, 2, 3, 4].map((p) => ({ position: p, label_fr: 'a', label_en: 'a', is_correct: true })) }), null)).rejects.toThrow(
      'question_invalid_options',
    );
    b.setCategoryActive('geography', false);
    const g = await b.save(complete(), null);
    await b.setStatus(g.question.id, 'in_review', 1);
    await expect(b.setStatus(g.question.id, 'validated', 1)).rejects.toThrow('question_invalid_category');
  });

  it('suppression : brouillon seulement ; avis : commentaire requis sauf « favorable »', async () => {
    const b = bank();
    const d = await b.save(complete(), null);
    const p = await b.save(complete(), null);
    await publish(b, p.question.id);
    await expect(b.deleteDraft(p.question.id)).rejects.toThrow('question_not_deletable');
    await b.deleteDraft(d.question.id);
    await expect(b.get(d.question.id)).rejects.toThrow('question_not_found');
    role = 'moderator';
    await expect(b.addReview(p.question.id, 'request_changes', ' ')).rejects.toThrow('question_reviews_comment_needed');
    // Les deux avis obligatoires de la publication (migration 0031) sont distincts des remarques libres.
    expect((await b.addReview(p.question.id, 'approve', '')).reviews.filter((r) => r.kind === null)).toHaveLength(1);
    expect(b.audit.filter((a) => a.action === 'question.review')).toHaveLength(1);
  });

  it('séparation (0031) : ni l’auteur ni l’auteur d’un avis obligatoire ne valide ; historique explicite', async () => {
    const b = bank();
    const d = await b.save(complete(), null);
    const id = d.question.id;
    let r = await b.setStatus(id, 'in_review', 1);
    await expect(b.addEditorialReview(id, 1, 'factual', 'approved', '')).rejects.toThrow('review_by_author_forbidden');
    r = await asMember('admin', 'validateur@example.invalid', () => b.addEditorialReview(id, 1, 'factual', 'approved', ''));
    r = await asMember('moderator', 'relecteur@example.invalid', () => b.addEditorialReview(id, 1, 'bilingual', 'approved', ''));
    await expect(b.setStatus(id, 'validated', 1)).rejects.toThrow('question_self_validation_forbidden');
    await expect(asMember('admin', 'validateur@example.invalid', () => b.setStatus(id, 'validated', 1))).rejects.toThrow('question_validator_is_reviewer');
    r = await asMember('admin', 'autre@example.invalid', () => b.setStatus(id, 'validated', r.question.version));
    expect(r.question).toMatchObject({ status: 'validated', reviewed_by_email: 'autre@example.invalid', author_email: 'test@example.invalid' });
    const h = await b.history(id);
    expect(h[0]).toMatchObject({ changed_by_email: 'autre@example.invalid', author_email: 'test@example.invalid', created_by_email: 'test@example.invalid' });
  });

  it('question IA (0032) : avis humains, mode solo avec délai, seconde relecture par une autre personne', async () => {
    const b = bank();
    const d = await b.save(complete({ origin: 'ai_generated' }), null);
    const id = d.question.id;
    expect(d.question.author_email).toBeNull();
    await b.setStatus(id, 'in_review', 1);
    await b.addEditorialReview(id, 1, 'factual', 'approved', '');
    const r = await b.addEditorialReview(id, 1, 'bilingual', 'approved', '');
    expect(r.editorial.solo).toMatchObject({ mode: true, pending: false });
    expect(r.editorial.blockers).toEqual(['question_solo_delay_not_elapsed']);
    await expect(b.setStatus(id, 'validated', 1)).rejects.toThrow('question_solo_delay_not_elapsed');
    // Relecture à froid : avis antidatés de 25 heures.
    const later = Date.now() + 25 * 3600 * 1000;
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(later);
    try {
      const v = await b.setStatus(id, 'validated', 1);
      expect(v.editorial.solo).toMatchObject({ pending: true, confirmed_by_email: null });
      await expect(b.confirmSolo(id, 1)).rejects.toThrow('solo_confirm_same_person');
      const c = await asMember('admin', 'second@example.invalid', () => b.confirmSolo(id, 1));
      expect(c.editorial.solo).toMatchObject({ pending: false, confirmed_by_email: 'second@example.invalid' });
    } finally {
      vi.useRealTimers();
    }
  });

  it('permissions : modérateur lit sans écrire ; non-membre : aucun accès', async () => {
    const b = bank();
    const d = await b.save(complete(), null);
    role = 'moderator';
    expect((await b.search({})).total).toBe(1);
    await expect(b.save(complete(), null)).rejects.toThrow('forbidden');
    await expect(b.setStatus(d.question.id, 'in_review', 1)).rejects.toThrow('forbidden');
    await expect(b.deleteDraft(d.question.id)).rejects.toThrow('forbidden');
    role = null;
    await expect(b.search({})).rejects.toThrow('forbidden');
    await expect(b.get(d.question.id)).rejects.toThrow('forbidden');
  });

  it('recherche, filtres et pagination', async () => {
    const b = bank();
    for (let i = 0; i < 30; i++) await b.save(complete({ prompt_fr: `Lot ${i} ?`, difficulty: i % 2 ? 'hard' : 'easy' }), null);
    await b.save(complete({ prompt_en: '', format: 'true_false', options: [] }), null);
    expect((await b.search({ query: 'LOT 1' })).total).toBe(11);
    expect((await b.search({ difficulty: 'hard' })).total).toBe(15);
    expect((await b.search({ language: 'missing_en' })).total).toBe(1);
    expect((await b.search({ format: 'true_false' })).total).toBe(1);
    const p2 = await b.search({ limit: 25, offset: 25 });
    expect(p2).toMatchObject({ total: 31, offset: 25 });
    expect(p2.items).toHaveLength(6);
    await expect(b.search({ language: 'xx' as never })).rejects.toThrow('invalid_filter');
  });

  it('image : format et poids contrôlés ; nom de fichier neutre', async () => {
    const b = bank();
    await expect(b.uploadImage(new File(['x'], 'reponse.svg', { type: 'image/svg+xml' }))).rejects.toThrow('image_type');
    await expect(b.uploadImage(new File([new Uint8Array(512 * 1024 + 1)], 'a.webp', { type: 'image/webp' }))).rejects.toThrow('image_too_large');
    const path = await b.uploadImage(new File(['x'], 'la-bonne-reponse.webp', { type: 'image/webp' }));
    expect(path).toMatch(/^questions\/q-[a-z0-9]+\/img-[a-z0-9]+\.webp$/);
    expect(path).not.toContain('reponse');
  });
});

// =========================================================================================
describe('page « Banque de questions »', () => {
  let container: HTMLElement;
  let root: Root;
  beforeEach(() => {
    document.body.innerHTML = '<div id="root"></div>';
    container = document.getElementById('root')!;
    root = createRoot(container);
  });
  afterEach(() => act(() => root.unmount()));

  async function mount(role: AdminRole | null, adapter = new MockAuthAdapter(), email = 'admin@example.invalid') {
    await adapter.signIn(email);
    adapter.setRole(role);
    await act(async () =>
      root.render(
        <LocaleContext.Provider value={{ locale: 'fr', setLocale: () => {} }}>
          <AuthProvider adapter={adapter}>
            <QuestionsPage />
          </AuthProvider>
        </LocaleContext.Provider>,
      ),
    );
    await flush();
    return adapter;
  }
  const buttons = (label: string) => [...container.querySelectorAll('button')].filter((b) => b.textContent === label);
  const button = (label: string) => buttons(label)[0]!;
  const click = async (el: HTMLElement) => {
    await act(async () => el.click());
    await flush();
  };
  const field = (label: string, scope: ParentNode = container) =>
    [...scope.querySelectorAll('label')].find((l) => l.textContent?.startsWith(label))!.querySelector('input, textarea, select') as HTMLInputElement;
  const set = async (el: HTMLInputElement | HTMLSelectElement, value: string) => {
    const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')!.set!;
    await act(async () => {
      setter.call(el, value);
      el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
    });
    await flush();
  };
  const group = (label: string) => container.querySelector(`[role="group"][aria-label="${label}"]`)!;

  async function fillComplete() {
    await set(field('Catégorie', container.querySelector('section.editor')!), 'geography');
    await set(field('Question (français)'), 'Question de test ?');
    await set(field('Question (anglais)'), 'Test question?');
    for (const n of [1, 2, 3, 4]) {
      await set(field('Libellé (français)', group(`Proposition ${n}`)), `P${n}`);
      await set(field('Libellé (anglais)', group(`Proposition ${n}`)), `O${n}`);
    }
    await click(group('Proposition 2').querySelector('input[type="radio"]') as HTMLElement);
    await set(field('Explication (français)'), 'Explication.');
    await set(field('Explication (anglais)'), 'Explanation.');
    await set(field('Fait complémentaire (français)'), 'Fait.');
    await set(field('Fait complémentaire (anglais)'), 'Fact.');
    await click(button('Ajouter une source'));
    await set(field('Source', group('Source 1')), 'mock-source-1');
    await set(field('Référence précise', group('Source 1')), 'p. 4');
  }

  it('liste : références, statuts, dates, total ; ajout proposé à l’administrateur', async () => {
    await mount('admin');
    expect(container.querySelectorAll('tbody tr')).toHaveLength(2);
    expect(container.textContent).toContain('Q000001');
    expect(container.textContent).toContain('Brouillon');
    expect(container.textContent).toContain('Questions trouvées : 2');
    expect(button('Nouvelle question')).toBeDefined();
  });

  it('catégories : sous-catégorie créée par l’administrateur, puis proposée dans les filtres ; doublon refusé', async () => {
    await mount('admin');
    await click(button('Catégories'));
    expect(container.textContent).toContain('Catégories et sous-catégories');
    await click(container.querySelector('button[aria-label="Ajouter une sous-catégorie history"]') as HTMLElement);
    const form = container.querySelector('form[aria-label="Nouvelle catégorie"]')!;
    expect(form.textContent).toContain('sous-catégorie de : history');
    expect((buttons('Enregistrer')[0] as HTMLButtonElement).disabled).toBe(true); // pré-contrôles
    await set(field('Identifiant', form), 'history_precolonial');
    await set(field('Nom (français)', form), 'Période précoloniale');
    await set(field('Nom (anglais)', form), 'Precolonial period');
    await click(button('Enregistrer'));
    expect(container.textContent).toContain('Catégorie enregistrée.');
    expect(container.textContent).toContain('— Période précoloniale');
    await click(container.querySelector('button[aria-label="Ajouter une sous-catégorie history"]') as HTMLElement);
    const again = container.querySelector('form[aria-label="Nouvelle catégorie"]')!;
    await set(field('Identifiant', again), 'history_precolonial');
    await set(field('Nom (français)', again), 'Doublon');
    await set(field('Nom (anglais)', again), 'Duplicate');
    await click(button('Enregistrer'));
    expect(container.querySelector('[role="alert"]')!.textContent).toBe('Cet identifiant de catégorie existe déjà.');
    await click(button('Questions'));
    expect([...container.querySelectorAll('option')].some((o) => o.textContent === '— Période précoloniale')).toBe(true);
  });

  it('catégories : le modérateur consulte sans modifier', async () => {
    await mount('moderator');
    await click(button('Catégories'));
    expect(container.textContent).toContain('Géographie');
    expect(buttons('Nouvelle catégorie')).toHaveLength(0);
    expect(buttons('Modifier')).toHaveLength(0);
  });

  it('modérateur : consultation seule, mais peut donner un avis', async () => {
    await mount('moderator');
    expect(buttons('Nouvelle question')).toHaveLength(0);
    expect(container.textContent).toContain('Modérateur : consultation');
    await click(buttons('Ouvrir')[0]!);
    expect((container.querySelector('section.editor fieldset') as HTMLFieldSetElement).disabled).toBe(true);
    expect(buttons('Enregistrer')).toHaveLength(0);
    expect(buttons('Soumettre à vérification')).toHaveLength(0);
    await set(field('Avis'), 'request_changes');
    await set(field('Commentaire'), 'Source à préciser.');
    await click(button('Ajouter l’avis'));
    expect(container.textContent).toContain('Avis enregistré.');
    expect(container.textContent).toContain('Corrections demandées');
    expect(container.textContent).toContain('Source à préciser.');
  });

  it('filtres et recherche côté serveur', async () => {
    await mount('admin');
    await set(field('Statut', container.querySelector('.filters')!), 'published');
    expect(container.textContent).toContain('Aucune question ne correspond');
    await click(button('Effacer les filtres'));
    await set(field('Rechercher'), 'n° 2');
    await act(async () => container.querySelector('form[role="search"]')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
    await flush();
    expect(container.querySelectorAll('tbody tr')).toHaveLength(1);
    expect(container.textContent).toContain('Q000002');
  });

  it('pagination', async () => {
    const adapter = new MockAuthAdapter();
    await adapter.signIn('a@b.invalid');
    for (let i = 0; i < 28; i++) await adapter.questions.save(complete({ prompt_fr: `Lot ${i} ?` }), null);
    await mount('admin', adapter);
    expect(container.querySelectorAll('tbody tr')).toHaveLength(25);
    expect(container.textContent).toContain('Page 1 / 2');
    await click(button('Page suivante'));
    expect(container.querySelectorAll('tbody tr')).toHaveLength(5);
    expect(button('Page suivante').disabled).toBe(true);
  });

  it('création complète, puis vérification, validation et publication', async () => {
    const adapter = await mount('admin');
    await click(button('Nouvelle question'));
    // Contrôles avant enregistrement.
    await click(button('Enregistrer'));
    expect(container.textContent).toContain('Choisissez une catégorie.');
    await fillComplete();
    expect(container.textContent).toContain('Contrôles de qualité satisfaits');
    await click(button('Enregistrer'));
    expect(container.textContent).toContain('Question enregistrée.');
    expect(container.querySelector('#question-editor-title')!.textContent).toContain('Brouillon');
    await click(button('Soumettre à vérification'));
    // Migration 0031 : l'auteur ne valide pas sa propre question ; motifs affichés.
    expect(button('Valider').disabled).toBe(true);
    expect(container.textContent).toContain('L’auteur ne peut pas valider sa propre question.');
    expect(container.textContent).toContain('Vérification factuelle et documentaire — à faire');
    const id = (await adapter.questions.search({ status: 'in_review' })).items[0]!.id;
    // Deux avis favorables d'un modérateur (adaptateur simulé), puis un autre administrateur valide.
    await adapter.signIn('relecteur@example.invalid');
    adapter.setRole('moderator');
    let v = (await adapter.questions.get(id)).question.version;
    for (const kind of ['factual', 'bilingual'] as const) v = (await adapter.questions.addEditorialReview(id, v, kind, 'approved', '')).question.version;
    act(() => root.unmount());
    root = createRoot(container);
    await mount('admin', adapter, 'validateur@example.invalid');
    await click(buttons('Ouvrir').find((b) => b.closest('tr')?.textContent?.includes('Question de test'))!);
    expect(container.textContent).toContain('Relecture bilingue — favorable');
    expect(button('Valider').disabled).toBe(false);
    await click(button('Valider'));
    await click(button('Publier'));
    expect(container.querySelector('#question-editor-title')!.textContent).toContain('Publiée');
    const page = await adapter.questions.search({ status: 'published' });
    expect(page.total).toBe(1);
    const d = await adapter.questions.get(page.items[0]!.id);
    expect(d.question).toMatchObject({ author_email: 'admin@example.invalid', reviewed_by_email: 'validateur@example.invalid' });
    expect(d.options.find((o) => o.is_correct)!.position).toBe(2);
    expect(d.sources[0]).toMatchObject({ source_id: 'mock-source-1', locator: 'p. 4' });
  });

  it('question incomplète : problèmes listés, validation indisponible', async () => {
    await mount('admin');
    await click(buttons('Ouvrir')[0]!);
    expect(container.textContent).toContain('À compléter avant validation');
    expect(container.textContent).toContain('requis en français ET en anglais');
    expect(container.textContent).toContain('Au moins une source est requise.');
    await click(button('Soumettre à vérification'));
    expect(button('Valider').disabled).toBe(true);
  });

  it('origine IA : avertissement sur le contrôle humain obligatoire (0032)', async () => {
    await mount('admin');
    await click(button('Nouvelle question'));
    await set(field('Origine du texte'), 'ai_generated');
    expect(container.textContent).toContain('publiable seulement après la vérification factuelle sur la source');
    expect(container.textContent).not.toContain('validation et publication impossibles');
  });

  it('correction : nouvelle version, comparaison dans l’historique', async () => {
    await mount('admin');
    await click(buttons('Ouvrir')[0]!);
    await set(field('Question (français)'), 'Texte corrigé');
    await click(button('Enregistrer'));
    expect(container.querySelector('#question-editor-title')!.textContent).toContain('v2');
    await click(button('Afficher l’historique'));
    expect(container.textContent).toContain('Historique des versions');
    await click(button('Comparer avec la précédente'));
    const diff = container.querySelector('table.diff')!;
    expect(diff.textContent).toContain('Question (français)');
    expect(diff.textContent).toContain('Texte corrigé');
  });

  it('refus serveur : message traduit, saisie conservée', async () => {
    const adapter = await mount('admin');
    adapter.questions.save = async () => {
      throw { message: 'question_version_conflict' };
    };
    await click(buttons('Ouvrir')[0]!);
    await set(field('Question (français)'), 'Modifiée');
    await click(button('Enregistrer'));
    expect(container.textContent).toContain('Quelqu’un a modifié cette question entre-temps');
    expect(field('Question (français)').value).toBe('Modifiée');
  });

  it('brouillon : suppression après confirmation', async () => {
    const adapter = await mount('admin');
    window.confirm = () => true;
    await click(buttons('Ouvrir')[0]!);
    await click(button('Supprimer le brouillon'));
    expect(container.querySelector('section.editor')).toBeNull();
    expect((await adapter.questions.search({})).total).toBe(1);
  });
});
