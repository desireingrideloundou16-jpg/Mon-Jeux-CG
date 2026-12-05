import type { Boundary } from './content';

/**
 * Projection simple (équirectangulaire corrigée de la latitude moyenne) des contours GeoJSON et
 * des points de destination dans un repère SVG. Suffisant pour une région ou le pays entier ;
 * les coordonnées affichées sont celles de la base, sans aucune transformation de fond.
 */
export interface Projection {
  width: number;
  height: number;
  point(lat: number, lng: number): [number, number];
  path(boundary: Boundary): string;
}

const rings = (b: Boundary): number[][][] => (b.type === 'Polygon' ? b.coordinates : b.coordinates.flat());

export function createProjection(boundaries: Boundary[], points: { lat: number; lng: number }[], width = 1000, pad = 24): Projection | null {
  let minLng = Infinity, maxLng = -Infinity, minLat = Infinity, maxLat = -Infinity;
  const add = (lng: number, lat: number) => {
    minLng = Math.min(minLng, lng);
    maxLng = Math.max(maxLng, lng);
    minLat = Math.min(minLat, lat);
    maxLat = Math.max(maxLat, lat);
  };
  for (const b of boundaries) for (const ring of rings(b)) for (const [lng, lat] of ring) add(lng!, lat!);
  for (const p of points) add(p.lng, p.lat);
  if (!Number.isFinite(minLng)) return null;
  // Marge minimale pour un point isolé.
  const span = Math.max(maxLng - minLng, maxLat - minLat, 0.5);
  const cx = (minLng + maxLng) / 2, cy = (minLat + maxLat) / 2;
  minLng = Math.min(minLng, cx - span / 10); maxLng = Math.max(maxLng, cx + span / 10);
  minLat = Math.min(minLat, cy - span / 10); maxLat = Math.max(maxLat, cy + span / 10);

  const k = Math.cos((cy * Math.PI) / 180);
  const scale = (width - 2 * pad) / ((maxLng - minLng) * k);
  const height = Math.round((maxLat - minLat) * scale + 2 * pad);
  const point = (lat: number, lng: number): [number, number] => [
    Math.round((pad + (lng - minLng) * k * scale) * 10) / 10,
    Math.round((pad + (maxLat - lat) * scale) * 10) / 10,
  ];
  return {
    width,
    height,
    point,
    path: (b) =>
      rings(b)
        .map((ring) => 'M' + ring.map(([lng, lat]) => point(lat!, lng!).join(' ')).join('L') + 'Z')
        .join(''),
  };
}
