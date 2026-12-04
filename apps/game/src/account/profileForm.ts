import { isLocale, REGION_CODES, validatePseudonym, type Locale, type RegionCode } from '@jcc/shared';
import type { MessageKey } from '../i18n';
import type { NewProfile } from './types';

export interface ProfileFormValues {
  pseudonym: string;
  regionCode: string;
  locale: string;
  avatarKey: string;
}

/** État de la vérification de disponibilité du pseudonyme (appel serveur). */
export type Availability = 'unknown' | 'checking' | 'available' | 'unavailable' | 'error';

export type ProfileFormErrors = Partial<Record<keyof ProfileFormValues, MessageKey>>;

const PSEUDONYM_ERRORS = {
  too_short: 'profile.pseudonym.tooShort',
  too_long: 'profile.pseudonym.tooLong',
  invalid_characters: 'profile.pseudonym.invalidChars',
} as const satisfies Record<string, MessageKey>;

/**
 * Pré-validation côté client du formulaire de création de profil.
 * Elle sert uniquement au retour immédiat : le serveur refait tous les contrôles.
 * La région n'a pas de valeur par défaut : le joueur doit la choisir lui-même (§19.3).
 */
export function validateProfileForm(
  values: ProfileFormValues,
  starterAvatars: readonly string[],
  availability: Availability,
): { errors: ProfileFormErrors; profile: NewProfile | null } {
  const errors: ProfileFormErrors = {};
  const pseudoError = validatePseudonym(values.pseudonym);
  if (pseudoError) errors.pseudonym = PSEUDONYM_ERRORS[pseudoError];
  else if (availability === 'unavailable') errors.pseudonym = 'profile.pseudonym.unavailable';

  if (!(REGION_CODES as readonly string[]).includes(values.regionCode)) errors.regionCode = 'profile.region.required';
  if (!isLocale(values.locale)) errors.locale = 'profile.locale.required';
  if (!starterAvatars.includes(values.avatarKey)) errors.avatarKey = 'profile.avatar.required';

  const ok = Object.keys(errors).length === 0;
  return {
    errors,
    profile: ok
      ? {
          pseudonym: values.pseudonym.trim(),
          regionCode: values.regionCode as RegionCode,
          locale: values.locale as Locale,
          avatarKey: values.avatarKey,
        }
      : null,
  };
}

/**
 * Exécute la dernière vérification de disponibilité demandée et ignore les réponses
 * périmées (le joueur a continué à taper pendant l'appel réseau).
 */
export function createAvailabilityChecker(
  check: (pseudonym: string) => Promise<boolean>,
  onResult: (pseudonym: string, availability: Availability) => void,
  delayMs = 400,
) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let latest = '';
  return {
    request(raw: string) {
      const pseudonym = raw.trim();
      latest = pseudonym;
      clearTimeout(timer);
      if (validatePseudonym(pseudonym)) {
        onResult(pseudonym, 'unknown');
        return;
      }
      onResult(pseudonym, 'checking');
      timer = setTimeout(async () => {
        let result: Availability;
        try {
          result = (await check(pseudonym)) ? 'available' : 'unavailable';
        } catch {
          result = 'error';
        }
        if (pseudonym === latest) onResult(pseudonym, result);
      }, delayMs);
    },
    cancel() {
      clearTimeout(timer);
      latest = '';
    },
  };
}
