import type { TestDb } from './db';

/**
 * Données de TEST pour rendre une destination jouable (migration 0010) : coordonnées
 * vérifiées et sourcées, dans le contour de sa région. Le « contour » ci-dessous est le
 * simple rectangle englobant du pays, chargé dans TOUTES les régions : ce n'est PAS une
 * frontière réelle, uniquement un support de test.
 */
export const TEST_BOUNDARY = {
  type: 'Polygon',
  coordinates: [[[8.3, 1.5], [16.3, 1.5], [16.3, 13.2], [8.3, 13.2], [8.3, 1.5]]],
} as const;
/** Point de test situé dans TEST_BOUNDARY (aucune signification géographique). */
export const TEST_POINT = { latitude: 5, longitude: 12 } as const;

/** Charge TEST_BOUNDARY dans toutes les régions (opération d'administration, hors RLS). */
export async function loadTestBoundaries(t: TestDb, sourceId: string, codes?: string[]) {
  await t.db.query(
    'update public.regions set boundary_geojson = $1::jsonb, boundary_source_id = $2 where $3::text[] is null or code = any ($3::text[])',
    [JSON.stringify(TEST_BOUNDARY), sourceId, codes ?? null],
  );
}
