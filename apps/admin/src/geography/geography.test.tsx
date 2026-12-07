// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AdminRole } from '@jcc/shared';
import { AuthProvider } from '../auth/AuthContext';
import { MockAuthAdapter } from '../auth/mockAdapter';
import { LocaleContext } from '../i18n';
import { GeographyPage } from './GeographyPage';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const flush = () => act(() => new Promise((r) => setTimeout(r, 0)));

describe('page « Géographie »', () => {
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
            <GeographyPage />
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
  const set = async (el: HTMLInputElement | HTMLSelectElement, value: string) => {
    const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')!.set!;
    await act(async () => {
      setter.call(el, value);
      el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
    });
    await flush();
  };

  it('administrateur : source obligatoire, puis département, arrondissement et localité rattachés', async () => {
    await mount('admin');
    await click(buttons('Nouveau département')[0]!);
    await set(field('Nom (français)'), 'Département simulé');
    await set(field('Nom (anglais)'), 'Simulated department');
    expect(container.textContent).toContain('Citez la source officielle.');
    expect((buttons('Enregistrer')[0] as HTMLButtonElement).disabled).toBe(true);
    await set(field('Source'), 'mock-geo-source-1');
    await click(buttons('Enregistrer')[0]!);
    expect(container.textContent).toContain('Départements (1)');

    await click(container.querySelector('button[aria-label="Ajouter un arrondissement Département simulé"]')!);
    await set(field('Nom (français)'), 'Arrondissement simulé');
    await set(field('Nom (anglais)'), 'Simulated arrondissement');
    await set(field('Source'), 'mock-geo-source-1');
    await click(buttons('Enregistrer')[0]!);
    expect(container.textContent).toContain('Arrondissement simulé');

    await click(buttons('Nouvelle localité')[0]!);
    await set(field('Arrondissement'), container.querySelector<HTMLOptionElement>('form option[value^="mock-arr-"]')!.value);
    await set(field('Nom (français)'), 'Localité simulée');
    await set(field('Nom (anglais)'), 'Simulated locality');
    await set(field('Source'), 'mock-geo-source-1');
    await set(field('Latitude'), '4,2');
    expect(container.textContent).toContain('Latitude et longitude vont ensemble.');
    await set(field('Longitude'), '11.5');
    expect(container.textContent).toContain('Coordonnées : source obligatoire.');
    await set(field('Source des coordonnées'), 'mock-geo-source-1');
    await click(buttons('Enregistrer')[0]!);
    expect(container.textContent).toContain('Localités (1)');
    const row = [...container.querySelectorAll('tbody tr')].find((r) => r.textContent?.includes('Localité simulée'))!;
    expect(row.textContent).toContain('Département simulé'); // déduit de l'arrondissement
    expect(row.textContent).toContain('4.2, 11.5');
  });

  it('modérateur : consultation seule', async () => {
    await mount('moderator');
    expect(container.textContent).toContain('Modérateur : consultation seule');
    expect(buttons('Nouveau département')).toHaveLength(0);
    expect(buttons('Nouvelle localité')).toHaveLength(0);
  });
});
