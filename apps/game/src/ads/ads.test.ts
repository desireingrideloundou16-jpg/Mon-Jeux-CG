// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import type { AdPlatformStatus, AdTreatment } from '@jcc/shared';
import { NO_AD_PROVIDER, noAdProvider, type AdProvider } from './adProvider';
import { AdService, type AdsApi } from './adService';
import { createAndroidAdProvider, installedAndroidBridge, type AndroidAdsBridge } from './androidBridge';
import { AdDock } from './dock';
import { detectAdPlatform } from './index';
import { decideInterstitial, displayAllowed, effectiveAdMode, LAUNCH_GRACE_MS, markInterstitialShown, newInterstitialState } from './policy';
import { createWebAdProvider } from './webProviders';

/**
 * Adaptateurs client (web et Android), règles locales et service commun. Les régies sont des
 * DOUBLES DE TEST (aucun SDK, aucune clé) et l'API serveur est simulée : ces tests vérifient que
 * le client ne crédite jamais rien lui-même et ne réclame qu'après une vidéo terminée.
 */
const TREATMENT: AdTreatment = {
  audience: 'adults', age_band: null, age_gate_required: false, child_directed: false,
  under_age_of_consent: false, max_ad_content_rating: 'T', personalized_allowed: false,
};
const placement = (over: Partial<AdPlatformStatus['placements']['interstitial']> = {}) => ({
  enabled: true, daily_cap: 3, used_today: 0, reward: null, min_interval_seconds: null, every_n_transitions: null, ...over,
});
function status(over: Partial<AdPlatformStatus> = {}): AdPlatformStatus {
  return {
    platform: 'web', enabled: true, provider: 'regie-test', mode: 'test', treatment: TREATMENT,
    lives: { current: 1, max: 3, next_life_at: null, server_now: '' },
    placements: {
      rewarded_life: placement({ reward: { lives: 1, max_lives: 3 } }),
      rewarded_coins: placement({ reward: { coins: 10 } }),
      rewarded_aid: placement({ reward: { items: ['hint'] } }),
      interstitial: placement({ min_interval_seconds: 0, every_n_transitions: 1 }),
    },
    banner_screens: ['home'], native_screens: [], server_now: '', ...over,
  };
}
function fakeApi(s: AdPlatformStatus, claim: AdsApi['claim'] = async () => ({ status: 'ok', placement: 'rewarded_coins', reward: { coins: 10 }, lives: s.lives })) {
  const api = {
    status: vi.fn(async () => s),
    declareAge: vi.fn(async () => TREATMENT),
    start: vi.fn(async (p: string) => ({ session_id: 's-1', provider: s.provider!, platform: s.platform, placement: p as never, mode: s.mode, treatment: TREATMENT, reward: null })),
    claim: vi.fn(claim),
    log: vi.fn(async () => {}),
  };
  return api;
}
function fakeProvider(over: Partial<AdProvider> = {}): AdProvider {
  return {
    id: 'regie-test', platform: 'web',
    init: vi.fn(async () => true),
    showRewarded: vi.fn(async () => ({ outcome: 'completed' as const, started: true })),
    showInterstitial: vi.fn(async () => ({ outcome: 'shown' as const })),
    display: vi.fn(async () => ({ shown: true, dispose: () => {} })),
    ...over,
  };
}
const opts = (now = { t: LAUNCH_GRACE_MS * 10 }) => ({ now: () => now.t, sleep: async () => {}, claimAttempts: 3, claimDelayMs: 0 });

describe('aucune régie configurée', () => {
  it('n’affiche rien et ne simule jamais une publicité vue', async () => {
    for (const p of [NO_AD_PROVIDER, noAdProvider('android')]) {
      expect(p.id).toBeNull();
      expect(await p.init({ mode: 'test', treatment: TREATMENT })).toBe(false);
      expect((await p.showRewarded('rewarded_coins', 'x')).outcome).toBe('unavailable');
      expect((await p.showInterstitial('x')).outcome).toBe('unavailable');
      expect((await p.display('banner', 'home', document.createElement('div'))).shown).toBe(false);
    }
  });
  it('registre web vide : adaptateur nul, même si le serveur nomme une régie', async () => {
    expect((await createWebAdProvider('regie-x')).id).toBeNull();
    const other = fakeProvider({ id: 'autre' });
    expect((await createWebAdProvider('regie-x', { 'regie-x': async () => other })).id).toBeNull();
    expect((await createWebAdProvider('regie-test', { 'regie-test': async () => fakeProvider() })).id).toBe('regie-test');
  });
});

describe('règles locales', () => {
  it('interstitielle : jamais au lancement, une transition sur N, délai minimal, jamais vers un écran de jeu', () => {
    const st = newInterstitialState(0);
    const cfg = { enabled: true, everyN: 2, minIntervalSeconds: 120 };
    expect(decideInterstitial(st, 'results', 'menu', cfg, 1000)).toEqual({ show: false, reason: 'launch' });
    expect(decideInterstitial(st, 'question_start', 'menu', cfg, LAUNCH_GRACE_MS + 1)).toEqual({ show: false, reason: 'trigger' });
    expect(decideInterstitial(st, 'results', 'quiz', cfg, LAUNCH_GRACE_MS + 1)).toEqual({ show: false, reason: 'screen' });
    expect(decideInterstitial(st, 'results', 'live_duel', cfg, LAUNCH_GRACE_MS + 1)).toEqual({ show: false, reason: 'screen' });
    const t = LAUNCH_GRACE_MS + 10;
    expect(decideInterstitial(st, 'results', 'menu', cfg, t)).toEqual({ show: true }); // 2e transition comptée
    markInterstitialShown(st, t);
    expect(decideInterstitial(st, 'between_destinations', 'map', cfg, t + 1)).toEqual({ show: false, reason: 'frequency' });
    expect(decideInterstitial(st, 'sequence_end', 'menu', cfg, t + 2)).toEqual({ show: false, reason: 'interval' });
    expect(decideInterstitial(st, 'results', 'menu', cfg, t + 121_000)).toEqual({ show: true });
    expect(decideInterstitial(st, 'results', 'menu', { ...cfg, enabled: false }, t + 999_000)).toEqual({ show: false, reason: 'closed' });
  });
  it('bannière : écran autorisé par le serveur et par la liste fixe seulement', () => {
    expect(displayAllowed('home', ['home'])).toBe(true);
    expect(displayAllowed('shop', ['home'])).toBe(false);
    expect(displayAllowed('quiz', ['quiz'])).toBe(false);
  });
  it('production seulement si serveur ET build de production ET VITE_ADS_MODE=production', () => {
    expect(effectiveAdMode('production', { prod: true, adsMode: 'production' })).toBe('production');
    expect(effectiveAdMode('production', { prod: false, adsMode: 'production' })).toBe('test');
    expect(effectiveAdMode('production', { prod: true, adsMode: undefined })).toBe('test');
    expect(effectiveAdMode('test', { prod: true, adsMode: 'production' })).toBe('test');
  });
});

describe('service commun', () => {
  it('vidéo terminée : récompense demandée au serveur, réessai tant que le rappel n’est pas arrivé', async () => {
    let n = 0;
    const api = fakeApi(status(), async () => {
      if (++n < 2) throw new Error('ad_not_verified');
      return { status: 'ok', placement: 'rewarded_coins', reward: { coins: 10 }, lives: status().lives };
    });
    const ads = new AdService(api, fakeProvider(), opts());
    expect((await ads.watchRewarded('rewarded_coins')).kind).toBe('rewarded');
    expect(api.claim).toHaveBeenCalledTimes(2);
    expect(api.log.mock.calls.map((c: any) => c[0].event)).toEqual(['video_started', 'video_completed']);
  });
  it('vidéo non terminée : AUCUNE demande de récompense', async () => {
    for (const outcome of ['dismissed', 'unavailable', 'error'] as const) {
      const api = fakeApi(status());
      const ads = new AdService(api, fakeProvider({ showRewarded: async () => ({ outcome, started: outcome === 'dismissed' }) }), opts());
      expect((await ads.watchRewarded('rewarded_coins')).kind).toBe('not_completed');
      expect(api.claim).not.toHaveBeenCalled();
    }
  });
  it('rappel jamais vérifié : rien n’est crédité', async () => {
    const api = fakeApi(status(), async () => { throw new Error('ad_not_verified'); });
    const ads = new AdService(api, fakeProvider(), opts());
    expect((await ads.watchRewarded('rewarded_coins')).kind).toBe('not_verified');
    expect(api.claim).toHaveBeenCalledTimes(3);
  });
  it('refus du serveur (plafond, vies pleines…) : erreur affichée, aucune vidéo', async () => {
    const api = fakeApi(status());
    api.start.mockRejectedValueOnce(new Error('lives_full'));
    const provider = fakeProvider();
    expect(await new AdService(api, provider, opts()).watchRewarded('rewarded_life')).toEqual({ kind: 'error', code: 'lives_full' });
    expect(provider.showRewarded).not.toHaveBeenCalled();
  });
  it('régie de l’appareil différente, publicité fermée ou écran d’âge requis : indisponible', async () => {
    for (const [s, p] of [
      [status(), fakeProvider({ id: 'autre' })],
      [status({ enabled: false }), fakeProvider()],
      [status({ treatment: { ...TREATMENT, age_gate_required: true } }), fakeProvider()],
    ] as const) {
      const api = fakeApi(s);
      expect((await new AdService(api, p, opts()).watchRewarded('rewarded_coins')).kind).toBe('unavailable');
      expect(api.start).not.toHaveBeenCalled();
    }
  });
  it('traitement du serveur transmis au SDK ; mode test par défaut', async () => {
    const provider = fakeProvider();
    await new AdService(fakeApi(status({ mode: 'production' })), provider, opts()).watchRewarded('rewarded_coins');
    expect(provider.init).toHaveBeenCalledWith({ mode: 'test', treatment: TREATMENT });
  });
  it('interstitielle : refus du serveur silencieux, jamais de réclamation', async () => {
    const api = fakeApi(status());
    api.start.mockRejectedValueOnce(new Error('ad_not_now'));
    const provider = fakeProvider();
    const clock = { t: 0 };
    const ads = new AdService(api, provider, opts(clock));
    expect(await ads.transition('results', 'menu')).toBe(false); // première minute : jamais
    expect(api.start).not.toHaveBeenCalled();
    clock.t = LAUNCH_GRACE_MS + 1;
    expect(await ads.transition('results', 'menu')).toBe(false); // refus du serveur
    expect(provider.showInterstitial).not.toHaveBeenCalled();
    expect(await ads.transition('results', 'menu')).toBe(true);
    expect(api.start).toHaveBeenLastCalledWith('interstitial', 'web', null, 'results');
    expect(api.claim).not.toHaveBeenCalled();
  });
});

describe('emplacement d’affichage', () => {
  it('masqué sans publicité ; un seul emplacement, étiqueté, seulement sur un écran autorisé', async () => {
    const dock = new AdDock(document, 'Publicité');
    document.body.appendChild(dock.element);
    await dock.show('home', new AdService(fakeApi(status({ enabled: false })), fakeProvider(), opts()));
    expect(dock.element.hidden).toBe(true);
    expect(document.body.classList.contains('with-ad-dock')).toBe(false);

    const dispose = vi.fn();
    const provider = fakeProvider({ display: vi.fn(async () => ({ shown: true, dispose })) });
    const ads = new AdService(fakeApi(status()), provider, opts());
    await dock.show('shop', ads); // non autorisé par le serveur
    expect(dock.element.hidden).toBe(true);
    await dock.show('home', ads);
    expect(dock.element.hidden).toBe(false);
    expect(dock.element.textContent).toContain('Publicité');
    expect(document.querySelectorAll('[data-ad-slot]')).toHaveLength(1);
    await dock.show(null, ads); // quiz : retirée
    expect(dispose).toHaveBeenCalled();
    expect(dock.element.hidden).toBe(true);
    dock.element.remove();
  });
});

describe('Android', () => {
  const bridge = (): AndroidAdsBridge => ({
    provider: 'regie-android-test',
    initialize: vi.fn(async () => ({ ok: true })),
    showRewarded: vi.fn(async () => ({ outcome: 'dismissed' as const, started: true })),
    showInterstitial: vi.fn(async () => { throw new Error('crash'); }),
    showBanner: vi.fn(async () => ({ shown: true, heightDp: 50 })),
    hideBanner: vi.fn(async () => {}),
  });
  it('détection : pont natif présent → android, sinon web', () => {
    expect(detectAdPlatform({})).toBe('web');
    expect(detectAdPlatform({ JccAndroidAds: bridge() })).toBe('android');
    expect(installedAndroidBridge({ JccAndroidAds: { provider: '' } as never })).toBeNull();
  });
  it('traitement enfant transmis tel quel au SDK natif ; erreurs du pont sans plantage', async () => {
    const b = bridge();
    const p = createAndroidAdProvider(b);
    expect(p.platform).toBe('android');
    await p.init({ mode: 'test', treatment: { ...TREATMENT, child_directed: true, max_ad_content_rating: 'G' } });
    expect(b.initialize).toHaveBeenCalledWith({ mode: 'test', childDirected: true, underAgeOfConsent: false, maxAdContentRating: 'G', personalizedAllowed: false });
    expect(await p.showRewarded('rewarded_life', 's')).toEqual({ outcome: 'dismissed', started: true, code: undefined });
    expect(await p.showInterstitial('s')).toEqual({ outcome: 'error', code: 'bridge_error' });
    const box = document.createElement('div');
    const h = await p.display('banner', 'home', box);
    expect(h.shown).toBe(true);
    expect(box.style.minHeight).toBe('50px'); // place réservée : la bannière ne couvre pas le contenu
    expect((await p.display('native', 'home', box)).shown).toBe(false);
  });
});
