// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AdminRole } from '@jcc/shared';
import { AuthProvider } from '../auth/AuthContext';
import { MockAuthAdapter } from '../auth/mockAdapter';
import { LocaleContext } from '../i18n';
import type { ReportRecord } from './admin';
import { ModerationPage } from './ModerationPage';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const flush = () => act(() => new Promise((r) => setTimeout(r, 0)));

/** Données de TEST injectées dans le mode simulé (aucun joueur réel). */
const report = (over: Partial<ReportRecord>): ReportRecord => ({
  id: 'r1', target_kind: 'question_comment', target_id: 'm1', reason: 'insult', details: null, excerpt: 'Texte de test signalé',
  status: 'open', decision: null, resolution_note: null, created_at: '2026-12-05T10:00:00Z', handled_at: null,
  reporter: 'Testeur_A', target_player: 'Testeur_B', target_reports: 1, target_restricted_until: null, content_hidden: false, ...over,
});

describe('page « Modération »', () => {
  let container: HTMLElement;
  let root: Root;
  let adapter: MockAuthAdapter;
  beforeEach(() => {
    document.body.innerHTML = '<div id="root"></div>';
    container = document.getElementById('root')!;
    root = createRoot(container);
  });
  afterEach(() => act(() => root.unmount()));

  async function mount(role: AdminRole | null, seed = true) {
    adapter = new MockAuthAdapter();
    await adapter.signIn('admin@example.invalid');
    adapter.setRole(role);
    if (seed)
      adapter.moderation.seed({
        reports: [report({}), report({ id: 'r2', target_kind: 'player', target_id: 'p1', reason: 'cheating', excerpt: 'Testeur_C', target_player: 'Testeur_C' })],
        suggestions: [{ id: 's1', kind: 'correction', question_id: 'q1', prompt_fr: 'Question de test ?', category_key: null, body: 'La date semble fausse.', status: 'open', review_note: null, pseudonym: 'Testeur_A', created_at: '2026-12-05T10:00:00Z', reviewed_at: null }],
        comments: [{ id: 'c1', question_id: 'q1', prompt_fr: 'Question de test ?', pseudonym: 'Testeur_A', body: 'Commentaire de test', status: 'visible', created_at: '2026-12-05T10:00:00Z' }],
      });
    await act(async () =>
      root.render(
        <LocaleContext.Provider value={{ locale: 'fr', setLocale: () => {} }}>
          <AuthProvider adapter={adapter}>
            <ModerationPage />
          </AuthProvider>
        </LocaleContext.Provider>,
      ),
    );
    await flush();
  }
  const text = () => container.textContent!.replace(/\s+/g, ' ');
  const button = (label: string, scope: ParentNode = container) => [...scope.querySelectorAll('button')].find((b) => b.textContent === label)!;
  const click = async (el: Element) => {
    await act(async () => (el as HTMLElement).click());
    await flush();
  };
  const type = async (el: HTMLInputElement, value: string) => {
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value);
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await flush();
  };

  it('signalements : extrait, restriction avec durée obligatoire, joueur sans « masquer », historique', async () => {
    await mount('moderator');
    expect(text()).not.toContain('Messagerie');
    expect(text()).toContain('2 signalement(s) ouvert(s) · 1 suggestion(s) à examiner');
    expect(text()).toContain('Texte de test signalé');
    const r1 = container.querySelector('[data-report="r1"]')!;
    const r2 = container.querySelector('[data-report="r2"]')!;
    expect(button('Masquer le contenu', r2)).toBeUndefined();
    await click(button('Masquer et restreindre', r1));
    expect(text()).toContain('Indique une durée de 1 à 365 jours.');
    const [noteInput, daysInput] = [...r1.querySelectorAll('input')] as HTMLInputElement[];
    await type(noteInput!, 'Insultes');
    await type(daysInput!, '7');
    await click(button('Masquer et restreindre', r1));
    expect(text()).toContain('Décision enregistrée.');
    expect(container.querySelector('[data-report="r1"]')).toBeNull();
    await click(button('Classer sans suite', container.querySelector('[data-report="r2"]')!));
    expect(text()).toContain('Rien à afficher.');
    await click(button('Restrictions'));
    expect(text()).toContain('Testeur_B');
    expect(text()).toContain('Insultes');
    await click(button('Lever la restriction'));
    expect(text()).toContain('Restriction levée.');
  });

  it('suggestions et commentaires ; refus hors modération', async () => {
    await mount('moderator');
    await click(button('Suggestions'));
    expect(text()).toContain('Accepter une suggestion ne modifie pas la question');
    expect(text()).toContain('Question : Question de test ?');
    await click(button('Retenir'));
    expect(text()).toContain('Rien à afficher.');
    await click(button('Commentaires'));
    await click(button('Masquer le contenu'));
    expect(adapter.moderation.data.comments[0]!.status).toBe('hidden');
    await act(async () => root.unmount());
    root = createRoot(container);
    await mount(null, false);
    expect(text()).toContain('Action réservée à la modération.');
  });
});
