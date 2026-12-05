import type { SupabaseClient } from '@supabase/supabase-js';
import {
  DESTINATION_SECTIONS,
  type Bilingual,
  type ContentStatus,
  type DestinationSection,
  type ExplorableDestination,
  type PlayerDestinationState,
  type RegionCode,
} from '@jcc/shared';

/**
 * Contenu lu par le jeu : régions (contours), destinations PUBLIÉES et progression du joueur.
 * Les droits sont ceux de la base (RLS + droits de colonnes) : un joueur ne lit que les
 * destinations publiées ; rien ici ne contourne les règles de publication.
 */

/** Géométrie GeoJSON d'un contour de région (Polygon ou MultiPolygon). */
export type Boundary = { type: 'Polygon'; coordinates: number[][][] } | { type: 'MultiPolygon'; coordinates: number[][][][] };

export interface MapRegion {
  code: RegionCode;
  name: Bilingual;
  boundary: Boundary | null;
}

export interface GameDestination extends ExplorableDestination {
  slug: string;
  name: Bilingual;
  summary: Bilingual;
  sections: Partial<Record<DestinationSection, Bilingual>>;
  latitude: number | null;
  longitude: number | null;
  status: ContentStatus;
  /**
   * Aperçu éditorial (backend local de développement uniquement) : fiche NON publiée montrée
   * pour relecture, jamais jouable.
   */
  editorialPreview: boolean;
}

export interface ContentApi {
  regions(): Promise<MapRegion[]>;
  /** Destinations visibles par le joueur (publiées). */
  destinations(): Promise<GameDestination[]>;
  /** Progression du joueur connecté (vide si non connecté). */
  progress(): Promise<PlayerDestinationState[]>;
  /** Enregistre la découverte d'une destination (fonction serveur ; joueur connecté). */
  discover(destinationId: string): Promise<void>;
  /** Backend local uniquement : fiches en préparation (brouillons), en lecture seule. */
  editorialPreview?(): Promise<GameDestination[]>;
}

export const DESTINATION_COLUMNS = [
  'id', 'slug', 'region_code', 'name_fr', 'name_en', 'summary_fr', 'summary_en',
  ...DESTINATION_SECTIONS.flatMap((s) => [`${s}_fr`, `${s}_en`]),
  'latitude', 'longitude', 'coordinates_verified', 'status', 'main_path_stage', 'sort_order', 'on_map',
].join(', ');

export type DestinationRow = Record<string, unknown>;

const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v : null);
const num = (v: unknown) => (v === null || v === undefined || v === '' ? null : Number(v));

export function toGameDestination(r: DestinationRow, editorialPreview = false): GameDestination {
  const sections: Partial<Record<DestinationSection, Bilingual>> = {};
  for (const s of DESTINATION_SECTIONS) {
    const fr = text(r[`${s}_fr`]);
    const en = text(r[`${s}_en`]);
    if (fr || en) sections[s] = { fr, en };
  }
  return {
    id: String(r.id),
    slug: String(r.slug),
    regionCode: r.region_code as RegionCode,
    name: { fr: text(r.name_fr), en: text(r.name_en) },
    summary: { fr: text(r.summary_fr), en: text(r.summary_en) },
    sections,
    latitude: num(r.latitude),
    longitude: num(r.longitude),
    coordinatesVerified: r.coordinates_verified === true,
    status: r.status as ContentStatus,
    mainPathStage: num(r.main_path_stage),
    sortOrder: num(r.sort_order) ?? 0,
    onMap: r.on_map === true,
    editorialPreview,
  };
}

export function toMapRegion(r: DestinationRow): MapRegion {
  return {
    code: r.code as RegionCode,
    name: { fr: text(r.name_fr), en: text(r.name_en) },
    boundary: (typeof r.boundary_geojson === 'string' ? JSON.parse(r.boundary_geojson) : r.boundary_geojson) as Boundary | null,
  };
}

export const toProgress = (r: DestinationRow): PlayerDestinationState => ({
  destinationId: String(r.destination_id),
  discoveredAt: String(r.discovered_at),
  completedAt: r.completed_at ? String(r.completed_at) : null,
});

/** Lecture réelle via Supabase (mêmes colonnes, mêmes droits). */
export class SupabaseContentApi implements ContentApi {
  constructor(private readonly client: SupabaseClient) {}

  async regions() {
    const { data, error } = await this.client.from('regions').select('code, name_fr, name_en, boundary_geojson').order('code');
    if (error) throw error;
    return (data ?? []).map(toMapRegion);
  }
  async destinations() {
    const { data, error } = await this.client.from('destinations').select(DESTINATION_COLUMNS).eq('status', 'published');
    if (error) throw error;
    return ((data ?? []) as unknown as DestinationRow[]).map((r) => toGameDestination(r));
  }
  /**
   * Aperçu éditorial : destinations NON publiées, lisibles seulement par l'équipe éditoriale
   * (RLS destinations_read : modérateur et plus). Pour un joueur, la base renvoie une liste vide.
   * Jamais jouables : le moteur de quiz refuse toute destination non publiée.
   */
  async editorialPreview() {
    const { data: auth } = await this.client.auth.getUser();
    if (!auth.user) return [];
    const { data, error } = await this.client.from('destinations').select(DESTINATION_COLUMNS).neq('status', 'published');
    if (error) throw error;
    return ((data ?? []) as unknown as DestinationRow[]).map((r) => toGameDestination(r, true));
  }
  async progress() {
    const { data: auth } = await this.client.auth.getUser();
    if (!auth.user) return [];
    const { data, error } = await this.client.from('player_destination_progress').select('destination_id, discovered_at, completed_at');
    if (error) throw error;
    return (data ?? []).map(toProgress);
  }
  async discover(destinationId: string) {
    const { error } = await this.client.rpc('record_destination_discovery', { p_destination_id: destinationId });
    if (error) throw error;
  }
}
