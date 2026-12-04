import { describe, expect, it } from 'vitest';
import { pickLocale, roleAtLeast, validatePseudonym, isAdminRole, REGION_CODES } from './index';

describe('pickLocale', () => {
  it('garde la préférence enregistrée', () => expect(pickLocale('en', ['fr-FR'])).toBe('en'));
  it('utilise la langue du navigateur', () => expect(pickLocale(null, ['en-GB', 'fr'])).toBe('en'));
  it('ignore une préférence invalide', () => expect(pickLocale('de', ['de-DE'])).toBe('fr'));
});

describe('roleAtLeast', () => {
  it('respecte la hiérarchie', () => {
    expect(roleAtLeast('super_admin', 'admin')).toBe(true);
    expect(roleAtLeast('admin', 'moderator')).toBe(true);
    expect(roleAtLeast('moderator', 'admin')).toBe(false);
    expect(roleAtLeast('admin', 'super_admin')).toBe(false);
  });
  it('refuse sans rôle', () => expect(roleAtLeast(null, 'moderator')).toBe(false));
  it('valide les rôles', () => {
    expect(isAdminRole('admin')).toBe(true);
    expect(isAdminRole('root')).toBe(false);
  });
});

describe('validatePseudonym', () => {
  it.each([
    ['Mbappé_237', null],
    ['ab', 'too_short'],
    ['a'.repeat(21), 'too_long'],
    ['_abc', 'invalid_characters'],
    ['hello world', 'invalid_characters'],
    ['  Ngozi  ', null],
  ])('%s → %s', (value, expected) => expect(validatePseudonym(value)).toBe(expected));
});

it('liste dix régions', () => expect(new Set(REGION_CODES).size).toBe(10));
