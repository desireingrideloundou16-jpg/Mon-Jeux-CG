import { describe, expect, it } from 'vitest';
import { canActivateCharacter, characterImagePath, localized, playableStarters, validateCharacterInput, type CharacterInput } from './characters';

const valid: CharacterInput = {
  key: 'perso_1', nameFr: 'Nom', nameEn: 'Name', descriptionFr: 'Ligne 1\nLigne 2', descriptionEn: '',
  presentation: '', imagePath: 'starters/perso_1/portrait.webp', modelPath: '', isStarter: true, sortOrder: 0,
};

describe('validation des personnages (identique au serveur)', () => {
  it('accepte une saisie valide', () => expect(validateCharacterInput(valid)).toEqual({}));
  it.each([
    [{ key: 'Avec espace' }, 'key'],
    [{ key: '' }, 'key'],
    [{ nameFr: '  ' }, 'nameFr'],
    [{ nameEn: 'x'.repeat(41) }, 'nameEn'],
    [{ nameFr: 'a<b' }, 'nameFr'],
    [{ nameFr: 'a\u0007b' }, 'nameFr'],
    [{ descriptionEn: 'x'.repeat(281) }, 'descriptionEn'],
    [{ descriptionFr: '<b>' }, 'descriptionFr'],
    [{ imagePath: 'https://ailleurs.invalid/a.png' }, 'imagePath'],
    [{ imagePath: 'starters/../a.png' }, 'imagePath'],
    [{ modelPath: 'starters/a/m.obj' }, 'modelPath'],
    [{ sortOrder: 1.5 }, 'sortOrder'],
    [{ sortOrder: Number.NaN }, 'sortOrder'],
    [{ sortOrder: 10000 }, 'sortOrder'],
  ])('refuse %j (champ %s)', (patch, field) => {
    expect(Object.keys(validateCharacterInput({ ...valid, ...patch } as CharacterInput))).toEqual([field]);
  });
  it('activation : noms FR/EN et portrait obligatoires', () => {
    expect(canActivateCharacter({ nameFr: 'a', nameEn: 'b', imagePath: 'x' })).toBe(true);
    expect(canActivateCharacter({ nameFr: 'a', nameEn: null, imagePath: 'x' })).toBe(false);
    expect(canActivateCharacter({ nameFr: 'a', nameEn: 'b', imagePath: null })).toBe(false);
  });
  it('chemin de portrait : type accepté uniquement, toujours sous starters/<clé>/', () => {
    expect(characterImagePath('perso_1', 'image/webp', 'Portrait-ABC')).toBe('starters/perso_1/portrait-abc.webp');
    expect(characterImagePath('perso_1', 'image/svg+xml', 'p')).toBeNull();
    expect(characterImagePath('../x', 'image/png', 'p')).toBeNull();
  });
  it('langue : repli sur l’autre langue', () => {
    expect(localized('Fr', null, 'en')).toBe('Fr');
    expect(localized(null, 'En', 'fr')).toBe('En');
    expect(localized(null, null, 'fr')).toBeNull();
  });
  it('liste joueur : actifs et de départ seulement, dans l’ordre', () => {
    const c = (key: string, status: 'draft' | 'active' | 'inactive', sortOrder: number, isStarter = true) => ({ key, status, sortOrder, isStarter });
    expect(playableStarters([c('b', 'active', 2), c('a', 'active', 2), c('z', 'active', 1), c('d', 'draft', 0), c('i', 'inactive', 0), c('h', 'active', 0, false)]).map((x) => x.key)).toEqual(['z', 'a', 'b']);
  });
});
