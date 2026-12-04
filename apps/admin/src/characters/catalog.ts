import type { CharacterInput, CharacterRecord, CharacterStatus } from '@jcc/shared';

/**
 * Gestion du catalogue des personnages depuis le back-office.
 * Toutes les écritures passent par les fonctions SQL `admin_*` (rôle « admin » minimum,
 * journalisées) ; l'interface ne fait que pré-valider et afficher.
 */
export interface CharacterCatalog {
  /** Tout le catalogue (brouillons compris) : lecture réservée aux membres du back-office par RLS. */
  list(): Promise<CharacterRecord[]>;
  create(input: CharacterInput): Promise<CharacterRecord>;
  update(input: CharacterInput): Promise<CharacterRecord>;
  setStatus(key: string, status: Exclude<CharacterStatus, 'draft'>): Promise<CharacterRecord>;
  /** Envoie un portrait et renvoie son chemin de stockage (à enregistrer ensuite avec `update`/`create`). */
  uploadImage(key: string, file: File): Promise<string>;
  /** Adresse publique d'un visuel, pour l'aperçu. */
  visualUrl(path: string | null): string | null;
}

/** Codes renvoyés par le serveur, traduits dans l'interface. */
export const CATALOG_ERRORS = [
  'forbidden',
  'avatar_invalid_key',
  'avatar_key_taken',
  'avatar_invalid_name',
  'avatar_invalid_description',
  'avatar_invalid_presentation',
  'avatar_invalid_image',
  'avatar_invalid_model',
  'avatar_invalid_sort_order',
  'avatar_invalid_status',
  'avatar_not_found',
  'avatar_incomplete',
  'avatar_last_active_starter',
  'image_too_large',
  'image_type',
] as const;
export type CatalogError = (typeof CATALOG_ERRORS)[number] | 'unknown';

/** Retrouve un code connu dans une erreur (PostgREST, Storage ou locale). Jamais le message brut. */
export function catalogErrorCode(error: unknown): CatalogError {
  const raw = (error as { message?: unknown } | null)?.message;
  const message = typeof raw === 'string' ? raw : String(error ?? '');
  // Les codes les plus longs d'abord (« avatar_invalid_status » avant « avatar_invalid… »).
  const known = [...CATALOG_ERRORS].sort((a, b) => b.length - a.length).find((c) => message.includes(c));
  return known ?? 'unknown';
}

interface Row {
  key: string;
  status: CharacterStatus;
  is_starter: boolean;
  name_fr: string | null;
  name_en: string | null;
  description_fr: string | null;
  description_en: string | null;
  presentation: CharacterRecord['presentation'];
  image_path: string | null;
  model_path: string | null;
  sort_order: number;
  updated_at: string;
}

export const CHARACTER_COLUMNS =
  'key, status, is_starter, name_fr, name_en, description_fr, description_en, presentation, image_path, model_path, sort_order, updated_at';

export const toRecord = (r: Row): CharacterRecord => ({
  key: r.key,
  status: r.status,
  isStarter: r.is_starter,
  nameFr: r.name_fr,
  nameEn: r.name_en,
  descriptionFr: r.description_fr,
  descriptionEn: r.description_en,
  presentation: r.presentation,
  imagePath: r.image_path,
  modelPath: r.model_path,
  sortOrder: r.sort_order,
  updatedAt: String(r.updated_at),
});

/** Paramètres des fonctions admin_create_avatar / admin_update_avatar. */
export const toParams = (i: CharacterInput) => ({
  p_key: i.key.trim().toLowerCase(),
  p_name_fr: i.nameFr,
  p_name_en: i.nameEn,
  p_description_fr: i.descriptionFr,
  p_description_en: i.descriptionEn,
  p_presentation: i.presentation || null,
  p_image_path: i.imagePath || null,
  p_model_path: i.modelPath || null,
  p_is_starter: i.isStarter,
  p_sort_order: i.sortOrder,
});

export const toInput = (c: CharacterRecord): CharacterInput => ({
  key: c.key,
  nameFr: c.nameFr ?? '',
  nameEn: c.nameEn ?? '',
  descriptionFr: c.descriptionFr ?? '',
  descriptionEn: c.descriptionEn ?? '',
  presentation: c.presentation ?? '',
  imagePath: c.imagePath ?? '',
  modelPath: c.modelPath ?? '',
  isStarter: c.isStarter,
  sortOrder: c.sortOrder,
});

export const emptyInput = (): CharacterInput => ({
  key: '',
  nameFr: '',
  nameEn: '',
  descriptionFr: '',
  descriptionEn: '',
  presentation: '',
  imagePath: '',
  modelPath: '',
  isStarter: true,
  sortOrder: 0,
});
