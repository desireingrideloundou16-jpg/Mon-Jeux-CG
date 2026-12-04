import {
  DESTINATION_SECTIONS,
  parseCoordinate,
  type ContentStatus,
  type DestinationCategory,
  type DestinationInput,
  type DestinationRecord,
  type DestinationSection,
  type RegionCode,
  type SourceKind,
  type SourceTopic,
} from '@jcc/shared';

/**
 * Accès du back-office au contenu géographique (bloc S6).
 * Les écritures sont des écritures directes sur les tables, autorisées par RLS au rôle
 * « admin » minimum ; contraintes et déclencheurs valident tout côté serveur et chaque
 * écriture est journalisée (audit_logs). Les modérateurs lisent tout, sans écrire.
 * L'écran complet (formulaires, carte de saisie) viendra dans un bloc ultérieur.
 */
export interface GeographyRepository {
  listDestinations(filter?: { regionCode?: RegionCode; status?: ContentStatus }): Promise<DestinationRecord[]>;
  createDestination(input: DestinationInput): Promise<DestinationRecord>;
  updateDestination(id: string, input: DestinationInput): Promise<DestinationRecord>;
  /** Publication / dépublication (le serveur refuse le retour au brouillon et les fiches incomplètes). */
  setDestinationStatus(id: string, status: Exclude<ContentStatus, 'draft'>): Promise<DestinationRecord>;
  /** Suppression d'un brouillon uniquement. */
  deleteDraftDestination(id: string): Promise<void>;
  listSources(): Promise<SourceRecord[]>;
  createSource(input: SourceInput): Promise<SourceRecord>;
  linkSource(destinationId: string, sourceId: string, topic: SourceTopic): Promise<void>;
  unlinkSource(destinationId: string, sourceId: string, topic: SourceTopic): Promise<void>;
  sourcesOf(destinationId: string): Promise<{ sourceId: string; topic: SourceTopic }[]>;
}

export interface SourceRecord {
  id: string;
  kind: SourceKind;
  title: string;
  author: string | null;
  publisher: string | null;
  url: string | null;
  publishedOn: string | null;
  accessedOn: string | null;
}
export type SourceInput = Omit<SourceRecord, 'id'> & { notes: string | null };

/** Codes renvoyés par le serveur (déclencheurs, contraintes, RLS), traduits dans l'interface. */
export const GEOGRAPHY_ERRORS = [
  'forbidden',
  'destination_incomplete',
  'destination_unsourced',
  'destination_coordinates_unverified',
  'destination_map_coordinates_required',
  'destination_region_boundary_missing',
  'destination_coordinates_outside_region',
  'photo_published',
  'destination_invalid_status',
  'geo_hierarchy_mismatch',
  'geo_hierarchy_locked',
  'destinations_coordinates_bbox',
  'destinations_coordinates_sourced',
  'destinations_coordinates_pair',
  'destinations_verified_needs_coordinates',
  'destinations_named',
  'destination_photos_publishable',
  'slug_taken',
  'in_use',
] as const;
export type GeographyError = (typeof GEOGRAPHY_ERRORS)[number] | 'unknown';

/** Retrouve un code connu dans une erreur PostgREST. Jamais le message brut à l'écran. */
export function geographyErrorCode(error: unknown): GeographyError {
  const e = error as { message?: unknown; code?: unknown; details?: unknown } | null;
  const message = `${typeof e?.message === 'string' ? e.message : String(error ?? '')} ${typeof e?.details === 'string' ? e.details : ''}`;
  if (e?.code === '42501' || message.includes('row-level security')) return 'forbidden';
  if (e?.code === '23505' && message.includes('slug')) return 'slug_taken';
  if (e?.code === '23503') return 'in_use';
  const known = [...GEOGRAPHY_ERRORS].sort((a, b) => b.length - a.length).find((c) => message.includes(c));
  return known ?? 'unknown';
}

// --- Correspondance lignes SQL ↔ objets -----------------------------------------------------

/** Colonnes lisibles (droits de colonnes de la migration : jamais created_by / updated_by). */
export const DESTINATION_COLUMNS = [
  'id, slug, region_code, locality_id, categories, name_fr, name_en, summary_fr, summary_en',
  ...DESTINATION_SECTIONS.map((s) => `${s}_fr, ${s}_en`),
  'latitude, longitude, coordinates_source_id, coordinates_verified, status, published_at, main_path_stage, sort_order, on_map, updated_at',
].join(', ');
export const SOURCE_COLUMNS = 'id, kind, title, author, publisher, url, published_on, accessed_on';

export type DestinationRow = {
  id: string;
  slug: string;
  region_code: RegionCode;
  locality_id: string | null;
  categories: DestinationCategory[];
  latitude: number | string | null;
  longitude: number | string | null;
  coordinates_source_id: string | null;
  coordinates_verified: boolean;
  status: ContentStatus;
  published_at: string | null;
  main_path_stage: number | null;
  sort_order: number;
  on_map: boolean;
  updated_at: string;
} & Record<`${'name' | 'summary' | DestinationSection}_${'fr' | 'en'}`, string | null>;

export function toDestination(r: DestinationRow): DestinationRecord {
  const sections = Object.fromEntries(DESTINATION_SECTIONS.map((s) => [s, { fr: r[`${s}_fr`], en: r[`${s}_en`] }])) as DestinationRecord['sections'];
  // numeric est renvoyé en chaîne par PostgREST : conversion explicite.
  const coordinates = r.latitude === null || r.longitude === null ? null : { latitude: Number(r.latitude), longitude: Number(r.longitude) };
  return {
    id: r.id,
    slug: r.slug,
    regionCode: r.region_code,
    localityId: r.locality_id,
    categories: r.categories,
    name: { fr: r.name_fr, en: r.name_en },
    summary: { fr: r.summary_fr, en: r.summary_en },
    sections,
    coordinates,
    coordinatesSourceId: r.coordinates_source_id,
    coordinatesVerified: r.coordinates_verified,
    status: r.status,
    publishedAt: r.published_at,
    mainPathStage: r.main_path_stage,
    sortOrder: r.sort_order,
    onMap: r.on_map ?? false,
    updatedAt: String(r.updated_at),
  };
}

const opt = (s: string) => (s.trim() === '' ? null : s.trim());

/** Valeurs à écrire (le statut, les auteurs et les dates ne viennent jamais du formulaire). */
export function toDestinationWrite(i: DestinationInput) {
  const out: Record<string, unknown> = {
    slug: i.slug.trim(),
    region_code: i.regionCode,
    locality_id: opt(i.localityId),
    categories: [...new Set(i.categories)],
    name_fr: opt(i.nameFr),
    name_en: opt(i.nameEn),
    summary_fr: opt(i.summaryFr),
    summary_en: opt(i.summaryEn),
    latitude: parseCoordinate(i.latitude),
    longitude: parseCoordinate(i.longitude),
    coordinates_source_id: opt(i.coordinatesSourceId),
    coordinates_verified: i.coordinatesVerified,
    main_path_stage: i.mainPathStage.trim() === '' ? null : Number(i.mainPathStage),
    sort_order: i.sortOrder,
    on_map: i.onMap,
  };
  for (const s of DESTINATION_SECTIONS) {
    out[`${s}_fr`] = opt(i.sections[s].fr);
    out[`${s}_en`] = opt(i.sections[s].en);
  }
  return out;
}

export function toDestinationInput(d: DestinationRecord): DestinationInput {
  return {
    slug: d.slug,
    regionCode: d.regionCode,
    localityId: d.localityId ?? '',
    categories: [...d.categories],
    nameFr: d.name.fr ?? '',
    nameEn: d.name.en ?? '',
    summaryFr: d.summary.fr ?? '',
    summaryEn: d.summary.en ?? '',
    sections: Object.fromEntries(DESTINATION_SECTIONS.map((s) => [s, { fr: d.sections[s].fr ?? '', en: d.sections[s].en ?? '' }])) as DestinationInput['sections'],
    latitude: d.coordinates ? String(d.coordinates.latitude) : '',
    longitude: d.coordinates ? String(d.coordinates.longitude) : '',
    coordinatesSourceId: d.coordinatesSourceId ?? '',
    coordinatesVerified: d.coordinatesVerified,
    mainPathStage: d.mainPathStage === null ? '' : String(d.mainPathStage),
    sortOrder: d.sortOrder,
    onMap: d.onMap,
  };
}

export function emptyDestinationInput(): DestinationInput {
  return {
    slug: '',
    regionCode: '',
    localityId: '',
    categories: [],
    nameFr: '',
    nameEn: '',
    summaryFr: '',
    summaryEn: '',
    sections: Object.fromEntries(DESTINATION_SECTIONS.map((s) => [s, { fr: '', en: '' }])) as DestinationInput['sections'],
    latitude: '',
    longitude: '',
    coordinatesSourceId: '',
    coordinatesVerified: false,
    mainPathStage: '',
    sortOrder: 0,
    onMap: false,
  };
}

export type SourceRow = {
  id: string;
  kind: SourceKind;
  title: string;
  author: string | null;
  publisher: string | null;
  url: string | null;
  published_on: string | null;
  accessed_on: string | null;
};
export const toSource = (r: SourceRow): SourceRecord => ({
  id: r.id,
  kind: r.kind,
  title: r.title,
  author: r.author,
  publisher: r.publisher,
  url: r.url,
  publishedOn: r.published_on,
  accessedOn: r.accessed_on,
});
