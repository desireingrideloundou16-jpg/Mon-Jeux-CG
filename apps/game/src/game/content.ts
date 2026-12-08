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
import { mediaLinks } from './media';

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

/** Photo PUBLIÉE d'une destination (droits vérifiés par une personne, migration 0006). */
export interface GamePhoto {
  url: string;
  alt: Bilingual;
  caption: Bilingual;
  credit: string | null;
  license: string | null;
  isCover: boolean;
}
/** Source citée par une destination publiée (titre, éditeur, adresse https). */
export interface GameSource {
  title: string;
  publisher: string | null;
  url: string | null;
}
export interface DestinationExtras {
  photos: GamePhoto[];
  sources: GameSource[];
}

export interface ContentApi {
  regions(): Promise<MapRegion[]>;
  /** Destinations visibles par le joueur (publiées). */
  destinations(): Promise<GameDestination[]>;
  /** Progression du joueur connecté (vide si non connecté). */
  progress(): Promise<PlayerDestinationState[]>;
  /** Enregistre la découverte d'une destination (fonction serveur ; joueur connecté). */
  discover(destinationId: string): Promise<void>;
  /** Équipe éditoriale : fiches en préparation (brouillons), en lecture seule. */
  editorialPreview?(): Promise<GameDestination[]>;
  /** Photos publiées et sources d'une destination (chargées à l'ouverture de la fiche). */
  extras?(destinationId: string): Promise<DestinationExtras>;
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
  /** Régions et contours : données de référence statiques, chargées une fois par session. */
  private regionsCache: Promise<MapRegion[]> | null = null;

  regions() {
    this.regionsCache ??= (async () => {
      const { data, error } = await this.client.from('regions').select('code, name_fr, name_en, boundary_geojson').order('code');
      if (error) throw error;
      return (data ?? []).map(toMapRegion);
    })().catch((e) => {
      this.regionsCache = null; // échec : nouvelle tentative possible (bouton Réessayer)
      throw e;
    });
    return this.regionsCache;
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
    // Simple test de connexion (session locale, sans aller-retour) : la RLS filtre côté serveur.
    const { data: auth } = await this.client.auth.getSession();
    if (!auth.session) return [];
    const { data, error } = await this.client.from('destinations').select(DESTINATION_COLUMNS).neq('status', 'published');
    if (error) throw error;
    return ((data ?? []) as unknown as DestinationRow[]).map((r) => toGameDestination(r, true));
  }
  async progress() {
    // Simple test de connexion (session locale, sans aller-retour) : la RLS filtre côté serveur.
    const { data: auth } = await this.client.auth.getSession();
    if (!auth.session) return [];
    const { data, error } = await this.client.from('player_destination_progress').select('destination_id, discovered_at, completed_at');
    if (error) throw error;
    return (data ?? []).map(toProgress);
  }
  async extras(destinationId: string): Promise<DestinationExtras> {
    const [p, ds] = await Promise.all([
      // Publiées seulement, même pour l'équipe éditoriale : une photo sans droits vérifiés n'est jamais montrée.
      this.client
        .from('destination_photos')
        .select('storage_path, alt_fr, alt_en, caption_fr, caption_en, credit, license, is_cover, sort_order')
        .eq('destination_id', destinationId)
        .eq('status', 'published')
        .order('sort_order'),
      this.client.from('destination_sources').select('source_id').eq('destination_id', destinationId),
    ]);
    if (p.error) throw p.error;
    if (ds.error) throw ds.error;
    const rows = p.data as DestinationRow[];
    // Compartiment privé (0027) : liens temporaires signés seulement pour les photos publiées et autorisées.
    const urls = await mediaLinks(this.client).urls(rows.map((r) => String(r.storage_path))).catch(() => rows.map(() => null));
    const photos = rows
      .map((r, i) => ({
        url: urls[i] ?? '',
        alt: { fr: text(r.alt_fr), en: text(r.alt_en) },
        caption: { fr: text(r.caption_fr), en: text(r.caption_en) },
        credit: text(r.credit),
        license: text(r.license),
        isCover: r.is_cover === true,
      }))
      .filter((ph) => ph.url !== '')
      .sort((a, b) => Number(b.isCover) - Number(a.isCover));
    const ids = [...new Set((ds.data as DestinationRow[]).map((r) => String(r.source_id)))];
    let sources: GameSource[] = [];
    if (ids.length) {
      const s = await this.client.from('content_sources').select('id, title, publisher, url').in('id', ids).order('title');
      if (s.error) throw s.error;
      sources = (s.data as DestinationRow[]).map((r) => ({ title: String(r.title), publisher: text(r.publisher), url: text(r.url) }));
    }
    return { photos, sources };
  }
  async discover(destinationId: string) {
    const { error } = await this.client.rpc('record_destination_discovery', { p_destination_id: destinationId });
    if (error) throw error;
  }
}

/** Photographie mise en avant (accueil, chargement, album, événements, régions) : droits vérifiés côté serveur. */
export interface FeaturedPhoto {
  url: string;
  alt: Bilingual;
  caption: Bilingual;
  credit: string;
  license: string;
  destination: { slug: string; name: Bilingual; regionCode: RegionCode };
  source: { title: string; url: string | null } | null;
}
export type FeaturedSlot = 'home' | 'loading' | 'album' | 'event' | `region_${RegionCode}`;

/** Lit un emplacement via la fonction serveur featured_photos (n'expose que des photos publiables). */
export async function fetchFeaturedPhotos(client: SupabaseClient, slot: FeaturedSlot): Promise<FeaturedPhoto[]> {
  const { data, error } = await client.rpc('featured_photos', { p_slot: slot });
  if (error) throw error;
  const rows = (data ?? []) as Record<string, any>[];
  const urls = await mediaLinks(client).urls(rows.map((r) => String(r.path))).catch(() => rows.map(() => null));
  return rows.map((r, i) => ({
    url: urls[i] ?? '',
    alt: { fr: r.alt_fr, en: r.alt_en },
    caption: { fr: r.caption_fr ?? null, en: r.caption_en ?? null },
    credit: r.credit,
    license: r.license,
    destination: { slug: r.destination.slug, name: { fr: r.destination.name_fr, en: r.destination.name_en }, regionCode: r.destination.region },
    source: r.source ? { title: r.source.title, url: r.source.url ?? null } : null,
  })).filter((p) => p.url !== '');
}
