import type {
  ContentStatus,
  DestinationInput,
  DestinationPage,
  DestinationPhoto,
  DestinationRecord,
  DestinationSearch,
  DestinationUsage,
  MainPathEntry,
  PhotoInput,
  SourceKind,
  SourceTopic,
} from '@jcc/shared';
import { geographyErrorCode, type SourceRecord } from '../geography/repository';

/**
 * Gestion des destinations dans le back-office.
 * Lecture : modérateur et plus (RLS + fonctions admin_* de la migration 0009).
 * Écriture : administrateur et plus, directement sur les tables de S6 ; contraintes,
 * déclencheurs (publication, coordonnées, hiérarchie) et journal d'audit font foi.
 */
export interface DestinationAdmin {
  search(filter: DestinationSearch): Promise<DestinationPage>;
  get(id: string): Promise<DestinationDetail>;
  create(input: DestinationInput): Promise<DestinationRecord>;
  update(id: string, input: DestinationInput): Promise<DestinationRecord>;
  /** Publier, dépublier (jamais de retour au brouillon). */
  setStatus(id: string, status: Exclude<ContentStatus, 'draft'>): Promise<DestinationRecord>;
  /** Brouillon uniquement ; une destination publiée se dépublie. */
  deleteDraft(id: string): Promise<void>;
  mainPath(): Promise<MainPathEntry[]>;
  /** Étape (null = hors parcours) et ordre dans l'étape. */
  setMainPath(id: string, stage: number | null, sortOrder: number): Promise<void>;
  units(): Promise<AdminUnits>;
  /** Régions dont le contour (sourcé) est chargé : condition pour cartographier (migration 0010). */
  regionsWithBoundary(): Promise<string[]>;
  sources(): Promise<SourceRecord[]>;
  createSource(input: { kind: SourceKind; title: string; url: string | null }): Promise<SourceRecord>;
  linkSource(destinationId: string, sourceId: string, topic: SourceTopic): Promise<void>;
  unlinkSource(destinationId: string, sourceId: string, topic: SourceTopic): Promise<void>;
  /** Téléverse une photo et l'associe en BROUILLON, droits non vérifiés. */
  addPhoto(destinationId: string, slug: string, file: File): Promise<DestinationPhoto>;
  updatePhoto(id: string, input: PhotoInput): Promise<DestinationPhoto>;
  setPhotoStatus(id: string, status: Exclude<ContentStatus, 'draft'>): Promise<DestinationPhoto>;
  /** Photo non publiée uniquement (une photo publiée se dépublie). */
  deletePhoto(id: string): Promise<void>;
  visualUrl(path: string | null): Promise<string | null>;
}

export interface DestinationDetail {
  destination: DestinationRecord;
  sources: { sourceId: string; topic: SourceTopic }[];
  photos: DestinationPhoto[];
  usage: DestinationUsage;
}

export interface AdminUnit {
  id: string;
  nameFr: string;
  nameEn: string;
}
export interface AdminUnits {
  departments: (AdminUnit & { regionCode: string })[];
  arrondissements: (AdminUnit & { departmentId: string })[];
  localities: (AdminUnit & { regionCode: string; departmentId: string | null; arrondissementId: string | null })[];
}

const EXTRA_ERRORS = ['destination_not_found', 'invalid_filter', 'image_type', 'image_too_large', 'photo_published', 'destination_photos_one_cover'] as const;
export type DestinationAdminError = ReturnType<typeof geographyErrorCode> | (typeof EXTRA_ERRORS)[number];

/** Codes connus (jamais le message brut à l'écran). */
export function destinationErrorCode(error: unknown): DestinationAdminError {
  const message = String((error as { message?: unknown } | null)?.message ?? error ?? '');
  const extra = EXTRA_ERRORS.find((c) => message.includes(c));
  return extra ?? geographyErrorCode(error);
}

export const PHOTO_COLUMNS = 'id, destination_id, storage_path, alt_fr, alt_en, caption_fr, caption_en, credit, license, source_id, rights_verified, is_cover, status, sort_order';

export type PhotoRow = {
  id: string;
  destination_id: string;
  storage_path: string;
  alt_fr: string | null;
  alt_en: string | null;
  caption_fr: string | null;
  caption_en: string | null;
  credit: string | null;
  license: string | null;
  source_id: string | null;
  rights_verified: boolean;
  is_cover: boolean;
  status: ContentStatus;
  sort_order: number;
};

export const toPhoto = (r: PhotoRow): DestinationPhoto => ({
  id: r.id,
  destinationId: r.destination_id,
  storagePath: r.storage_path,
  altFr: r.alt_fr,
  altEn: r.alt_en,
  captionFr: r.caption_fr,
  captionEn: r.caption_en,
  credit: r.credit,
  license: r.license,
  sourceId: r.source_id,
  rightsVerified: r.rights_verified,
  isCover: r.is_cover,
  status: r.status,
  sortOrder: r.sort_order,
});

const opt = (s: string | null) => (s === null || s.trim() === '' ? null : s.trim());
export const toPhotoWrite = (i: PhotoInput) => ({
  alt_fr: opt(i.altFr),
  alt_en: opt(i.altEn),
  caption_fr: opt(i.captionFr),
  caption_en: opt(i.captionEn),
  credit: opt(i.credit),
  license: opt(i.license),
  source_id: opt(i.sourceId),
  rights_verified: i.rightsVerified,
  is_cover: i.isCover,
  sort_order: i.sortOrder,
});

export const photoToInput = (p: DestinationPhoto): PhotoInput => ({
  altFr: p.altFr,
  altEn: p.altEn,
  captionFr: p.captionFr,
  captionEn: p.captionEn,
  credit: p.credit,
  license: p.license,
  sourceId: p.sourceId,
  rightsVerified: p.rightsVerified,
  isCover: p.isCover,
  sortOrder: p.sortOrder,
});
