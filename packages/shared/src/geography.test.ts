import { describe, expect, it } from 'vitest';
import {
  accessibleDestinations,
  requiresMapCoordinates,
  SOURCE_TOPICS,
  DESTINATION_SECTIONS,
  isPlayableDestination,
  allowedStatusTransitions,
  bilingual,
  destinationPhotoPath,
  inCameroonBbox,
  parseCoordinate,
  publicationIssues,
  suggestSlug,
  validateDestinationInput,
  type DestinationInput,
  type ExplorableDestination,
} from './geography';

const input = (o: Partial<DestinationInput> = {}): DestinationInput => ({
  slug: 'destination-test',
  regionCode: 'CE',
  localityId: '',
  categories: ['tourist_site'],
  nameFr: 'Destination test',
  nameEn: 'Test destination',
  summaryFr: 'Résumé.',
  summaryEn: 'Summary.',
  sections: Object.fromEntries(DESTINATION_SECTIONS.map((s) => [s, { fr: '', en: '' }])) as DestinationInput['sections'],
  latitude: '',
  longitude: '',
  coordinatesSourceId: '',
  coordinatesVerified: false,
  mainPathStage: '',
  sortOrder: 0,
  onMap: false,
  ...o,
});

describe('validation d’une destination (identique au serveur)', () => {
  it('saisie complète : valide ; brouillon dans une seule langue : valide', () => {
    expect(validateDestinationInput(input())).toEqual({});
    expect(validateDestinationInput(input({ nameEn: '', summaryEn: '' }))).toEqual({});
  });

  it('slug, région, catégories', () => {
    for (const slug of ['Majuscule', 'a b', '-x', 'ab', 'é-accent', 'a'.repeat(61)]) {
      expect(validateDestinationInput(input({ slug })).slug).toBe('destination_invalid_slug');
    }
    expect(validateDestinationInput(input({ regionCode: 'ZZ' })).regionCode).toBe('destination_invalid_region');
    for (const categories of [[], ['casino'], ['city', 'city'], ['city', 'monument', 'natural_site', 'cultural_site', 'heritage_site']]) {
      expect(validateDestinationInput(input({ categories })).categories).toBe('destination_invalid_categories');
    }
  });

  it('au moins un nom ; textes trop longs ou avec caractères de contrôle', () => {
    expect(validateDestinationInput(input({ nameFr: ' ', nameEn: '' })).nameFr).toBe('destination_unnamed');
    expect(validateDestinationInput(input({ nameEn: 'x'.repeat(81) })).nameEn).toBe('destination_invalid_text');
    expect(validateDestinationInput(input({ summaryFr: 'a\u0007b' })).summaryFr).toBe('destination_invalid_text');
    const sections = { ...input().sections, history: { fr: 'Ligne 1\nLigne 2', en: 'y'.repeat(5001) } };
    const issues = validateDestinationInput(input({ sections }));
    expect(issues.historyFr).toBeUndefined();
    expect(issues.historyEn).toBe('destination_invalid_text');
  });

  it('coordonnées : paire, format, rectangle du Cameroun, source, « vérifiée » sans valeur', () => {
    expect(validateDestinationInput(input({ latitude: '4,05' })).coordinates).toBe('destination_invalid_coordinates');
    expect(validateDestinationInput(input({ latitude: 'nord', longitude: '9.7' })).coordinates).toBe('destination_invalid_coordinates');
    expect(validateDestinationInput(input({ latitude: '9.7', longitude: '4.05', coordinatesSourceId: 's' })).coordinates).toBe(
      'destination_coordinates_out_of_bounds',
    );
    expect(validateDestinationInput(input({ latitude: '4,05', longitude: '9.7' })).coordinatesSourceId).toBe('destination_coordinates_unsourced');
    expect(validateDestinationInput(input({ latitude: '4,05', longitude: '9.7', coordinatesSourceId: 's' }))).toEqual({});
    expect(validateDestinationInput(input({ coordinatesVerified: true })).coordinates).toBe('destination_invalid_coordinates');
  });

  it('étape du parcours et ordre', () => {
    expect(validateDestinationInput(input({ mainPathStage: '0' })).mainPathStage).toBe('destination_invalid_stage');
    expect(validateDestinationInput(input({ mainPathStage: '1.5' })).mainPathStage).toBe('destination_invalid_stage');
    expect(validateDestinationInput(input({ mainPathStage: '12' }))).toEqual({});
    expect(validateDestinationInput(input({ sortOrder: -1 })).sortOrder).toBe('destination_invalid_sort_order');
  });
});

describe('outils', () => {
  it('parseCoordinate et rectangle', () => {
    expect(parseCoordinate('')).toBeNull();
    expect(parseCoordinate(' 3,86667 ')).toBe(3.86667);
    expect(parseCoordinate('3.123456')).toBeNaN(); // plus de 5 décimales : refusé comme numeric(8,5)
    expect(inCameroonBbox({ latitude: 3.87, longitude: 11.52 })).toBe(true);
    expect(inCameroonBbox({ latitude: 11.52, longitude: 3.87 })).toBe(false);
  });

  it('conditions de publication (mêmes codes que le déclencheur)', () => {
    const d = { name: { fr: 'A', en: 'A' }, summary: { fr: 'B', en: 'B' }, coordinates: null, coordinatesVerified: false };
    expect(publicationIssues(d, 1)).toEqual([]);
    expect(publicationIssues({ ...d, summary: { fr: 'B', en: null } }, 0)).toEqual(['destination_incomplete', 'destination_unsourced']);
    expect(publicationIssues({ ...d, coordinates: { latitude: 4, longitude: 10 } }, 1)).toEqual(['destination_coordinates_unverified']);
  });

  it('transitions : jamais de retour au brouillon', () => {
    expect(allowedStatusTransitions('draft')).toEqual(['published']);
    expect(allowedStatusTransitions('published')).toEqual(['unpublished']);
    expect(allowedStatusTransitions('unpublished')).toEqual(['published']);
  });

  it('bilingue avec repli', () => {
    expect(bilingual({ fr: 'Bonjour', en: null }, 'en')).toBe('Bonjour');
    expect(bilingual({ fr: null, en: null }, 'fr')).toBeNull();
  });

  it('slug proposé et chemin de photo', () => {
    expect(suggestSlug('  Lieu d’Été — Test !  ')).toBe('lieu-d-ete-test');
    expect(destinationPhotoPath('lieu-test', 'image/webp', 'Photo 1')).toBe('destinations/lieu-test/photo1.webp');
    expect(destinationPhotoPath('lieu-test', 'image/gif', 'x')).toBeNull();
    expect(destinationPhotoPath('../x', 'image/png', 'x')).toBeNull();
  });
});

describe('exploration : parcours principal structuré + choix libre', () => {
  // Jouables : cartographiées, coordonnées vérifiées (migration 0010).
  const d = (id: string, stage: number | null, sortOrder = 0): ExplorableDestination => ({
    id, regionCode: 'CE', mainPathStage: stage, sortOrder, onMap: true, coordinatesVerified: true,
  });
  const all = [d('a1', 1), d('a2', 1, 1), d('b1', 2), d('c1', 3), d('libre', null)];
  const done = (id: string) => ({ destinationId: id, discoveredAt: 'x', completedAt: 'y' });
  const ids = (p: Parameters<typeof accessibleDestinations>[1]) => accessibleDestinations(all, p).map((x) => x.id);

  it('au départ : toutes les destinations de l’étape 1 (au choix) + découverte libre', () => {
    expect(ids([])).toEqual(['a1', 'a2', 'libre']);
  });

  it('une destination terminée suffit pour ouvrir l’étape suivante', () => {
    expect(ids([done('a2')])).toEqual(['a1', 'a2', 'b1', 'libre']);
    expect(ids([done('a2'), done('b1')])).toEqual(['a1', 'a2', 'b1', 'c1', 'libre']);
  });

  it('une simple découverte (sans réussite) n’ouvre rien', () => {
    expect(ids([{ destinationId: 'a1', discoveredAt: 'x', completedAt: null }])).toEqual(['a1', 'a2', 'libre']);
  });

  it('non jouables (coordonnées non vérifiées, ou ni carte ni parcours) : jamais proposées', () => {
    const extra = [
      { ...d('sans-coord', 1), coordinatesVerified: false },
      { ...d('fiche-seule', null), onMap: false },
      { ...d('etape-hors-carte', 1), onMap: false },
    ];
    expect(accessibleDestinations([...all, ...extra], []).map((x) => x.id)).toEqual(['a1', 'etape-hors-carte', 'a2', 'libre']);
    expect(isPlayableDestination({ onMap: false, mainPathStage: null, coordinatesVerified: true })).toBe(false);
    expect(isPlayableDestination({ onMap: false, mainPathStage: 2, coordinatesVerified: true })).toBe(true);
  });

  it('parcours terminé : tout reste accessible', () => {
    expect(ids([done('a1'), done('b1'), done('c1')])).toEqual(['a1', 'a2', 'b1', 'c1', 'libre']);
  });
});

describe('douze rubriques et destinations cartographiées (migration 0010)', () => {
  it('douze rubriques, dans l’ordre, chacune utilisable comme sujet de source', () => {
    expect(DESTINATION_SECTIONS).toEqual(['overview', 'history', 'geography', 'relief', 'climate', 'environment', 'wildlife', 'culture', 'languages', 'heritage', 'tourism', 'places']);
    for (const s of DESTINATION_SECTIONS) expect(SOURCE_TOPICS).toContain(s);
    expect(SOURCE_TOPICS[0]).toBe('general');
    expect(SOURCE_TOPICS.at(-1)).toBe('coordinates');
  });

  it('chaque rubrique est contrôlée dans chaque langue, indépendamment', () => {
    const sections = { ...input().sections, relief: { fr: 'x'.repeat(5001), en: '' }, places: { fr: '', en: 'Ok' } };
    expect(validateDestinationInput(input({ sections }))).toEqual({ reliefFr: 'destination_invalid_text' });
  });

  const base = { name: { fr: 'A', en: 'A' }, summary: { fr: 'R', en: 'S' }, coordinates: null, coordinatesVerified: false };
  it('ordinaire : coordonnées facultatives', () => {
    expect(publicationIssues({ ...base, onMap: false, mainPathStage: null }, 1)).toEqual([]);
  });
  it('carte ou parcours : coordonnées sourcées et vérifiées, contour de la région chargé', () => {
    expect(publicationIssues({ ...base, onMap: true, mainPathStage: null }, 1)).toEqual(['destination_map_coordinates_required']);
    expect(publicationIssues({ ...base, onMap: false, mainPathStage: 2 }, 1)).toEqual(['destination_map_coordinates_required']);
    const ok = { ...base, coordinates: { latitude: 5, longitude: 12 }, coordinatesVerified: true, coordinatesSourceId: 's', onMap: true, mainPathStage: null, regionCode: 'CE' as const };
    expect(publicationIssues(ok, 1, ['CE'])).toEqual([]);
    expect(publicationIssues({ ...ok, coordinatesSourceId: null }, 1, ['CE'])).toEqual(['destination_map_coordinates_required']);
    expect(publicationIssues(ok, 1, ['OU'])).toEqual(['destination_region_boundary_missing']);
    expect(requiresMapCoordinates({ onMap: false, mainPathStage: null })).toBe(false);
  });
});
