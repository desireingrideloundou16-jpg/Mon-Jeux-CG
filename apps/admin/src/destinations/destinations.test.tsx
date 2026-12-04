// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DESTINATION_SECTIONS, type AdminRole, type DestinationInput } from '@jcc/shared';
import { AuthProvider } from '../auth/AuthContext';
import { MockAuthAdapter } from '../auth/mockAdapter';
import { emptyDestinationInput } from '../geography/repository';
import { LocaleContext } from '../i18n';
import { destinationErrorCode } from './admin';
import { DestinationsPage } from './DestinationsPage';
import { MockDestinationAdmin } from './mockAdmin';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const flush = () => act(() => new Promise((r) => setTimeout(r, 0)));

/** Valeurs de TEST uniquement (aucune donnée réelle) ; coordonnées dans l'emprise du pays. */
const complete = (o: Partial<DestinationInput> = {}): DestinationInput => ({
  ...emptyDestinationInput(),
  slug: 'destination-de-test',
  regionCode: 'OU',
  categories: ['tourist_site'],
  nameFr: 'Destination de test',
  nameEn: 'Test destination',
  summaryFr: 'Résumé de test.',
  summaryEn: 'Test summary.',
  ...o,
});
const SRC = 'mock-geo-source-1';
const png = (bytes = 10) => new File([new Uint8Array(bytes)], 'photo.png', { type: 'image/png' });

// =========================================================================================
describe('destinations simulées : mêmes refus que le serveur', () => {
  let role: AdminRole | null = 'admin';
  const admin = (seed = false) => new MockDestinationAdmin(() => role, seed);
  beforeEach(() => (role = 'admin'));

  it('création et modification (textes bilingues, sections, journal)', async () => {
    const a = admin();
    const d = await a.create(complete({ sections: { ...emptyDestinationInput().sections, history: { fr: 'Histoire (test).', en: 'History (test).' } } }));
    expect(d).toMatchObject({ status: 'draft', slug: 'destination-de-test', name: { fr: 'Destination de test', en: 'Test destination' } });
    const u = await a.update(d.id, complete({ summaryEn: 'Changed.' }));
    expect(u.summary.en).toBe('Changed.');
    expect(a.audit.at(-1)).toMatchObject({ action: 'destinations.update', details: { fields: expect.arrayContaining(['summary_en', 'history_fr', 'history_en']) } });
    await expect(a.create(complete())).rejects.toThrow('slug_taken');
    await expect(a.create(complete({ slug: 'A B' }))).rejects.toThrow('destination_invalid_slug');
    await expect(a.create(complete({ slug: 'autre', categories: [] }))).rejects.toThrow('destination_invalid_categories');
    await expect(a.create(complete({ slug: 'autre', localityId: 'mock-loc-1', regionCode: 'CE' }))).rejects.toThrow('geo_hierarchy_mismatch');
  });

  it('coordonnées : paire, emprise, source obligatoire', async () => {
    const a = admin();
    await expect(a.create(complete({ latitude: '5.5' }))).rejects.toThrow('destination_invalid_coordinates');
    await expect(a.create(complete({ latitude: '40', longitude: '10' }))).rejects.toThrow('destination_coordinates_out_of_bounds');
    await expect(a.create(complete({ latitude: '5.5', longitude: '10.5' }))).rejects.toThrow('destination_coordinates_unsourced');
    const d = await a.create(complete({ latitude: '5.5', longitude: '10.5', coordinatesSourceId: SRC }));
    expect(d.coordinates).toEqual({ latitude: 5.5, longitude: 10.5 });
  });

  it('publication : bilingue, source, coordonnées vérifiées ; pas de retour au brouillon ; source conservée', async () => {
    const a = admin();
    const d = await a.create(complete({ nameEn: '' }));
    await expect(a.setStatus(d.id, 'published')).rejects.toThrow('destination_incomplete');
    await a.update(d.id, complete());
    await expect(a.setStatus(d.id, 'published')).rejects.toThrow(/destination_coordinates_unverified|destination_unsourced/);
    await a.update(d.id, complete({ latitude: '5.5', longitude: '10.5', coordinatesSourceId: SRC, coordinatesVerified: true }));
    await expect(a.setStatus(d.id, 'published')).rejects.toThrow('destination_unsourced');
    await a.linkSource(d.id, SRC, 'history');
    const p = await a.setStatus(d.id, 'published');
    expect(p.status).toBe('published');
    expect(a.audit.at(-1)).toMatchObject({ details: { from: 'draft', to: 'published' } });
    await expect(a.setStatus(d.id, 'draft' as never)).rejects.toThrow('destination_invalid_status');
    await expect(a.unlinkSource(d.id, SRC, 'history')).rejects.toThrow('destination_unsourced');
    await expect(a.deleteDraft(d.id)).rejects.toThrow('forbidden');
    expect((await a.setStatus(d.id, 'unpublished')).status).toBe('unpublished');
  });

  it('photos : téléversée = brouillon, droits à vérifier, une seule couverture, publiée non supprimable', async () => {
    const a = admin();
    const d = await a.create(complete());
    await expect(a.addPhoto(d.id, d.slug, new File(['x'], 'a.svg', { type: 'image/svg+xml' }))).rejects.toThrow('image_type');
    await expect(a.addPhoto(d.id, d.slug, png(400 * 1024 + 1))).rejects.toThrow('image_too_large');
    const p1 = await a.addPhoto(d.id, d.slug, png());
    expect(p1).toMatchObject({ status: 'draft', rightsVerified: false });
    expect(p1.storagePath).toMatch(/^destinations\/destination-de-test\/[a-z0-9-]+\.png$/);
    await expect(a.setPhotoStatus(p1.id, 'published')).rejects.toThrow('destination_photos_publishable');
    const meta = { altFr: 'Alt', altEn: 'Alt', captionFr: null, captionEn: null, credit: 'Crédit de test', license: 'Licence de test', sourceId: SRC, rightsVerified: true, isCover: true, sortOrder: 0 };
    await a.updatePhoto(p1.id, meta);
    expect((await a.setPhotoStatus(p1.id, 'published')).status).toBe('published');
    await expect(a.updatePhoto(p1.id, { ...meta, rightsVerified: false })).rejects.toThrow('destination_photos_publishable');
    await expect(a.deletePhoto(p1.id)).rejects.toThrow('photo_published');
    const p2 = await a.addPhoto(d.id, d.slug, png());
    await a.updatePhoto(p2.id, { ...meta, rightsVerified: false });
    const photos = (await a.get(d.id)).photos;
    expect(photos.filter((p) => p.isCover).map((p) => p.id)).toEqual([p2.id]);
    const page = await a.search({});
    expect(page.items[0]).toMatchObject({ photo_count: 2, photo_unverified_count: 1 });
    await a.deletePhoto(p2.id);
  });

  it('recherche, filtres et pagination', async () => {
    const a = admin(true);
    for (let n = 0; n < 30; n++) await a.create(complete({ slug: `test-${String(n).padStart(2, '0')}`, regionCode: n < 5 ? 'CE' : 'OU', mainPathStage: n < 3 ? '2' : '' }));
    expect((await a.search({})).total).toBe(32);
    expect((await a.search({ query: 'FICTIVE' })).total).toBe(2);
    expect((await a.search({ query: 'test-07' })).items.map((i) => i.slug)).toEqual(['test-07']);
    expect((await a.search({ region: 'CE' })).total).toBe(5);
    expect((await a.search({ stage: 'any' })).total).toBe(4);
    expect((await a.search({ stage: '2' })).total).toBe(3);
    expect((await a.search({ stage: 'none' })).total).toBe(28);
    expect((await a.search({ locality: 'mock-loc-1' })).total).toBe(0);
    expect((await a.search({ status: 'published' })).total).toBe(0);
    await expect(a.search({ stage: 'x' })).rejects.toThrow('invalid_filter');
    const p2 = await a.search({ limit: 25, offset: 25 });
    expect(p2).toMatchObject({ total: 32, limit: 25, offset: 25 });
    expect(p2.items).toHaveLength(7);
  });

  it('parcours principal : étape et ordre, valeurs contrôlées', async () => {
    const a = admin(true);
    await a.setMainPath('mock-destination-2', 1, 1);
    expect((await a.mainPath()).map((e) => [e.slug, e.main_path_stage, e.sort_order])).toEqual([
      ['destination-fictive-1', 1, 0],
      ['destination-fictive-2', 1, 1],
    ]);
    await expect(a.setMainPath('mock-destination-2', 0, 0)).rejects.toThrow('destination_invalid_stage');
    await expect(a.setMainPath('mock-destination-2', 1, -1)).rejects.toThrow('destination_invalid_sort_order');
    await a.setMainPath('mock-destination-2', null, 0);
    expect(await a.mainPath()).toHaveLength(1);
  });

  it('permissions : modérateur lit seulement ; joueur ou non connecté : aucun accès', async () => {
    const a = admin(true);
    role = 'moderator';
    expect((await a.search({})).total).toBe(2);
    expect((await a.get('mock-destination-1')).destination.slug).toBe('destination-fictive-1');
    await expect(a.create(complete())).rejects.toThrow('forbidden');
    await expect(a.setStatus('mock-destination-1', 'published')).rejects.toThrow('forbidden');
    await expect(a.setMainPath('mock-destination-1', 2, 0)).rejects.toThrow('forbidden');
    await expect(a.addPhoto('mock-destination-1', 'destination-fictive-1', png())).rejects.toThrow('forbidden');
    for (const r of [null] as const) {
      role = r;
      await expect(a.search({})).rejects.toThrow('forbidden');
      await expect(a.mainPath()).rejects.toThrow('forbidden');
    }
    role = 'super_admin';
    await a.deleteDraft('mock-destination-2');
    expect(a.audit.at(-1)).toEqual({ action: 'destinations.delete', id: 'mock-destination-2' });
  });

  it('douze rubriques : enregistrées et relues séparément, une langue n’écrase pas l’autre', async () => {
    const a = admin();
    const sections = Object.fromEntries(DESTINATION_SECTIONS.map((s) => [s, { fr: `FR ${s} (test)`, en: '' }])) as DestinationInput['sections'];
    const d = await a.create(complete({ sections }));
    expect(Object.keys(d.sections)).toHaveLength(12);
    const u = await a.update(d.id, complete({ sections: { ...sections, climate: { fr: 'FR climate (test)', en: 'EN climate (test)' } } }));
    for (const s of DESTINATION_SECTIONS) expect(u.sections[s].fr).toBe(`FR ${s} (test)`);
    expect(u.sections.climate.en).toBe('EN climate (test)');
    expect(u.sections.relief.en).toBeNull();
    expect(a.audit.at(-1)).toMatchObject({ details: { fields: ['climate_en'] } });
  });

  it('carte et parcours : coordonnées obligatoires et contour chargé ; ordinaire : facultatives', async () => {
    const a = admin();
    const ord = await a.create(complete({ slug: 'ordinaire' }));
    await a.linkSource(ord.id, SRC, 'general');
    expect((await a.setStatus(ord.id, 'published')).status).toBe('published');
    await expect(a.setMainPath(ord.id, 1, 0)).rejects.toThrow('destination_map_coordinates_required');
    await expect(a.update(ord.id, complete({ slug: 'ordinaire', onMap: true }))).rejects.toThrow('destination_map_coordinates_required');
    const coords = { latitude: '5.5', longitude: '10.5', coordinatesSourceId: SRC, coordinatesVerified: true };
    const ce = await a.create(complete({ slug: 'sans-contour', regionCode: 'CE', onMap: true, ...coords }));
    await a.linkSource(ce.id, SRC, 'general');
    await expect(a.setStatus(ce.id, 'published')).rejects.toThrow('destination_region_boundary_missing');
    const ou = await a.create(complete({ slug: 'cartographiee', onMap: true, ...coords }));
    await a.linkSource(ou.id, SRC, 'general');
    expect((await a.setStatus(ou.id, 'published')).onMap).toBe(true);
    expect((await a.search({ stage: 'map' })).items.map((i) => i.slug).sort()).toEqual(['cartographiee', 'sans-contour']);
    expect(await a.regionsWithBoundary()).toEqual(['OU']);
    await a.setMainPath(ou.id, 1, 0);
    expect((await a.mainPath()).find((e) => e.id === ou.id)).toMatchObject({ coordinates_verified: true });
  });

  it('codes d’erreur reconnus', () => {
    expect(destinationErrorCode(new Error('photo_published'))).toBe('photo_published');
    expect(destinationErrorCode(new Error('x destination_unsourced y'))).toBe('destination_unsourced');
    expect(destinationErrorCode(new Error('???'))).toBe('unknown');
    expect(destinationErrorCode({ message: 'destination_coordinates_outside_region', code: '23514' })).toBe('destination_coordinates_outside_region');
    expect(destinationErrorCode({ message: 'photo_published', code: '42501' })).toBe('photo_published');
  });
});

// =========================================================================================
describe('page « Destinations »', () => {
  let container: HTMLElement;
  let root: Root;
  beforeEach(() => {
    document.body.innerHTML = '<div id="root"></div>';
    container = document.getElementById('root')!;
    root = createRoot(container);
  });
  afterEach(() => act(() => root.unmount()));

  async function mount(role: AdminRole | null, adapter = new MockAuthAdapter()) {
    await adapter.signIn('admin@example.invalid');
    adapter.setRole(role);
    await act(async () =>
      root.render(
        <LocaleContext.Provider value={{ locale: 'fr', setLocale: () => {} }}>
          <AuthProvider adapter={adapter}>
            <DestinationsPage />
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
  const set = async (el: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement, value: string) => {
    const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')!.set!;
    await act(async () => {
      setter.call(el, value);
      el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
    });
    await flush();
  };
  const toggle = async (el: HTMLInputElement) => click(el);
  const text = () => container.textContent ?? '';

  it('liste : total, lignes, recherche, filtre de région, état vide', async () => {
    await mount('admin');
    expect(text()).toContain('Destinations trouvées : 2');
    expect(container.querySelectorAll('tbody tr')).toHaveLength(2);
    expect(text()).toContain('Destination fictive du mode simulé 1');
    expect(text()).toContain('Site touristique');
    await set(field('Rechercher (nom ou identifiant)'), 'fictive-2');
    await act(async () => (container.querySelector('form[role="search"]') as HTMLFormElement).requestSubmit());
    await flush();
    expect(container.querySelectorAll('tbody tr')).toHaveLength(1);
    await set(field('Région', container.querySelector('.filter-grid')!), 'CE');
    expect(text()).toContain('Destinations trouvées : 0');
    expect(container.querySelector('tbody')).toBeNull();
  });

  it('pagination côté serveur', async () => {
    const adapter = new MockAuthAdapter();
    await adapter.signIn('a@b.invalid');
    for (let n = 0; n < 30; n++) await adapter.destinations.create(complete({ slug: `test-${String(n).padStart(2, '0')}` }));
    await mount('admin', adapter);
    expect(container.querySelectorAll('tbody tr')).toHaveLength(25);
    expect(text()).toContain('1 / 2');
    await click(button('Page suivante'));
    expect(container.querySelectorAll('tbody tr')).toHaveLength(7);
    expect(button('Page suivante').disabled).toBe(true);
  });

  it('modérateur : consultation seule', async () => {
    await mount('moderator');
    expect(text()).toContain('Modérateur : consultation seule');
    expect(buttons('Nouvelle destination')).toHaveLength(0);
    await click(buttons('Ouvrir')[0]!);
    expect(buttons('Enregistrer')).toHaveLength(0);
    expect(buttons('Publier')).toHaveLength(0);
    expect(buttons('Supprimer le brouillon')).toHaveLength(0);
    expect((field('Nom (français)').closest('fieldset') as HTMLFieldSetElement).disabled).toBe(true);
  });

  it('création, sources, publication confirmée ; erreurs claires', async () => {
    const adapter = await mount('admin');
    const confirms: string[] = [];
    window.confirm = (m?: string) => (confirms.push(m ?? ''), true);
    await click(button('Nouvelle destination'));
    await click(button('Enregistrer'));
    expect(container.querySelector('[role="alert"]')).not.toBeNull();
    expect(adapter.destinations.audit).toHaveLength(0);
    await set(field('Nom (français)'), 'Destination de test');
    await set(field('Nom (anglais)'), 'Test destination');
    await set(field('Identifiant (adresse)'), 'destination-de-test');
    await toggle([...container.querySelectorAll('fieldset.checks label')].find((l) => l.textContent === 'Site touristique')!.querySelector('input')!);
    await set(field('Région', container.querySelector('form[aria-label]')!), 'OU');
    await set(field('Résumé (français)'), 'Résumé de test.');
    await set(field('Résumé (anglais)'), 'Test summary.');
    await set(field('Histoire (français)'), 'Histoire (test).');
    await set(field('Latitude'), '5.5');
    await set(field('Longitude'), '10.5');
    await set(field('Source des coordonnées'), SRC);
    await toggle(field('Coordonnées vérifiées par une personne'));
    await click(button('Enregistrer'));
    expect(text()).toContain('Destination enregistrée.');
    expect(text()).toContain('À compléter avant publication :');
    expect(button('Publier').disabled).toBe(true);
    await set(field('Source', container.querySelector('.source-link-row')!), SRC);
    await click(button('Lier la source'));
    expect(button('Publier').disabled).toBe(false);
    await click(button('Publier'));
    expect(confirms.at(-1)).toContain('Publier cette destination ?');
    expect(text()).toContain('Statut modifié.');
    expect(buttons('Dépublier')).toHaveLength(1);
    expect(buttons('Supprimer le brouillon')).toHaveLength(0);
    const saved = (await adapter.destinations.search({ query: 'destination-de-test' })).items[0]!;
    expect(saved).toMatchObject({ status: 'published', source_count: 1, coordinates_verified: true });
    expect((await adapter.destinations.get(saved.id)).destination.sections.history.fr).toBe('Histoire (test).');
  });

  it('photo : en attente puis droits vérifiés et publiée', async () => {
    const adapter = new MockAuthAdapter();
    await mount('admin', adapter);
    await click(buttons('Ouvrir')[0]!);
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    Object.defineProperty(input, 'files', { value: [png()], configurable: true });
    await act(async () => input.dispatchEvent(new Event('change', { bubbles: true })));
    await flush();
    const card = () => container.querySelector('.photo-card')!;
    expect(card().textContent).toContain('Droits en attente de vérification');
    expect(button('Publier la photo').disabled).toBe(true);
    await set(field('Texte alternatif (français)', card()), 'Alt');
    await set(field('Texte alternatif (anglais)', card()), 'Alt');
    await set(field('Crédit photographique', card()), 'Crédit de test');
    await set(field('Licence', card()), 'Licence de test');
    await toggle(field('J’ai vérifié les droits d’utilisation', card()));
    await click(button('Enregistrer la photo'));
    expect(card().textContent).toContain('Droits vérifiés');
    await click(button('Publier la photo'));
    const photos = (await adapter.destinations.get('mock-destination-1')).photos;
    expect(photos[0]).toMatchObject({ status: 'published', rightsVerified: true });
  });

  it('parcours principal : alertes et modification d’étape', async () => {
    const adapter = await mount('admin');
    await click(button('Parcours principal'));
    expect(text()).toContain('Aucune destination publiée à l’étape 1');
    await set(field('Étape', container.querySelector('.path-row')!), '3');
    await click(button('Appliquer'));
    expect(text()).toContain('Étape manquante : 1');
    expect((await adapter.destinations.mainPath())[0]!.main_path_stage).toBe(3);
  });

  it('fiche : douze rubriques FR/EN, navigation, état de remplissage, brouillon enregistrable avec rubriques vides', async () => {
    const adapter = await mount('admin');
    await click(buttons('Ouvrir')[0]!);
    const nav = container.querySelector('nav.section-nav')!;
    expect([...nav.querySelectorAll('a')].map((a) => a.textContent)).toEqual([
      '1. Présentation générale', '2. Histoire', '3. Géographie', '4. Relief', '5. Climat', '6. Nature et environnement',
      '7. Faune et flore', '8. Culture', '9. Langues et traditions', '10. Patrimoine', '11. Tourisme', '12. Lieux et sites remarquables',
    ]);
    expect(container.querySelectorAll('section.rubrique')).toHaveLength(12);
    expect(container.querySelectorAll('section.rubrique textarea')).toHaveLength(26); // 12 × 2 + résumé FR/EN
    await set(field('Relief (français)'), 'Relief de test.');
    expect(field('Relief (anglais)').value).toBe('');
    expect(nav.textContent).toContain('FR seul');
    await set(field('Lieux et sites remarquables (anglais)'), 'Test places.');
    await click(button('Enregistrer'));
    expect(text()).toContain('Destination enregistrée.');
    const d = (await adapter.destinations.get('mock-destination-1')).destination;
    expect(d.sections.relief).toEqual({ fr: 'Relief de test.', en: null });
    expect(d.sections.places).toEqual({ fr: null, en: 'Test places.' });
    expect(d.sections.history).toEqual({ fr: null, en: null });
  });

  it('carte : option, aide et contour manquant signalé ; refus du serveur affiché', async () => {
    const adapter = new MockAuthAdapter();
    await mount('admin', adapter);
    await click(buttons('Ouvrir')[0]!); // destination fictive 1 : étape 1, région OU (contour fictif chargé)
    expect(text()).toContain('Contour de la région chargé');
    expect(text()).toContain('Carte ou parcours : coordonnées obligatoires, sourcées et vérifiées.');
    await set(field('Région', container.querySelector('form[aria-label]')!), 'CE');
    expect(text()).toContain('Contour de cette région non chargé');
    expect(text()).toContain('Le contour de la région n’est pas chargé');
    await toggle(field('Afficher sur la carte interactive'));
    await click(button('Enregistrer'));
    expect((await adapter.destinations.get('mock-destination-1')).destination.onMap).toBe(true);
  });

  it('photo publiée : pas de bouton de suppression ; le refus du serveur est expliqué', async () => {
    const adapter = new MockAuthAdapter();
    await adapter.signIn('a@b.invalid');
    const p = await adapter.destinations.addPhoto('mock-destination-1', 'destination-fictive-1', png());
    await adapter.destinations.updatePhoto(p.id, { altFr: 'A', altEn: 'A', captionFr: null, captionEn: null, credit: 'C', license: 'L', sourceId: null, rightsVerified: true, isCover: false, sortOrder: 0 });
    await adapter.destinations.setPhotoStatus(p.id, 'published');
    await mount('admin', adapter);
    await click(buttons('Ouvrir')[0]!);
    expect(buttons('Supprimer la photo')).toHaveLength(0);
    await expect(adapter.destinations.deletePhoto(p.id)).rejects.toThrow('photo_published');
  });

  it('erreur du serveur affichée sans planter', async () => {
    const adapter = new MockAuthAdapter();
    adapter.destinations.search = async () => {
      throw new Error('forbidden');
    };
    await mount('admin', adapter);
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('Action non autorisée');
  });
});
