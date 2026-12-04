import type { Locale } from './locale';
import { REGION_CODES, type RegionCode } from './regions';

/**
 * Modèle géographique (bloc S6) — contrat partagé jeu / back-office / future landing.
 * Le contrôle qui fait foi est côté serveur (migration 20261204000600_geography.sql :
 * contraintes, déclencheurs et RLS). Ces règles servent au retour immédiat dans les
 * formulaires et DOIVENT rester identiques au SQL.
 *
 * Aucune donnée géographique réelle n'est définie ici : le contenu (départements, localités,
 * destinations, coordonnées) sera saisi depuis le back-office à partir de sources vérifiées.
 */

export const DESTINATION_CATEGORIES = [
  'city',
  'tourist_site',
  'natural_site',
  'monument',
  'historical_site',
  'cultural_site',
  'heritage_site',
] as const;
export type DestinationCategory = (typeof DESTINATION_CATEGORIES)[number];

export const CONTENT_STATUSES = ['draft', 'published', 'unpublished'] as const;
export type ContentStatus = (typeof CONTENT_STATUSES)[number];

export const LOCALITY_KINDS = ['city', 'town', 'village', 'neighbourhood', 'other'] as const;
export type LocalityKind = (typeof LOCALITY_KINDS)[number];

export const SOURCE_KINDS = ['official', 'book', 'article', 'website', 'archive', 'interview', 'other'] as const;
export type SourceKind = (typeof SOURCE_KINDS)[number];

/**
 * Les douze rubriques d'une fiche destination, dans l'ordre de présentation. Chacune a deux
 * colonnes indépendantes (`<rubrique>_fr`, `<rubrique>_en`) ; toutes sont facultatives.
 * history, culture, tourism et environment existent depuis S6 (migration 0006) ; les huit
 * autres viennent de la migration 0010. Le résumé (summary, obligatoire pour publier) fait
 * partie de la présentation générale mais reste un champ à part (600 caractères).
 */
export const DESTINATION_SECTIONS = [
  'overview', // Présentation générale
  'history', // Histoire
  'geography', // Géographie
  'relief', // Relief
  'climate', // Climat
  'environment', // Nature et environnement
  'wildlife', // Faune et flore
  'culture', // Culture
  'languages', // Langues et traditions
  'heritage', // Patrimoine
  'tourism', // Tourisme
  'places', // Lieux et sites remarquables
] as const;
export type DestinationSection = (typeof DESTINATION_SECTIONS)[number];

/** Partie d'une fiche appuyée par une source : générale, une rubrique, ou les coordonnées. */
export const SOURCE_TOPICS = ['general', ...DESTINATION_SECTIONS, 'coordinates'] as const;
export type SourceTopic = (typeof SOURCE_TOPICS)[number];

/**
 * Rectangle englobant du Cameroun (avec marge). Ce n'est PAS un contrôle de frontière :
 * il évite seulement les erreurs grossières (latitude et longitude inversées, signe oublié).
 */
export const CAMEROON_BBOX = { minLat: 1.5, maxLat: 13.2, minLng: 8.3, maxLng: 16.3 } as const;

export const GEO_LIMITS = {
  adminName: 80,
  destinationName: 80,
  summary: 600,
  section: 5000,
  sourceTitle: 300,
  sourceUrl: 500,
  photoAlt: 200,
  photoCaption: 300,
  categoriesMin: 1,
  categoriesMax: 4,
  slugMin: 3,
  slugMax: 60,
  mainPathStageMax: 999,
  sortOrderMax: 9999,
  /** Photos légères pour les appareils modestes (le compartiment accepte 512 Ko). */
  photoBytes: 400 * 1024,
} as const;

export const DESTINATION_SLUG_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;
/** Fichiers du compartiment Storage « destinations », jamais d'URL externe. */
export const DESTINATION_PHOTO_PATTERN = /^destinations\/[a-z0-9-]{3,60}\/[a-z0-9_-]{1,64}\.(webp|jpg|png)$/;
export const DESTINATION_PHOTO_TYPES = { 'image/webp': 'webp', 'image/png': 'png', 'image/jpeg': 'jpg' } as const;
export const SOURCE_URL_PATTERN = /^https:\/\/[^\s<>"]+$/;

/** Texte bilingue (null = non renseigné dans cette langue). */
export interface Bilingual {
  fr: string | null;
  en: string | null;
}

export interface GeoPoint {
  latitude: number;
  longitude: number;
}

/** Destination telle que lue par le back-office (colonnes autorisées par la migration). */
export interface DestinationRecord {
  id: string;
  slug: string;
  regionCode: RegionCode;
  localityId: string | null;
  categories: DestinationCategory[];
  name: Bilingual;
  summary: Bilingual;
  sections: Record<DestinationSection, Bilingual>;
  /** null = coordonnées inconnues (jamais inventées). */
  coordinates: GeoPoint | null;
  coordinatesSourceId: string | null;
  coordinatesVerified: boolean;
  status: ContentStatus;
  publishedAt: string | null;
  /** Étape du parcours principal ; plusieurs destinations par étape = choix libre. null = hors parcours. */
  mainPathStage: number | null;
  sortOrder: number;
  /** Affichée sur la carte interactive (coordonnées obligatoires pour publier). */
  onMap: boolean;
  updatedAt: string;
}

/** Saisie du formulaire du back-office (champs texte bruts). */
export interface DestinationInput {
  slug: string;
  regionCode: string;
  localityId: string;
  categories: string[];
  nameFr: string;
  nameEn: string;
  summaryFr: string;
  summaryEn: string;
  sections: Record<DestinationSection, { fr: string; en: string }>;
  /** Saisies brutes (chaînes vides = pas de coordonnées). */
  latitude: string;
  longitude: string;
  coordinatesSourceId: string;
  coordinatesVerified: boolean;
  mainPathStage: string;
  sortOrder: number;
  /** Affichée sur la carte interactive. */
  onMap: boolean;
}

/** Codes renvoyés par le serveur (contraintes et déclencheurs) et par la pré-validation. */
export type DestinationIssue =
  | 'destination_invalid_slug'
  | 'destination_invalid_region'
  | 'destination_invalid_categories'
  | 'destination_unnamed'
  | 'destination_invalid_text'
  | 'destination_invalid_coordinates'
  | 'destination_coordinates_out_of_bounds'
  | 'destination_coordinates_unsourced'
  | 'destination_invalid_stage'
  | 'destination_invalid_sort_order';

/** Conditions de publication non remplies (mêmes codes que le déclencheur SQL). */
export type PublicationIssue =
  | 'destination_incomplete'
  | 'destination_coordinates_unverified'
  | 'destination_unsourced'
  | 'destination_map_coordinates_required'
  | 'destination_region_boundary_missing'
  | 'destination_coordinates_outside_region';

/**
 * Cartographiée (carte interactive) ou dans le parcours jouable : coordonnées obligatoires,
 * sourcées, vérifiées et dans le contour de la région (migration 0010).
 */
export const requiresMapCoordinates = (d: { onMap: boolean; mainPathStage: number | null }) => d.onMap || d.mainPathStage !== null;

// Caractères de contrôle refusés (hors \n, \r, \t), comme `_text_ok`.
const hasControl = (s: string) => [...s.replace(/[\n\r\t]/g, '')].some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127);
/** Texte facultatif valide : vide, ou non vide après trim, borné et sans contrôle (`_opt_text_ok`). */
export const optionalTextOk = (s: string, max: number) => {
  const v = s.trim();
  return v === '' || ([...v].length <= max && !hasControl(v));
};
const blank = (s: string) => s.trim() === '';

/** Nombre décimal saisi (virgule ou point), ou null si vide ; NaN si illisible. */
export function parseCoordinate(raw: string): number | null {
  const v = raw.trim().replace(',', '.');
  if (v === '') return null;
  return /^-?\d{1,3}(\.\d{1,5})?$/.test(v) ? Number(v) : Number.NaN;
}

export function inCameroonBbox(p: GeoPoint): boolean {
  return p.latitude >= CAMEROON_BBOX.minLat && p.latitude <= CAMEROON_BBOX.maxLat && p.longitude >= CAMEROON_BBOX.minLng && p.longitude <= CAMEROON_BBOX.maxLng;
}

export function isRegionCode(code: string): code is RegionCode {
  return (REGION_CODES as readonly string[]).includes(code);
}

/** Champs invalides du formulaire (codes stables). Objet vide = saisie enregistrable en brouillon. */
export function validateDestinationInput(input: DestinationInput): Partial<Record<string, DestinationIssue>> {
  const issues: Partial<Record<string, DestinationIssue>> = {};
  const slug = input.slug.trim();
  if (!DESTINATION_SLUG_PATTERN.test(slug) || slug.length < GEO_LIMITS.slugMin || slug.length > GEO_LIMITS.slugMax) {
    issues.slug = 'destination_invalid_slug';
  }
  if (!isRegionCode(input.regionCode)) issues.regionCode = 'destination_invalid_region';
  const cats = new Set(input.categories);
  if (
    cats.size !== input.categories.length ||
    cats.size < GEO_LIMITS.categoriesMin ||
    cats.size > GEO_LIMITS.categoriesMax ||
    ![...cats].every((c) => (DESTINATION_CATEGORIES as readonly string[]).includes(c))
  ) {
    issues.categories = 'destination_invalid_categories';
  }
  if (blank(input.nameFr) && blank(input.nameEn)) issues.nameFr = 'destination_unnamed';
  const texts: [string, string, number][] = [
    ['nameFr', input.nameFr, GEO_LIMITS.destinationName],
    ['nameEn', input.nameEn, GEO_LIMITS.destinationName],
    ['summaryFr', input.summaryFr, GEO_LIMITS.summary],
    ['summaryEn', input.summaryEn, GEO_LIMITS.summary],
    ...DESTINATION_SECTIONS.flatMap((s): [string, string, number][] => [
      [`${s}Fr`, input.sections[s].fr, GEO_LIMITS.section],
      [`${s}En`, input.sections[s].en, GEO_LIMITS.section],
    ]),
  ];
  for (const [field, value, max] of texts) if (!optionalTextOk(value, max)) issues[field] ??= 'destination_invalid_text';

  const lat = parseCoordinate(input.latitude);
  const lng = parseCoordinate(input.longitude);
  if ((lat === null) !== (lng === null) || Number.isNaN(lat) || Number.isNaN(lng)) {
    issues.coordinates = 'destination_invalid_coordinates';
  } else if (lat !== null && lng !== null) {
    if (!inCameroonBbox({ latitude: lat, longitude: lng })) issues.coordinates = 'destination_coordinates_out_of_bounds';
    else if (blank(input.coordinatesSourceId)) issues.coordinatesSourceId = 'destination_coordinates_unsourced';
  } else if (input.coordinatesVerified) {
    issues.coordinates = 'destination_invalid_coordinates';
  }
  const stage = input.mainPathStage.trim();
  if (stage !== '' && !(/^\d+$/.test(stage) && Number(stage) >= 1 && Number(stage) <= GEO_LIMITS.mainPathStageMax)) {
    issues.mainPathStage = 'destination_invalid_stage';
  }
  if (!Number.isInteger(input.sortOrder) || input.sortOrder < 0 || input.sortOrder > GEO_LIMITS.sortOrderMax) {
    issues.sortOrder = 'destination_invalid_sort_order';
  }
  return issues;
}

/**
 * Ce qui manque pour publier (mêmes règles que `_destinations_publication` et
 * `_destinations_publication_map`) : noms et résumés dans les deux langues, coordonnées
 * vérifiées si présentes, au moins une source ; si la destination est cartographiée ou dans
 * le parcours : coordonnées sourcées et vérifiées, contour de la région chargé.
 * Le contrôle « dans le contour de la région » est fait par le serveur uniquement.
 * `regionsWithBoundary` : régions dont le contour est chargé (non fourni = non contrôlé ici).
 */
export function publicationIssues(
  d: Pick<DestinationRecord, 'name' | 'summary' | 'coordinates' | 'coordinatesVerified'> &
    Partial<Pick<DestinationRecord, 'onMap' | 'mainPathStage' | 'coordinatesSourceId' | 'regionCode'>>,
  sourceCount: number,
  regionsWithBoundary?: readonly string[],
): PublicationIssue[] {
  const issues: PublicationIssue[] = [];
  if (!d.name.fr || !d.name.en || !d.summary.fr || !d.summary.en) issues.push('destination_incomplete');
  if (d.coordinates && !d.coordinatesVerified) issues.push('destination_coordinates_unverified');
  if (sourceCount < 1) issues.push('destination_unsourced');
  if (requiresMapCoordinates({ onMap: d.onMap ?? false, mainPathStage: d.mainPathStage ?? null })) {
    if (!d.coordinates || !d.coordinatesVerified || (d.coordinatesSourceId !== undefined && !d.coordinatesSourceId)) {
      issues.push('destination_map_coordinates_required');
    }
    if (regionsWithBoundary && d.regionCode && !regionsWithBoundary.includes(d.regionCode)) issues.push('destination_region_boundary_missing');
  }
  return issues;
}

/** Transitions de statut autorisées (jamais de retour au brouillon). */
export function allowedStatusTransitions(from: ContentStatus): ContentStatus[] {
  return from === 'draft' ? ['published'] : from === 'published' ? ['unpublished'] : ['published'];
}

/** Texte dans la langue demandée, avec repli sur l'autre langue. */
export function bilingual(text: Bilingual, locale: Locale): string | null {
  return (locale === 'en' ? text.en ?? text.fr : text.fr ?? text.en) ?? null;
}

/** Slug proposé à partir d'un nom (sans accents ni ponctuation), à relire par l'administrateur. */
export function suggestSlug(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, GEO_LIMITS.slugMax)
    .replace(/-+$/g, '');
}

/** Chemin de stockage d'une nouvelle photo, unique pour éviter les caches périmés. */
export function destinationPhotoPath(slug: string, mimeType: string, unique: string): string | null {
  const ext = DESTINATION_PHOTO_TYPES[mimeType as keyof typeof DESTINATION_PHOTO_TYPES];
  const safeUnique = unique.toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 64);
  if (!ext || !safeUnique) return null;
  const path = `destinations/${slug}/${safeUnique}.${ext}`;
  return DESTINATION_PHOTO_PATTERN.test(path) ? path : null;
}

// ---------------------------------------------------------------------------------------------
// Exploration (préparation, sans carte ni 3D) : parcours principal structuré + choix libre.
// ---------------------------------------------------------------------------------------------

/** Destination publiée, telle que le jeu la verra pour l'exploration. */
export interface ExplorableDestination {
  id: string;
  regionCode: RegionCode;
  mainPathStage: number | null;
  sortOrder: number;
  /** Affichée sur la carte interactive. */
  onMap: boolean;
  /** Coordonnées présentes, sourcées et vérifiées par une personne. */
  coordinatesVerified: boolean;
}

/**
 * Jouable (même règle que `_destination_playable`, migration 0010) : cartographiée ou dans le
 * parcours, avec des coordonnées vérifiées. Les autres destinations publiées restent
 * consultables (fiche) mais ne sont jamais proposées comme destinations jouables.
 */
export const isPlayableDestination = (d: Pick<ExplorableDestination, 'onMap' | 'mainPathStage' | 'coordinatesVerified'>) =>
  d.coordinatesVerified && requiresMapCoordinates(d);

export interface PlayerDestinationState {
  destinationId: string;
  discoveredAt: string;
  completedAt: string | null;
}

/**
 * Destinations accessibles au joueur :
 *  - parcours principal : toutes les destinations de la plus petite étape non terminée
 *    (une étape est terminée dès qu'UNE de ses destinations est terminée : le joueur choisit
 *    librement laquelle) ; les étapes suivantes restent fermées ;
 *  - hors parcours (étape null) : toujours accessibles (découverte libre) ;
 *  - seules les destinations JOUABLES comptent (`isPlayableDestination`, migration 0010).
 * Règle de conception provisoire : le moteur de quiz (S8) et le contenu définiront le seuil
 * exact ; ce calcul pur sera repris côté serveur.
 */
export function accessibleDestinations<T extends ExplorableDestination>(candidates: readonly T[], progress: readonly PlayerDestinationState[]): T[] {
  const all = candidates.filter(isPlayableDestination);
  const completed = new Set(progress.filter((p) => p.completedAt).map((p) => p.destinationId));
  const stages = [...new Set(all.map((d) => d.mainPathStage).filter((s): s is number => s !== null))].sort((a, b) => a - b);
  const currentStage = stages.find((s) => !all.some((d) => d.mainPathStage === s && completed.has(d.id)));
  return all
    .filter((d) => d.mainPathStage === null || (d.mainPathStage !== null && (currentStage === undefined || d.mainPathStage <= currentStage)))
    .sort((a, b) => (a.mainPathStage ?? Infinity) - (b.mainPathStage ?? Infinity) || a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));
}
