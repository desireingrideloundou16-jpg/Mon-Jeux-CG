import type { ContentStatus, DestinationCategory } from './geography';

/**
 * Gestion des destinations dans le back-office — contrat avec les fonctions de lecture de la
 * migration 20261204000900_destinations_admin.sql. Les écritures restent celles de S6 (RLS,
 * contraintes, déclencheurs, journal). Ce module ne fait que préparer et pré-contrôler.
 */

export interface DestinationListItem {
  id: string;
  slug: string;
  region_code: string;
  locality_id: string | null;
  locality_name_fr: string | null;
  locality_name_en: string | null;
  department_id: string | null;
  arrondissement_id: string | null;
  categories: DestinationCategory[];
  name_fr: string | null;
  name_en: string | null;
  status: ContentStatus;
  main_path_stage: number | null;
  sort_order: number;
  /** Affichée sur la carte interactive (migration 0010). */
  on_map: boolean;
  has_coordinates: boolean;
  coordinates_verified: boolean;
  source_count: number;
  photo_count: number;
  photo_unverified_count: number;
  created_at: string;
  updated_at: string;
  published_at: string | null;
}

/** Étape : 'none' = hors parcours, 'any' = dans le parcours, 'map' = sur la carte, sinon un numéro. */
export interface DestinationSearch {
  query?: string;
  region?: string;
  department?: string;
  arrondissement?: string;
  locality?: string;
  category?: DestinationCategory;
  status?: ContentStatus;
  stage?: string;
  limit?: number;
  offset?: number;
}

export interface DestinationPage {
  total: number;
  limit: number;
  offset: number;
  items: DestinationListItem[];
}

export interface DestinationUsage {
  questions: number;
  published_questions: number;
  discoveries: number;
  completions: number;
  attempts: number;
}

export interface MainPathEntry {
  id: string;
  slug: string;
  region_code: string;
  name_fr: string | null;
  name_en: string | null;
  status: ContentStatus;
  main_path_stage: number;
  sort_order: number;
  /** Coordonnées présentes, sourcées et vérifiées (obligatoires pour publier dans le parcours). */
  coordinates_verified: boolean;
}

// --- Parcours principal --------------------------------------------------------------------

export type MainPathIssue =
  | { kind: 'missing_stage'; stage: number }
  | { kind: 'no_published'; stage: number }
  | { kind: 'same_order'; stage: number; sortOrder: number }
  | { kind: 'coordinates_unverified'; stage: number; slug: string };

/**
 * Cohérence du parcours principal (alertes, jamais bloquantes) :
 *  - étape manquante (1, 2, 4 → l'étape 3 n'existe pas) ;
 *  - étape sans destination publiée (le joueur n'y verrait aucune destination) ;
 *  - même ordre pour deux destinations d'une étape (affichage ambigu) ;
 *  - destination sans coordonnées vérifiées (ni publiable dans le parcours ni jouable).
 * Plusieurs destinations par étape sont NORMALES : le joueur choisit librement parmi elles.
 */
export function mainPathIssues(
  entries: readonly (Pick<MainPathEntry, 'main_path_stage' | 'sort_order' | 'status'> & Partial<Pick<MainPathEntry, 'slug' | 'coordinates_verified'>>)[],
): MainPathIssue[] {
  const issues: MainPathIssue[] = [];
  const stages = [...new Set(entries.map((e) => e.main_path_stage))].sort((a, b) => a - b);
  const max = stages.at(-1) ?? 0;
  for (let s = 1; s <= max; s++) if (!stages.includes(s)) issues.push({ kind: 'missing_stage', stage: s });
  for (const s of stages) {
    const inStage = entries.filter((e) => e.main_path_stage === s);
    if (!inStage.some((e) => e.status === 'published')) issues.push({ kind: 'no_published', stage: s });
    const seen = new Set<number>();
    for (const e of inStage) {
      if (seen.has(e.sort_order)) {
        if (!issues.some((i) => i.kind === 'same_order' && i.stage === s && i.sortOrder === e.sort_order)) {
          issues.push({ kind: 'same_order', stage: s, sortOrder: e.sort_order });
        }
      }
      seen.add(e.sort_order);
    }
    for (const e of inStage) if (e.coordinates_verified === false) issues.push({ kind: 'coordinates_unverified', stage: s, slug: e.slug ?? '' });
  }
  return issues;
}

/** Regroupe le parcours par étape (ordre croissant), destinations triées par ordre puis identifiant. */
export function groupMainPath<T extends Pick<MainPathEntry, 'main_path_stage' | 'sort_order' | 'slug'>>(entries: readonly T[]): { stage: number; items: T[] }[] {
  const stages = [...new Set(entries.map((e) => e.main_path_stage))].sort((a, b) => a - b);
  return stages.map((stage) => ({
    stage,
    items: entries.filter((e) => e.main_path_stage === stage).sort((a, b) => a.sort_order - b.sort_order || a.slug.localeCompare(b.slug)),
  }));
}

// --- Photographies -------------------------------------------------------------------------

export interface DestinationPhoto {
  id: string;
  destinationId: string;
  storagePath: string;
  altFr: string | null;
  altEn: string | null;
  captionFr: string | null;
  captionEn: string | null;
  credit: string | null;
  license: string | null;
  sourceId: string | null;
  rightsVerified: boolean;
  isCover: boolean;
  status: ContentStatus;
  sortOrder: number;
}

export type PhotoInput = Pick<
  DestinationPhoto,
  'altFr' | 'altEn' | 'captionFr' | 'captionEn' | 'credit' | 'license' | 'sourceId' | 'rightsVerified' | 'isCover' | 'sortOrder'
>;

export type PhotoIssue = 'photo_rights_unverified' | 'photo_alt_missing' | 'photo_credit_missing' | 'photo_license_missing';

/**
 * Ce qui empêche de publier une photo (mêmes règles que la contrainte
 * `destination_photos_publishable`). Une photo téléversée n'est JAMAIS publiable d'office.
 */
export function photoPublicationIssues(p: Pick<DestinationPhoto, 'altFr' | 'altEn' | 'credit' | 'license' | 'rightsVerified'>): PhotoIssue[] {
  const has = (s: string | null) => !!s && s.trim() !== '';
  const issues: PhotoIssue[] = [];
  if (!p.rightsVerified) issues.push('photo_rights_unverified');
  if (!has(p.altFr) || !has(p.altEn)) issues.push('photo_alt_missing');
  if (!has(p.credit)) issues.push('photo_credit_missing');
  if (!has(p.license)) issues.push('photo_license_missing');
  return issues;
}
