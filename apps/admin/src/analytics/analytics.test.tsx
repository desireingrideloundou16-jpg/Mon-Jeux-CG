// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AdminRole } from '@jcc/shared';
import { AuthProvider } from '../auth/AuthContext';
import { MockAuthAdapter } from '../auth/mockAdapter';
import { LocaleContext } from '../i18n';
import { rate } from './admin';
import { AnalyticsPage } from './AnalyticsPage';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const flush = () => act(() => new Promise((r) => setTimeout(r, 0)));

describe('page « Statistiques »', () => {
  let container: HTMLElement;
  let root: Root;
  beforeEach(() => {
    document.body.innerHTML = '<div id="root"></div>';
    container = document.getElementById('root')!;
    root = createRoot(container);
  });
  afterEach(() => act(() => root.unmount()));

  async function mount(role: AdminRole, locale: 'fr' | 'en' = 'fr') {
    const adapter = new MockAuthAdapter();
    await adapter.signIn('admin@example.invalid');
    adapter.setRole(role);
    await act(async () =>
      root.render(
        <LocaleContext.Provider value={{ locale, setLocale: () => {} }}>
          <AuthProvider adapter={adapter}>
            <AnalyticsPage />
          </AuthProvider>
        </LocaleContext.Provider>,
      ),
    );
    await flush();
  }

  it('administrateur : sections affichées, aucun chiffre inventé (mode simulé = zéro événement)', async () => {
    await mount('admin');
    const text = container.textContent!;
    for (const s of ['Acquisition', 'Engagement', 'Rétention', 'Qualité', 'Publicité et revenus']) expect(text).toContain(s);
    expect(text).toContain('Aucune régie publicitaire connectée');
    expect(text).toContain('non disponible sans régie réelle');
    expect(text).toContain('Parties par joueur actifnon mesuré');
    expect(container.querySelectorAll('tbody tr').length).toBeGreaterThan(0);
  });

  it('changement de période : 7 jours → 7 lignes de détail quotidien', async () => {
    await mount('admin');
    const b = [...container.querySelectorAll('button')].find((x) => x.textContent === '7 jours')!;
    await act(async () => b.click());
    await flush();
    expect(b.getAttribute('aria-pressed')).toBe('true');
    const daily = [...container.querySelectorAll('table')].find((tb) => tb.caption?.textContent === 'Détail par jour')!;
    expect(daily.querySelectorAll('tbody tr')).toHaveLength(7);
  });

  it('modérateur : refusé, message compréhensible sans détail technique', async () => {
    await mount('moderator');
    expect(container.querySelector('[role="alert"]')!.textContent).toBe('Impossible de charger les statistiques. Vérifiez la connexion puis actualisez.');
  });

  it('anglais', async () => {
    await mount('admin', 'en');
    expect(container.textContent).toContain('No ad network connected');
  });

  it('taux : rien à mesurer quand le dénominateur est nul', () => {
    expect(rate(0, 0)).toBeNull();
    expect(rate(1, 3)).toBe(33.3);
  });
});
