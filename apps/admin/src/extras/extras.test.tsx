// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AdminRole } from '@jcc/shared';
import { AuthProvider } from '../auth/AuthContext';
import { MockAuthAdapter } from '../auth/mockAdapter';
import { LocaleContext } from '../i18n';
import { ExtrasPage } from './ExtrasPage';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const flush = () => act(() => new Promise((r) => setTimeout(r, 0)));

describe('page « Collections, défis collectifs et mini-jeux »', () => {
  let container: HTMLElement;
  let root: Root;
  let adapter: MockAuthAdapter;
  beforeEach(() => {
    document.body.innerHTML = '<div id="root"></div>';
    container = document.getElementById('root')!;
    root = createRoot(container);
  });
  afterEach(() => act(() => root.unmount()));

  async function mount(role: AdminRole) {
    adapter = new MockAuthAdapter();
    await adapter.signIn('admin@example.invalid');
    adapter.setRole(role);
    await act(async () =>
      root.render(
        <LocaleContext.Provider value={{ locale: 'fr', setLocale: () => {} }}>
          <AuthProvider adapter={adapter}>
            <ExtrasPage />
          </AuthProvider>
        </LocaleContext.Provider>,
      ),
    );
    await flush();
  }
  const buttons = (label: string) => [...container.querySelectorAll('button')].filter((b) => b.textContent?.trim() === label) as HTMLButtonElement[];
  const click = async (el: Element) => {
    await act(async () => (el as HTMLElement).click());
    await flush();
  };
  const field = (label: string) =>
    [...container.querySelectorAll('label')].find((l) => l.textContent?.startsWith(label))!.querySelector('input, select, textarea') as HTMLInputElement;
  const set = async (el: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement, value: string) => {
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')!.set!;
      setter.call(el, value);
      el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
    });
    await flush();
  };
  const submit = async () => {
    await act(async () => container.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
    await flush();
  };

  it('modérateur : lecture seule, aucun bouton de modification', async () => {
    await mount('moderator');
    expect(container.textContent).toContain('Modérateur : consultation seule');
    expect(buttons('Nouvelle collection')).toHaveLength(0);
    await click(buttons('Défis collectifs')[0]!);
    expect(buttons('Nouveau défi collectif')).toHaveLength(0);
    await click(buttons('Mini-jeux')[0]!);
    expect(buttons('Rechercher')).toHaveLength(0);
    await click(buttons('Retour et publicité')[0]!);
    expect(container.textContent).toContain('désactivé');
    await expect(adapter.extras.saveCollection({ key: 'x', titleFr: 'X', titleEn: 'X', descriptionFr: null, descriptionEn: null, sortOrder: 0, isPublished: false, reward: { xp: 0, coins: 0, items: {} } }, true)).rejects.toThrow('forbidden');
  });

  it('administrateur : collection puis carte légendaire créées ; « [DÉMO] » et doublons refusés', async () => {
    await mount('admin');
    await click(buttons('Nouvelle collection')[0]!);
    await set(field('Identifiant'), 'monuments');
    await set(field('Titre (français)'), '[DÉMO] Monuments');
    await set(field('Titre (anglais)'), 'Monuments');
    await submit();
    expect(container.textContent).toContain('Contenu « [DÉMO] » refusé hors du backend local.');
    await set(field('Titre (français)'), 'Monuments du Cameroun');
    await submit();
    expect(container.textContent).toContain('Enregistré.');
    expect(container.textContent).toContain('Monuments du Cameroun (monuments)');

    await click(buttons('Ajouter une carte')[0]!);
    await set(field('Identifiant'), 'carte_test');
    await set(field('Nom (français)'), 'Carte test');
    await set(field('Nom (anglais)'), 'Test card');
    await set(field('Rareté'), 'legendary');
    await set(field('Type'), 'monument_site');
    await submit();
    expect(container.textContent).toContain('Enregistré.');
    expect((await adapter.extras.cards())[0]).toMatchObject({ key: 'carte_test', collectionKey: 'monuments', rarity: 'legendary', cardType: 'monument_site' });

    await click(buttons('Ajouter une carte')[0]!);
    await set(field('Identifiant'), 'carte_test');
    await set(field('Nom (français)'), 'Autre');
    await set(field('Nom (anglais)'), 'Other');
    await submit();
    expect(container.textContent).toContain('Cet identifiant ou ce rattachement existe déjà.');
  });

  it('administrateur : rattacher puis retirer une question d’un mini-jeu', async () => {
    await mount('admin');
    await click(buttons('Mini-jeux')[0]!);
    expect(container.textContent).toContain('Aucune question rattachée');
    await set(field('Rechercher une question'), 'simulée');
    await act(async () => container.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
    await flush();
    await click(buttons('Rattacher')[0]!);
    expect(container.textContent).toContain('Question simulée publiée');
    expect(await adapter.extras.tagged('mystery_map')).toHaveLength(1);
    await click(buttons('Retirer')[0]!);
    expect(await adapter.extras.tagged('mystery_map')).toHaveLength(0);
  });

  it('badges et trophées : création par l’administrateur, « [DÉMO] » refusé, lecture seule pour le modérateur', async () => {
    await mount('admin');
    await click(buttons('Badges et trophées')[0]!);
    expect(container.textContent).toContain('Ils ne s’achètent jamais');
    await click(buttons('Nouveau badge ou trophée')[0]!);
    await set(field('Identifiant'), 'serie_trente');
    await set(field('Type'), 'trophy');
    await set(field('Rareté'), 'epic');
    await set(field('Nom (français)'), '[DÉMO] Trophée');
    await set(field('Nom (anglais)'), 'Trophy');
    await submit();
    expect(container.textContent).toContain('Contenu « [DÉMO] » refusé hors du backend local.');
    await set(field('Nom (français)'), 'Trophée des trente jours');
    await submit();
    expect(container.textContent).toContain('Enregistré.');
    expect(await adapter.extras.badges()).toEqual([expect.objectContaining({ key: 'serie_trente', kind: 'trophy', rarity: 'epic', isActive: false })]);
    expect(container.querySelector('[data-badge="serie_trente"]')!.textContent).toContain('Trophée');

    await act(async () => root.unmount());
    root = createRoot(container);
    await mount('moderator');
    await click(buttons('Badges et trophées')[0]!);
    expect(buttons('Nouveau badge ou trophée')).toHaveLength(0);
  });
});
