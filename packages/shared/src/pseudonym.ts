/**
 * Règles de pseudonyme — DÉCISION PRODUIT DÉFINITIVE V1.0 (4/12/2026).
 * Voir docs/decisions/2026-12-04-regles-pseudonymes.md.
 *
 * Le contrôle qui fait foi est côté serveur : contrainte `profiles_pseudonym_format`,
 * index unique sur `pseudonym_fold(pseudonym)`, déclencheur des noms réservés et fonctions
 * `create_my_profile` / `change_my_pseudonym` (migration 20261204000400_pseudonym_rules_v1.sql).
 * Cette version client sert au retour immédiat et DOIT rester identique à la version SQL.
 */
export const PSEUDONYM_MIN = 3;
export const PSEUDONYM_MAX = 20;

/**
 * Alphabet autorisé : lettres latines (accents compris), lettres des langues camerounaises,
 * chiffres ASCII. Les sosies visuels de lettres ordinaires sont exclus (liste fermée) :
 * symboles phonétiques autres que ɓ ɔ ɗ ə ɛ ɨ ʉ, ı (i sans point), ĸ, ſ (s long),
 * ŀ/Ŀ, ŉ, ligatures et digrammes (ĳ, ǆ…), lettres-clics (ǀ ǁ ǂ ǃ), ǝ/Ǝ, yogh, etc.
 */
export const PSEUDONYM_CHARSET =
  'A-Za-z0-9' +
  // Latin-1 (sans × ni ÷)
  '\\u00C0-\\u00D6\\u00D8-\\u00F6\\u00F8-\\u00FF' +
  // Latin étendu A, sans ı Ĳ ĳ ĸ Ŀ ŀ ŉ ſ
  '\\u0100-\\u0130\\u0134-\\u0137\\u0139-\\u013E\\u0141-\\u0148\\u014A-\\u017E' +
  // Latin étendu B : ƀ Ɓ Ɔ Ɗ Ə Ɛ Ɨ Ƴ ƴ, lettres accentuées, Ƀ Ʉ
  '\\u0180\\u0181\\u0186\\u018A\\u018F\\u0190\\u0197\\u01B3\\u01B4' +
  '\\u01CD-\\u01DC\\u01DE-\\u01E3\\u01E6-\\u01ED\\u01F0\\u01F4\\u01F5' +
  '\\u01F8-\\u021B\\u021E\\u021F\\u0226-\\u0233\\u0243\\u0244' +
  // API : uniquement ɓ ɔ ɗ ə ɛ ɨ ʉ
  '\\u0253\\u0254\\u0257\\u0259\\u025B\\u0268\\u0289' +
  // Latin étendu additionnel (lettres accentuées), sans ẚ ẛ ẜ ẝ ẞ ẟ ni Ỻ–ỿ
  '\\u1E00-\\u1E99\\u1EA0-\\u1EF9';

/** Commence par une lettre ou un chiffre ; puis lettres, chiffres, « _ », « . », « - ». */
export const PSEUDONYM_PATTERN = new RegExp(`^[${PSEUDONYM_CHARSET}][${PSEUDONYM_CHARSET}_.-]{2,19}$`, 'u');

/** Lettres barrées ramenées à leur lettre de base pour l'unicité (décision du 4/12/2026). */
const STROKED_FROM = 'øØłŁđĐħĦƀɃŧŦðÐɨƗʉɄ';
const STROKED_TO = 'oollddhhbbttddiiuu';

/**
 * Forme normalisée d'un pseudonyme, utilisée pour l'unicité et les noms réservés :
 * accents retirés (NFD), lettres barrées ramenées à leur base, minuscules.
 * « Mbappé » = « MBAPPE » ; « Bjørn » = « bjorn » ; « Ɓɔŋgɛ » reste distinct de « Bonge ».
 */
export function foldPseudonym(value: string): string {
  const noMarks = value.normalize('NFD').replace(/[̀-ͯ]/g, '');
  let out = '';
  for (const ch of noMarks) {
    const i = STROKED_FROM.indexOf(ch);
    out += i >= 0 ? STROKED_TO[i] : ch;
  }
  return out.toLowerCase();
}

export type PseudonymError = 'too_short' | 'too_long' | 'invalid_characters';

export function validatePseudonym(raw: string): PseudonymError | null {
  const value = raw.trim();
  if ([...value].length < PSEUDONYM_MIN) return 'too_short';
  if ([...value].length > PSEUDONYM_MAX) return 'too_long';
  if (!PSEUDONYM_PATTERN.test(value)) return 'invalid_characters';
  return null;
}
