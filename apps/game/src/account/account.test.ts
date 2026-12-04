import { afterEach, describe, expect, it, vi } from 'vitest';
import { resolveBackendMode } from '@jcc/shared';
import { catalogs } from '../i18n';
import { AccountError, errorCode, errorMessageKey } from './errors';
import { MockAccountAdapter } from './mockAdapter';
import { createAvailabilityChecker, validateProfileForm, type ProfileFormValues } from './profileForm';

const AVATARS = ['a1', 'a2'];
const valid: ProfileFormValues = { pseudonym: '  Ngozi_237 ', regionCode: 'LT', locale: 'en', avatarKey: 'a2' };

describe('validateProfileForm', () => {
  it('accepte un formulaire complet et nettoie le pseudonyme', () => {
    const { errors, profile } = validateProfileForm(valid, AVATARS, 'available');
    expect(errors).toEqual({});
    expect(profile).toEqual({ pseudonym: 'Ngozi_237', regionCode: 'LT', locale: 'en', avatarKey: 'a2' });
  });
  it('exige une région choisie par le joueur (aucune valeur par défaut)', () => {
    const { errors, profile } = validateProfileForm({ ...valid, regionCode: '' }, AVATARS, 'available');
    expect(errors.regionCode).toBe('profile.region.required');
    expect(profile).toBeNull();
  });
  it('refuse une région, une langue ou un avatar inconnus', () => {
    const { errors } = validateProfileForm({ ...valid, regionCode: 'XX', locale: 'de', avatarKey: 'zz' }, AVATARS, 'unknown');
    expect(errors).toMatchObject({
      regionCode: 'profile.region.required',
      locale: 'profile.locale.required',
      avatarKey: 'profile.avatar.required',
    });
  });
  it('signale les règles de pseudonyme puis l’indisponibilité', () => {
    expect(validateProfileForm({ ...valid, pseudonym: 'ab' }, AVATARS, 'unknown').errors.pseudonym).toBe('profile.pseudonym.tooShort');
    expect(validateProfileForm({ ...valid, pseudonym: '_abc' }, AVATARS, 'unknown').errors.pseudonym).toBe('profile.pseudonym.invalidChars');
    expect(validateProfileForm(valid, AVATARS, 'unavailable').errors.pseudonym).toBe('profile.pseudonym.unavailable');
  });
  it('laisse passer une vérification en cours ou en échec : le serveur tranchera', () => {
    expect(validateProfileForm(valid, AVATARS, 'checking').profile).not.toBeNull();
    expect(validateProfileForm(valid, AVATARS, 'error').profile).not.toBeNull();
  });
});

describe('createAvailabilityChecker', () => {
  afterEach(() => vi.useRealTimers());

  it('ne garde que la réponse de la dernière saisie', async () => {
    vi.useFakeTimers();
    const results: [string, string][] = [];
    const check = vi.fn(async (p: string) => p !== 'pris');
    const checker = createAvailabilityChecker(check, (p, a) => results.push([p, a]), 100);
    checker.request('abc');
    checker.request('abcd');
    await vi.advanceTimersByTimeAsync(150);
    expect(check).toHaveBeenCalledTimes(1);
    expect(check).toHaveBeenCalledWith('abcd');
    expect(results.at(-1)).toEqual(['abcd', 'available']);
  });
  it('n’appelle pas le serveur pour un pseudonyme mal formé', async () => {
    vi.useFakeTimers();
    const check = vi.fn(async () => true);
    const onResult = vi.fn();
    createAvailabilityChecker(check, onResult, 10).request('a');
    await vi.advanceTimersByTimeAsync(50);
    expect(check).not.toHaveBeenCalled();
    expect(onResult).toHaveBeenCalledWith('a', 'unknown');
  });
  it('signale une erreur réseau sans bloquer', async () => {
    vi.useFakeTimers();
    const onResult = vi.fn();
    createAvailabilityChecker(async () => Promise.reject(new Error('offline')), onResult, 10).request('valide');
    await vi.advanceTimersByTimeAsync(50);
    expect(onResult).toHaveBeenLastCalledWith('valide', 'error');
  });
});

describe('errorMessageKey', () => {
  it('traduit les exceptions des fonctions SQL', () => {
    expect(errorMessageKey(new Error('pseudonym_taken'))).toBe('error.pseudonym_taken');
    expect(errorCode({ message: 'ERROR: invalid_region', code: '22023' })).toBe('invalid_region');
  });
  it('traduit les codes de Supabase Auth', () => {
    expect(errorMessageKey(Object.assign(new Error('User already registered'), { code: 'user_already_exists' }))).toBe('error.email_taken');
    expect(errorMessageKey(Object.assign(new Error('Invalid login'), { code: 'invalid_credentials' }))).toBe('error.invalid_credentials');
  });
  it('n’affiche jamais un message brut inconnu', () => {
    expect(errorMessageKey(new Error('relation "x" does not exist'))).toBe('error.unknown');
  });
  it('a une traduction FR/EN pour chaque code', () => {
    for (const code of ['pseudonym_invalid', 'pseudonym_reserved', 'profile_already_exists', 'requires_supabase']) {
      const key = errorMessageKey(new AccountError(code));
      expect(catalogs.fr[key]).toBeTruthy();
      expect(catalogs.en[key]).toBeTruthy();
    }
  });
});

describe('MockAccountAdapter (mode simulé)', () => {
  const newProfile = { pseudonym: 'Ngozi', regionCode: 'OU', locale: 'fr', avatarKey: MockAccountAdapter.AVATARS[0]! } as const;

  it('refuse la création de profil sans connexion', async () => {
    await expect(new MockAccountAdapter().createMyProfile(newProfile)).rejects.toThrow('not_authenticated');
  });
  it('crée le profil une seule fois', async () => {
    const m = new MockAccountAdapter();
    await m.signInWithPassword('test@example.invalid');
    expect(await m.getMyProfile()).toBeNull();
    expect(await m.createMyProfile({ ...newProfile, pseudonym: ' Ngozi ' })).toMatchObject({ pseudonym: 'Ngozi' });
    await expect(m.createMyProfile(newProfile)).rejects.toThrow('profile_already_exists');
  });
  it('imite les refus du serveur (pris, réservé, avatar inconnu)', async () => {
    const m = new MockAccountAdapter();
    await m.signInWithPassword('test@example.invalid');
    expect(await m.isPseudonymAvailable('Joueur237')).toBe(false);
    expect(await m.isPseudonymAvailable('Admin')).toBe(false);
    expect(await m.isPseudonymAvailable('Libre_1')).toBe(true);
    await expect(m.createMyProfile({ ...newProfile, avatarKey: 'inconnu' })).rejects.toThrow('invalid_avatar');
  });
  it('ne prétend pas gérer Google', async () => {
    await expect(new MockAccountAdapter().signInWithGoogle()).rejects.toThrow('requires_supabase');
  });
});

describe('resolveBackendMode (partagé jeu / back-office)', () => {
  it('interdit le mode simulé hors développement', () => {
    expect(resolveBackendMode({ DEV: false }, 'localhost').mode).toBe('misconfigured');
    expect(resolveBackendMode({ DEV: true }, 'localhost').mode).toBe('mock');
  });
});
