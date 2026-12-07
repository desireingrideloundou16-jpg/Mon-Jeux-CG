// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AdminRole } from '@jcc/shared';
import { AuthProvider } from '../auth/AuthContext';
import { MockAuthAdapter } from '../auth/mockAdapter';
import { LocaleContext } from '../i18n';
import { CompetitionPage } from './CompetitionPage';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const flush = () => act(() => new Promise((r) => setTimeout(r, 0)));

describe('page « Compétition »', () => {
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
            <CompetitionPage />
          </AuthProvider>
        </LocaleContext.Provider>,
      ),
    );
    await flush();
  }
  const text = () => container.textContent!.replace(/\s+/g, ' ');
  const buttons = (label: string) => [...container.querySelectorAll('button')].filter((b) => b.textContent === label);
  const click = async (el: Element) => {
    await act(async () => (el as HTMLElement).click());
    await flush();
  };
  const field = (label: string) =>
    [...container.querySelectorAll('form label')].find((l) => l.textContent?.startsWith(label))!.querySelector('input, select, textarea') as HTMLInputElement;
  const set = async (el: HTMLInputElement | HTMLSelectElement, value: string) => {
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')!.set!;
      setter.call(el, value);
      el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
    });
    await flush();
  };

  it('administrateur : saisons non définies, contrôles, championnat régional avec récompenses', async () => {
    await mount('admin');
    expect(text()).toContain('Date de début des saisons non définie → saisons désactivées (durée prévue : 30 jours).');
    expect(text()).toContain('Seuils des ligues non définis → ligues désactivées.');
    await click(buttons('Nouveau tournoi')[0]!);
    expect(text()).toContain('Noms français et anglais obligatoires');
    await set(field('Type'), 'regional_championship');
    expect(text()).toContain('Choisis la région du championnat.');
    await set(field('Nom (français)'), 'Championnat du Littoral');
    await set(field('Nom (anglais)'), 'Littoral championship');
    await set(field('Région du championnat'), 'LT');
    await set(field('Nombre de questions'), '10');
    await set(field('Début'), '2026-12-10T08:00');
    await set(field('Fin'), '2026-12-12T08:00');
    await click(buttons('Ajouter une tranche de rangs')[0]!);
    await set(field('Du rang'), '2');
    await set(field('Au rang'), '1');
    expect(text()).toContain('Récompenses : rangs entiers');
    await set(field('Du rang'), '1');
    await set(field('Au rang'), '3');
    await set(field('Quiz Coins'), '50');
    await click(buttons('Enregistrer')[0]!);
    expect(text()).toContain('Tournoi enregistré.');
    const row = [...container.querySelectorAll('tbody tr')].find((r) => r.textContent?.includes('Championnat du Littoral'))!;
    expect(row.textContent).toContain('Championnat régional (LT)');
    expect(row.textContent).toContain('1–3 : 50 Quiz Coins');
    expect(row.textContent).toContain('Brouillon');
  });

  it('nom « démo » refusé ; modérateur en lecture seule', async () => {
    await mount('admin');
    await click(buttons('Nouveau tournoi')[0]!);
    await set(field('Nom (français)'), '[DÉMO] Tournoi');
    await set(field('Nom (anglais)'), '[DEMO] Tournament');
    await set(field('Nombre de questions'), '5');
    await set(field('Début'), '2026-12-10T08:00');
    await set(field('Fin'), '2026-12-12T08:00');
    await click(buttons('Enregistrer')[0]!);
    expect(text()).toContain('Les tournois de démonstration sont réservés au backend local.');
    await act(async () => root.unmount());
    root = createRoot(container);
    await mount('moderator');
    expect(text()).toContain('Modérateur : consultation seule');
    expect(buttons('Nouveau tournoi')).toHaveLength(0);
  });

  it('élimination directe, édition, thème de saison et règles 0021 non définies', async () => {
    await mount('admin');
    expect(text()).toContain('Seuils de maintien non définis → aucune relégation.');
    expect(text()).toContain('Règle du classement des régions non définie');
    expect(text()).toContain('Règles du duel en direct non définies → duels en direct désactivés.');
    expect(text()).toContain('Aucun thème défini.');

    await click(buttons('Nouveau tournoi')[0]!);
    await set(field('Nom (français)'), 'Coupe des savoirs');
    await set(field('Nom (anglais)'), 'Knowledge cup');
    await set(field('Nombre de questions'), '10');
    await set(field('Début'), '2026-12-10T08:00');
    await set(field('Fin'), '2026-12-12T08:00');
    await set(field('Format'), 'knockout');
    expect(text()).toContain('Élimination directe : choisis la taille du tableau');
    await set(field('Taille du tableau'), '8');
    await set(field('Durée d’un tour (heures)'), '24');
    await set(field('Édition (facultatif)'), '2');
    await click(buttons('Enregistrer')[0]!);
    expect(text()).toContain('Tournoi enregistré.');
    const row = [...container.querySelectorAll('tbody tr')].find((r) => r.textContent?.includes('Coupe des savoirs'))!;
    expect(row.textContent).toContain('élimination directe (8)');
    expect(row.textContent).toContain('2ᵉ édition');

    await click(buttons('Définir un thème')[0]!);
    expect(text()).toContain('Numéro de saison : nombre entier positif.');
    const themeField = (label: string) =>
      [...container.querySelectorAll('form[aria-label="Thème de saison"] label')].find((l) => l.textContent?.startsWith(label))!.querySelector('input, select, textarea') as HTMLInputElement;
    await set(themeField('Saison n°'), '2');
    await set(themeField('Thème'), 'history');
    await set(themeField('Nom (français)'), 'Saison de l’histoire');
    await set(themeField('Nom (anglais)'), 'History season');
    await click(buttons('Enregistrer le thème')[0]!);
    expect(text()).toContain('Thème de saison enregistré.');
    const theme = [...container.querySelectorAll('tbody tr')].find((r) => r.textContent?.includes('Saison de l’histoire'))!;
    expect(theme.textContent).toContain('Histoire');
  });
});
