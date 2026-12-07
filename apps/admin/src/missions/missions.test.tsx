// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AdminRole } from '@jcc/shared';
import { AuthProvider } from '../auth/AuthContext';
import { MockAuthAdapter } from '../auth/mockAdapter';
import { LocaleContext } from '../i18n';
import { MissionsPage } from './MissionsPage';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const flush = () => act(() => new Promise((r) => setTimeout(r, 0)));

describe('page « Missions »', () => {
  let container: HTMLElement;
  let root: Root;
  beforeEach(() => {
    document.body.innerHTML = '<div id="root"></div>';
    container = document.getElementById('root')!;
    root = createRoot(container);
  });
  afterEach(() => act(() => root.unmount()));

  async function mount(role: AdminRole) {
    const adapter = new MockAuthAdapter();
    await adapter.signIn('admin@example.invalid');
    adapter.setRole(role);
    await act(async () =>
      root.render(
        <LocaleContext.Provider value={{ locale: 'fr', setLocale: () => {} }}>
          <AuthProvider adapter={adapter}>
            <MissionsPage />
          </AuthProvider>
        </LocaleContext.Provider>,
      ),
    );
    await flush();
  }
  const buttons = (label: string) => [...container.querySelectorAll('button')].filter((b) => b.textContent === label);
  const click = async (el: Element) => {
    await act(async () => (el as HTMLElement).click());
    await flush();
  };
  const field = (label: string) =>
    [...container.querySelectorAll('form label')].find((l) => l.textContent?.startsWith(label))!.querySelector('input, select') as HTMLInputElement;
  const set = async (el: HTMLInputElement | HTMLSelectElement, value: string | boolean) => {
    await act(async () => {
      if (typeof value === 'boolean') {
        (el as HTMLInputElement).click();
        return;
      }
      const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')!.set!;
      setter.call(el, value);
      el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
    });
    await flush();
  };

  it('administrateur : contrôles du formulaire, mission créée inactive puis activée', async () => {
    await mount('admin');
    // Barèmes non définis (mode simulé) : affichés comme désactivés, jamais inventés.
    expect(container.textContent).toContain('fuseau non défini → récompenses quotidiennes et missions désactivées');
    expect(container.textContent).toContain('Boutique : prix non définis → rien n’est en vente.');

    await click(buttons('Nouvelle mission')[0]!);
    expect(container.textContent).toContain('Objectif : nombre entier de 1 à 1000.');
    expect(container.textContent).toContain('Titres français et anglais obligatoires');
    expect((buttons('Enregistrer')[0] as HTMLButtonElement).disabled).toBe(true);

    await set(field('Période'), 'weekly');
    await set(field('Indicateur suivi'), 'destinations_completed');
    await set(field('Objectif'), '2');
    await set(field('Titre (français)'), 'Réussir deux destinations');
    await set(field('Titre (anglais)'), 'Complete two destinations');
    await set(field('Quiz Coins offerts'), '40');
    await set(field('Bonus 50/50 offerts'), '1');
    await set(field('Début'), '2026-12-10T08:00');
    await set(field('Fin'), '2026-12-09T08:00');
    expect(container.textContent).toContain('La fin doit être après le début.');
    await set(field('Fin'), '2026-12-17T08:00');
    await click(buttons('Enregistrer')[0]!);
    expect(container.textContent).toContain('Mission enregistrée.');
    const row = () => [...container.querySelectorAll('tbody tr')].find((r) => r.textContent?.includes('Réussir deux destinations'))!;
    expect(row().textContent).toContain('Hebdomadaire');
    expect(row().textContent).toContain('2 × destinations réussies');
    expect(row().textContent).toContain('40 Quiz Coins, 1 × Bonus 50/50');
    expect(row().textContent).toContain('Inactive');

    await click(row().querySelector('button[aria-label="Modifier Réussir deux destinations"]')!);
    await set(field('Active'), true);
    await click(buttons('Enregistrer')[0]!);
    expect(row().textContent).toContain('Active');
  });

  it('titre « démo » refusé ; modérateur en lecture seule', async () => {
    await mount('admin');
    await click(buttons('Nouvelle mission')[0]!);
    await set(field('Objectif'), '1');
    await set(field('Titre (français)'), '[DÉMO] Mission');
    await set(field('Titre (anglais)'), '[DEMO] Mission');
    await click(buttons('Enregistrer')[0]!);
    expect(container.textContent).toContain('Les missions de démonstration sont réservées au backend local.');
    await act(async () => root.unmount());
    root = createRoot(container);
    await mount('moderator');
    expect(container.textContent).toContain('Modérateur : consultation seule');
    expect(buttons('Nouvelle mission')).toHaveLength(0);
  });
});
