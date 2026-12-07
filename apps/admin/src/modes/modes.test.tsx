// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AuthProvider } from '../auth/AuthContext';
import { MockAuthAdapter } from '../auth/mockAdapter';
import { LocaleContext } from '../i18n';
import { toModesStatus } from './admin';
import { ModesPage } from './ModesPage';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const flush = () => act(() => new Promise((r) => setTimeout(r, 0)));

describe('page « Modes de jeu »', () => {
  let container: HTMLElement;
  let root: Root;
  beforeEach(() => {
    document.body.innerHTML = '<div id="root"></div>';
    container = document.getElementById('root')!;
    root = createRoot(container);
  });
  afterEach(() => act(() => root.unmount()));

  async function mount(adapter: MockAuthAdapter) {
    await act(async () =>
      root.render(
        <LocaleContext.Provider value={{ locale: 'fr', setLocale: () => {} }}>
          <AuthProvider adapter={adapter}>
            <ModesPage />
          </AuthProvider>
        </LocaleContext.Provider>,
      ),
    );
    await flush();
  }
  const text = () => container.textContent!.replace(/\s+/g, ' ');

  it('règles non définies : trois modes fermés, aucune valeur inventée', async () => {
    const adapter = new MockAuthAdapter();
    await adapter.signIn('moderateur@example.invalid');
    adapter.setRole('moderator');
    await mount(adapter);
    expect(container.querySelectorAll('.badge-draft')).toHaveLength(3);
    expect(text()).toContain('Calendrier : fuseau non défini → défi du jour fermé');
    expect(text()).toContain('Questions par partie : non défini');
    expect(text()).toContain('Délai de réponse : non défini heure(s)');
    expect(text()).toContain('Seuil de réussite : non défini → partie terminée sans réussite ni échec');
    expect(text()).toContain('Récompense du vainqueur : aucune');
    expect(text()).toContain('En attente : 0');
  });

  it('règles définies : modes ouverts, questions du jour et activité', async () => {
    const adapter = new MockAuthAdapter();
    await adapter.signIn('moderateur@example.invalid');
    adapter.setRole('moderator');
    adapter.modes.status = async () =>
      toModesStatus({
        daily_challenge: { question_count: 2, reward_xp: 0, reward_coins: 15 },
        category: { question_count: 4, pass_threshold: 3 },
        duel: { question_count: 3, expiry_hours: 24, max_pending: 2, win_xp: 10, win_coins: 0 },
        timezone: 'Africa/Douala',
        today: '2026-12-05',
        today_questions: [
          { id: 'q1', prompt_fr: 'Question test 1', category_key: 'culture', difficulty: 'easy', status: 'published' },
          { id: 'q2', prompt_fr: 'Question test 2', category_key: null, difficulty: null, status: 'published' },
        ],
        today_players: 3,
        duels: { completed: 4, pending: 1 },
      });
    await mount(adapter);
    expect(container.querySelectorAll('.badge-active')).toHaveLength(3);
    expect(text()).toContain('Récompense : 15 Quiz Coins');
    expect(text()).toContain('Aujourd’hui (2026-12-05) : 3 joueur(s)');
    expect(container.querySelectorAll('tbody tr')).toHaveLength(2);
    expect(text()).toContain('Seuil de réussite : 3 bonnes réponses');
    expect(text()).toContain('Récompense du vainqueur : 10 XP');
    expect(text()).toContain('Terminés : 4');
    expect(text()).toContain('En attente : 1');
  });
});
