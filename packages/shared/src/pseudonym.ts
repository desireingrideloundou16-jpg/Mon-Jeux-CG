/**
 * Règles de pseudonyme — PROPOSITION provisoire, à valider par le porteur du projet.
 * Le contrôle qui fait foi est côté serveur (fonctions SQL `create_my_profile` et
 * `change_my_pseudonym`) ; cette version client sert au retour immédiat dans l'interface.
 * Doit rester alignée avec la contrainte `profiles_pseudonym_format`.
 */
export const PSEUDONYM_MIN = 3;
export const PSEUDONYM_MAX = 20;
/**
 * Lettres latines (accents et lettres des langues camerounaises comme ɓ ɗ ə ɛ ɔ ŋ compris),
 * chiffres ASCII, « _ », « - » et « . » ; commence par une lettre ou un chiffre.
 * Les autres alphabets (cyrillique, grec, pleine chasse…) sont refusés : ils permettent
 * des sosies visuels de noms réservés ou d'autres joueurs (« аdmin » en cyrillique).
 * Mêmes plages que la migration 20261204000300_profile_hardening.sql.
 */
const LATIN = 'A-Za-z0-9\\u00C0-\\u00D6\\u00D8-\\u00F6\\u00F8-\\u02AF\\u1E00-\\u1EFF';
export const PSEUDONYM_PATTERN = new RegExp(`^[${LATIN}][${LATIN}_.-]{2,19}$`, 'u');

export type PseudonymError = 'too_short' | 'too_long' | 'invalid_characters';

export function validatePseudonym(raw: string): PseudonymError | null {
  const value = raw.trim();
  if ([...value].length < PSEUDONYM_MIN) return 'too_short';
  if ([...value].length > PSEUDONYM_MAX) return 'too_long';
  if (!PSEUDONYM_PATTERN.test(value)) return 'invalid_characters';
  return null;
}
