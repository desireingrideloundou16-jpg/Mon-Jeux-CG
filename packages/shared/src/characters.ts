import type { Locale } from './locale';

/**
 * Catalogue des personnages de départ (§19.3, §19.4) — contrat partagé jeu / back-office.
 * Le contrôle qui fait foi est côté serveur (migration 20261204000500_starter_characters.sql :
 * contraintes de table et fonctions admin_*). Ces règles servent au retour immédiat et
 * DOIVENT rester identiques à `_avatar_validate`.
 */
export const CHARACTER_STATUSES = ['draft', 'active', 'inactive'] as const;
export type CharacterStatus = (typeof CHARACTER_STATUSES)[number];

/** Présentation facultative ; servira aussi à la compatibilité des futures tenues. */
export const CHARACTER_PRESENTATIONS = ['feminine', 'masculine', 'neutral'] as const;
export type CharacterPresentation = (typeof CHARACTER_PRESENTATIONS)[number];

export const CHARACTER_KEY_PATTERN = /^[a-z0-9_-]{1,40}$/;
/** Visuels rangés dans le compartiment Storage « avatars », jamais d'URL externe. */
export const CHARACTER_IMAGE_PATTERN = /^starters\/[a-z0-9_-]{1,40}\/[a-z0-9_-]{1,64}\.(webp|png|jpg)$/;
export const CHARACTER_MODEL_PATTERN = /^starters\/[a-z0-9_-]{1,40}\/[a-z0-9_-]{1,64}\.glb$/;

export const CHARACTER_LIMITS = {
  name: 40,
  description: 280,
  sortOrderMax: 9999,
  /** Portrait léger pour les appareils modestes (le serveur accepte jusqu'à 1 Mo). */
  imageBytes: 300 * 1024,
  modelBytes: 1024 * 1024,
} as const;
export const CHARACTER_IMAGE_TYPES = { 'image/webp': 'webp', 'image/png': 'png', 'image/jpeg': 'jpg' } as const;

/** Personnage tel que lu dans `avatar_catalog`. */
export interface CharacterRecord {
  key: string;
  status: CharacterStatus;
  isStarter: boolean;
  nameFr: string | null;
  nameEn: string | null;
  descriptionFr: string | null;
  descriptionEn: string | null;
  presentation: CharacterPresentation | null;
  imagePath: string | null;
  modelPath: string | null;
  sortOrder: number;
  updatedAt: string;
}

/** Saisie du formulaire du back-office (champs texte bruts). */
export interface CharacterInput {
  key: string;
  nameFr: string;
  nameEn: string;
  descriptionFr: string;
  descriptionEn: string;
  presentation: CharacterPresentation | '';
  imagePath: string;
  modelPath: string;
  isStarter: boolean;
  sortOrder: number;
}

export type CharacterIssue =
  | 'avatar_invalid_key'
  | 'avatar_invalid_name'
  | 'avatar_invalid_description'
  | 'avatar_invalid_presentation'
  | 'avatar_invalid_image'
  | 'avatar_invalid_model'
  | 'avatar_invalid_sort_order';

const clean = (s: string) => s.trim();
// Caractères de contrôle (code < 32 ou 127) et chevrons, refusés comme côté serveur.
const hasControl = (s: string) => [...s].some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127);
const hasAngle = (s: string) => /[<>]/.test(s);
const badName = (s: string) => {
  const v = clean(s);
  return v === '' || [...v].length > CHARACTER_LIMITS.name || hasControl(v) || hasAngle(v);
};
const badDescription = (s: string) => {
  const v = clean(s);
  return [...v].length > CHARACTER_LIMITS.description || hasAngle(v) || hasControl(v.replace(/[\n\t]/g, ''));
};

/** Champs invalides (mêmes codes que le serveur). Objet vide = saisie valide. */
export function validateCharacterInput(input: CharacterInput): Partial<Record<keyof CharacterInput, CharacterIssue>> {
  const issues: Partial<Record<keyof CharacterInput, CharacterIssue>> = {};
  if (!CHARACTER_KEY_PATTERN.test(clean(input.key).toLowerCase())) issues.key = 'avatar_invalid_key';
  if (badName(input.nameFr)) issues.nameFr = 'avatar_invalid_name';
  if (badName(input.nameEn)) issues.nameEn = 'avatar_invalid_name';
  if (badDescription(input.descriptionFr)) issues.descriptionFr = 'avatar_invalid_description';
  if (badDescription(input.descriptionEn)) issues.descriptionEn = 'avatar_invalid_description';
  if (input.presentation !== '' && !(CHARACTER_PRESENTATIONS as readonly string[]).includes(input.presentation)) {
    issues.presentation = 'avatar_invalid_presentation';
  }
  if (clean(input.imagePath) !== '' && !CHARACTER_IMAGE_PATTERN.test(clean(input.imagePath))) issues.imagePath = 'avatar_invalid_image';
  if (clean(input.modelPath) !== '' && !CHARACTER_MODEL_PATTERN.test(clean(input.modelPath))) issues.modelPath = 'avatar_invalid_model';
  if (!Number.isInteger(input.sortOrder) || input.sortOrder < 0 || input.sortOrder > CHARACTER_LIMITS.sortOrderMax) {
    issues.sortOrder = 'avatar_invalid_sort_order';
  }
  return issues;
}

/** Conditions d'activation (identiques au serveur) : noms FR/EN et visuel. */
export function canActivateCharacter(c: Pick<CharacterRecord, 'nameFr' | 'nameEn' | 'imagePath'>): boolean {
  return !!c.nameFr && !!c.nameEn && !!c.imagePath;
}

/** Chemin de stockage d'un nouveau portrait, unique pour éviter les caches périmés. */
export function characterImagePath(key: string, mimeType: string, unique: string): string | null {
  const ext = CHARACTER_IMAGE_TYPES[mimeType as keyof typeof CHARACTER_IMAGE_TYPES];
  const safeUnique = unique.toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 64);
  if (!ext || !CHARACTER_KEY_PATTERN.test(key) || !safeUnique) return null;
  return `starters/${key}/${safeUnique}.${ext}`;
}

/** Texte dans la langue demandée, avec repli sur l'autre langue. */
export function localized(fr: string | null, en: string | null, locale: Locale): string | null {
  return (locale === 'en' ? en ?? fr : fr ?? en) ?? null;
}

/** Personnages proposés aux joueurs : actifs, de départ, dans l'ordre d'affichage. */
export function playableStarters<T extends Pick<CharacterRecord, 'status' | 'isStarter' | 'sortOrder' | 'key'>>(list: readonly T[]): T[] {
  return list
    .filter((c) => c.isStarter && c.status === 'active')
    .sort((a, b) => a.sortOrder - b.sortOrder || a.key.localeCompare(b.key));
}
