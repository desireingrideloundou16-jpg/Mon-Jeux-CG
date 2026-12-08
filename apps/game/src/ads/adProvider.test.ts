import { describe, expect, it } from 'vitest';
import { NO_AD_PROVIDER } from './adProvider';

describe('aucune régie configurée', () => {
  it('n’affiche rien et ne simule jamais une publicité vue', async () => {
    expect(NO_AD_PROVIDER.id).toBeNull();
    for (const p of ['rewarded_life', 'rewarded_coins', 'rewarded_aid', 'interstitial'] as const) {
      expect(await NO_AD_PROVIDER.show(p, '00000000-0000-0000-0000-000000000000')).toBe('unavailable');
    }
    expect(await NO_AD_PROVIDER.native('home_footer')).toBeNull();
  });
});
