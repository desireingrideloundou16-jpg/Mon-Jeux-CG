import { expect, it } from 'vitest';
import { adminCatalogs } from './i18n';

it('le back-office a les mêmes clés en FR et EN, sans texte vide', () => {
  expect(Object.keys(adminCatalogs.en).sort()).toEqual(Object.keys(adminCatalogs.fr).sort());
  for (const cat of Object.values(adminCatalogs)) for (const v of Object.values(cat)) expect(v.trim()).not.toBe('');
});
