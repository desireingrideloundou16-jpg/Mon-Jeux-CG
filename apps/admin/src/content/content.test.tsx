// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AuthProvider } from '../auth/AuthContext';
import { MockAuthAdapter } from '../auth/mockAdapter';
import { LocaleContext } from '../i18n';
import { parseBatchFile, toDashboard, toFeaturedCandidate, toFeaturedEntry, toImportReport, toPlanEntry } from './admin';
import { ContentPage } from './ContentPage';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const flush = () => act(() => new Promise((r) => setTimeout(r, 0)));

describe('page « Production de contenu »', () => {
  let container: HTMLElement;
  let root: Root;
  beforeEach(() => {
    document.body.innerHTML = '<div id="root"></div>';
    container = document.getElementById('root')!;
    root = createRoot(container);
  });
  afterEach(() => act(() => root.unmount()));

  async function mount(adapter: MockAuthAdapter, locale: 'fr' | 'en' = 'fr') {
    await act(async () =>
      root.render(
        <LocaleContext.Provider value={{ locale, setLocale: () => {} }}>
          <AuthProvider adapter={adapter}>
            <ContentPage />
          </AuthProvider>
        </LocaleContext.Provider>,
      ),
    );
    await flush();
  }
  const text = () => container.textContent!.replace(/\s+/g, ' ');
  const button = (label: string) => [...container.querySelectorAll('button')].find((b) => b.textContent === label)!;

  it('base vide (mode simulé) : aucun chiffre inventé, objectifs affichés', async () => {
    const adapter = new MockAuthAdapter();
    await adapter.signIn('moderateur@example.invalid');
    adapter.setRole('moderator');
    await mount(adapter);
    expect(text()).toContain('Questions distinctes : 0 / 10000 (0 %)');
    expect(text()).toContain('Aucun lot importé.');
    // Modérateur : pas d'import ni d'actions groupées.
    expect(text()).not.toContain('Importer un lot');
  });

  it('suivi réel : statuts, origine IA, lots et actions groupées sans validation', async () => {
    const adapter = new MockAuthAdapter();
    await adapter.signIn('admin@example.invalid');
    adapter.setRole('admin');
    adapter.content.dashboard = async () =>
      toDashboard({
        targets: { questions_total: 10000, destinations_total: 170 },
        questions: {
          total: 26, bilingual: 26, by_status: { draft: 26 }, by_origin: { ai_generated: 26 },
          by_category: [{ key: 'history', name_fr: 'Histoire', name_en: 'History', total: 6, validated: 0, published: 0, target: 1100 }],
          by_region: [{ code: 'CE', total: 5, validated: 0, published: 0, target: null }],
          national: 21,
        },
        destinations: { total: 1, documented: 0, ready_for_validation: 0, published: 0, playable: 0,
          incomplete: [{ id: 'd1', slug: 'yaounde', name_fr: 'Yaoundé', region: 'CE', status: 'draft', missing: ['climate'], summary: true, sourced: true, coordinates_verified: false }] },
        plan: { total: 173, rejected: 0, linked: 1, by_region: [{ code: 'CE', planned: 22, linked: 1, playable: 0 }] },
        batches: [{ id: 'b1', key: 'unesco-patrimoine-2026-12', title_fr: 'Patrimoine UNESCO', title_en: 'UNESCO heritage', origin: 'ai_generated', by_status: { draft: 18 } }],
      });
    adapter.content.plan = async () => [];
    await mount(adapter);
    expect(text()).toContain('Questions distinctes : 26 / 10000 (0,3 %)');
    expect(text()).toContain('Origine IA (contrôle humain obligatoire) : 26');
    expect(text()).toContain('Catalogue : 173 candidates / 170');
    expect(text()).toContain('Climat, Coordonnées vérifiées');
    expect(text()).toContain('Brouillon : 18');
    // Les seules actions groupées : relecture, publication des validées, archivage. Jamais « valider ».
    expect(button('Soumettre en relecture').disabled).toBe(false);
    expect(button('Publier les validées').disabled).toBe(true);
    expect([...container.querySelectorAll('button')].some((b) => /^Valider/.test(b.textContent ?? ''))).toBe(false);
  });

  it('import : aperçu obligatoire avant import, erreurs traduites', async () => {
    const adapter = new MockAuthAdapter();
    await adapter.signIn('admin@example.invalid');
    adapter.setRole('admin');
    const calls: boolean[] = [];
    adapter.content.importBatch = async (_f, dryRun) => {
      calls.push(dryRun);
      return toImportReport({
        dry_run: dryRun, ok: !dryRun || true, imported: dryRun ? 0 : 1, origin: 'ai_generated', total: 1, blocking: 0, warnings: 1,
        items: [{ index: 0, key: 'q-1', prompt_fr: 'Question ?', errors: [], warnings: ['similar'], similar: [{ key: 'q-0', prompt: 'Question proche ?', score: 0.75, status: 'draft' }] }],
      });
    };
    await mount(adapter);
    const ta = container.querySelector('textarea')!;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
      setter.call(ta, JSON.stringify({ batch: { key: 'lot-test', titleFr: 'Lot', origin: 'ai_generated', sources: {} }, items: [{}] }));
      ta.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(button('Importer en brouillon').disabled).toBe(true);
    await act(async () => button('Vérifier (aperçu)').click());
    await flush();
    expect(text()).toContain('aucune erreur bloquante, 1 avec avertissement');
    expect(text()).toContain('Question proche');
    expect(text()).toContain('q-0 (75 %)');
    await act(async () => button('Importer en brouillon').click());
    await flush();
    expect(calls).toEqual([true, false]);
    expect(text()).toContain('1 question(s) importée(s) en brouillon');
  });

  it('photos mises en avant : seules les photos éligibles sont proposées, motif si non servie', async () => {
    const adapter = new MockAuthAdapter();
    await adapter.signIn('admin@example.invalid');
    adapter.setRole('admin');
    const saved: [string, string[]][] = [];
    let state = [toFeaturedEntry({ slot: 'loading', photo_id: 'p0', path: 'destinations/x/a.webp', credit: 'Auteur', license: 'CC BY 4.0', destination: 'Lieu', served: false, reason: 'destination_unpublished' })];
    adapter.content.featured = async () => state;
    adapter.content.featuredCandidates = async () => [
      toFeaturedCandidate({ photo_id: 'p1', path: 'destinations/y/b.webp', alt_fr: 'Vue de test', credit: 'Autrice', license: 'CC BY-SA 4.0', destination: 'Destination test', region: 'CE' }),
    ];
    adapter.content.setFeatured = async (slot, ids) => {
      saved.push([slot, ids]);
      state = [...state, toFeaturedEntry({ slot, photo_id: ids[0], path: 'destinations/y/b.webp', credit: 'Autrice', license: 'CC BY-SA 4.0', destination: 'Destination test', served: true, reason: null })];
      return state;
    };
    await mount(adapter);
    expect(text()).toContain('Non : destination non publiée');
    expect(text()).toContain('Destination test (CE) — Vue de test — Autrice, CC BY-SA 4.0');
    const box = [...container.querySelectorAll<HTMLInputElement>('input[type=checkbox]')].at(-1)!;
    await act(async () => box.click());
    await act(async () => button('Enregistrer l’emplacement').click());
    await flush();
    expect(saved).toEqual([['home', ['p1']]]);
    expect(text()).toContain('Emplacement enregistré : 1 photo(s).');
  });

  it('photos mises en avant : modérateur en lecture seule, base vide', async () => {
    const adapter = new MockAuthAdapter();
    await adapter.signIn('moderateur@example.invalid');
    adapter.setRole('moderator');
    await mount(adapter);
    expect(text()).toContain('Aucune photo mise en avant');
    expect(text()).not.toContain('Enregistrer l’emplacement');
  });

  it('lecture des fichiers de lot et du catalogue', () => {
    expect(() => parseBatchFile('{')).toThrow('invalid_json');
    expect(() => parseBatchFile('{"batch":{"sources":["unesco-cm"]},"items":[]}')).toThrow('sources_by_reference');
    const p = toPlanEntry({ key: 'bafia', region: 'CE', name_fr: 'Bafia', name_en: 'Bafia', kind: 'department_capital', wave: 1, basis: 'Chef-lieu', status: 'candidate', source: null, destination: null });
    expect(p.source).toBeNull();
    expect(p.wave).toBe(1);
  });
});
