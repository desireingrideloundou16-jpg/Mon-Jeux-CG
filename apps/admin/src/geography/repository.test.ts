import { describe, expect, it } from 'vitest';
import { emptyDestinationInput, geographyErrorCode, toDestination, toDestinationInput, toDestinationWrite, type DestinationRow } from './repository';

const row: DestinationRow = {
  id: 'd1',
  slug: 'destination-test',
  region_code: 'CE',
  locality_id: null,
  categories: ['monument'],
  name_fr: 'Destination test',
  name_en: 'Test destination',
  summary_fr: 'Résumé',
  summary_en: 'Summary',
  history_fr: 'Histoire',
  history_en: null,
  culture_fr: null,
  culture_en: null,
  tourism_fr: null,
  tourism_en: null,
  environment_fr: null,
  environment_en: null,
  overview_fr: 'Présentation',
  overview_en: 'Overview',
  geography_fr: null,
  geography_en: null,
  relief_fr: null,
  relief_en: 'Relief',
  climate_fr: null,
  climate_en: null,
  wildlife_fr: null,
  wildlife_en: null,
  languages_fr: 'Langues',
  languages_en: null,
  heritage_fr: null,
  heritage_en: null,
  places_fr: null,
  places_en: 'Places',
  latitude: '3.86667',
  longitude: '11.51667',
  coordinates_source_id: 's1',
  coordinates_verified: true,
  status: 'draft',
  published_at: null,
  main_path_stage: 2,
  sort_order: 5,
  on_map: true,
  updated_at: '2026-12-04T00:00:00Z',
};

describe('correspondance back-office ↔ base', () => {
  it('ligne → objet (coordonnées numeric en chaîne converties) → formulaire → écriture : aller-retour fidèle', () => {
    const d = toDestination(row);
    expect(d.coordinates).toEqual({ latitude: 3.86667, longitude: 11.51667 });
    expect(d.sections.history).toEqual({ fr: 'Histoire', en: null });
    expect(d.sections.relief).toEqual({ fr: null, en: 'Relief' });
    expect(d.onMap).toBe(true);
    expect(Object.keys(d.sections)).toHaveLength(12);
    const write = toDestinationWrite(toDestinationInput(d));
    for (const [k, v] of Object.entries(write)) {
      const expected = k === 'latitude' || k === 'longitude' ? Number(row[k as keyof DestinationRow]) : row[k as keyof DestinationRow];
      expect([k, v]).toEqual([k, expected]);
    }
  });

  it('l’écriture ne contient ni statut, ni auteur, ni date (fixés par le serveur)', () => {
    const write = toDestinationWrite(emptyDestinationInput());
    for (const k of ['status', 'published_at', 'created_by', 'updated_by', 'created_at', 'updated_at', 'id']) expect(write).not.toHaveProperty(k);
    expect(write).toMatchObject({ latitude: null, longitude: null, main_path_stage: null, name_fr: null });
  });

  it('pas de coordonnées : null, jamais 0', () => {
    expect(toDestination({ ...row, latitude: null, longitude: null }).coordinates).toBeNull();
  });
});

describe('codes d’erreur (jamais le message brut)', () => {
  it.each([
    [{ message: 'destination_incomplete', code: '23514' }, 'destination_incomplete'],
    [{ message: 'new row violates row-level security policy for table "destinations"', code: '42501' }, 'forbidden'],
    [{ message: 'duplicate key value violates unique constraint "destinations_slug_key"', code: '23505' }, 'slug_taken'],
    [{ message: 'update or delete on table "content_sources" violates foreign key constraint', code: '23503' }, 'in_use'],
    [{ message: 'new row for relation "destinations" violates check constraint "destinations_coordinates_bbox"', code: '23514' }, 'destinations_coordinates_bbox'],
    [{ message: 'Failed to fetch' }, 'unknown'],
    [null, 'unknown'],
  ])('%o → %s', (error, code) => {
    expect(geographyErrorCode(error)).toBe(code);
  });
});
