import { describe, expect, it, vi } from 'vitest';
import { catalogs, createI18n, translate } from './index';

describe('catalogues FR/EN', () => {
  it('ont exactement les mêmes clés', () => {
    expect(Object.keys(catalogs.en).sort()).toEqual(Object.keys(catalogs.fr).sort());
  });
  it('ne contiennent aucun texte vide', () => {
    for (const cat of Object.values(catalogs)) {
      for (const [k, v] of Object.entries(cat)) expect(v.trim(), k).not.toBe('');
    }
  });
  it('utilisent les mêmes paramètres dans les deux langues', () => {
    const params = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    for (const key of Object.keys(catalogs.fr) as (keyof typeof catalogs.fr)[]) {
      expect(params(catalogs.en[key]), key).toEqual(params(catalogs.fr[key]));
    }
  });
});

describe('translate', () => {
  it('remplace les paramètres', () => {
    expect(translate('fr', 'scene.quality', { tier: 'low' })).toBe('Qualité graphique automatique : low');
  });
  it('laisse un paramètre absent visible', () => {
    expect(translate('en', 'scene.quality')).toContain('{tier}');
  });
});

describe('createI18n', () => {
  it('notifie le changement de langue une seule fois', () => {
    const i18n = createI18n('fr');
    const spy = vi.fn();
    i18n.subscribe(spy);
    i18n.setLocale('en');
    i18n.setLocale('en');
    expect(spy).toHaveBeenCalledTimes(1);
    expect(i18n.t('home.continue')).toBe('Continue my adventure');
  });
});
