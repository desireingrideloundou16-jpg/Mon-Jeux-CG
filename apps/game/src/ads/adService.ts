/**
 * Service publicitaire commun au web et à Android : une seule logique, un adaptateur par
 * plateforme, le serveur comme seule autorité (migrations 0026, 0028, 0030).
 *
 * Vidéo récompensée : récompense annoncée → séance serveur → vidéo (régie) → rappel signé de la
 * régie au serveur → `ad_reward_claim`. Une vidéo non terminée ne déclenche aucune demande ;
 * une vidéo « terminée » sans rappel vérifié n'est jamais créditée (le serveur répond
 * `ad_not_verified`, le service réessaie brièvement car le rappel peut arriver en retard).
 */
import {
  economyErrorCode,
  type AdClaimResult,
  type AdDisplayScreen,
  type AdEventKind,
  type AdPlatform,
  type AdPlatformStatus,
  type AdSession,
  type AdTrigger,
  type AgeBand,
  type AdTreatment,
  type DisplayPlacement,
  type EconomyError,
  type RewardedPlacement,
  type SessionPlacement,
} from '@jcc/shared';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { AdProvider, DisplayHandle } from './adProvider';
import { decideInterstitial, displayAllowed, effectiveAdMode, markInterstitialShown, newInterstitialState, type InterstitialState } from './policy';

export interface AdsApi {
  status(platform: AdPlatform): Promise<AdPlatformStatus>;
  declareAge(band: AgeBand): Promise<AdTreatment>;
  start(placement: SessionPlacement, platform: AdPlatform, item?: string | null, trigger?: AdTrigger | null): Promise<AdSession>;
  claim(sessionId: string): Promise<AdClaimResult>;
  log(e: { platform: AdPlatform; placement: SessionPlacement | DisplayPlacement; event: AdEventKind; sessionId?: string | null; screen?: AdDisplayScreen | null; code?: string | null }): Promise<void>;
}

export class SupabaseAdsApi implements AdsApi {
  constructor(private readonly client: SupabaseClient) {}
  private async call<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
    const { data, error } = await this.client.rpc(fn, args);
    if (error) throw error;
    return data as T;
  }
  status(platform: AdPlatform) {
    return this.call<AdPlatformStatus>('ad_platform_status', { p_platform: platform });
  }
  declareAge(band: AgeBand) {
    return this.call<AdTreatment>('ad_declare_age', { p_age_band: band });
  }
  start(placement: SessionPlacement, platform: AdPlatform, item: string | null = null, trigger: AdTrigger | null = null) {
    return this.call<AdSession>('ad_session_start', { p_placement: placement, p_platform: platform, p_item: item, p_trigger: trigger });
  }
  claim(sessionId: string) {
    return this.call<AdClaimResult>('ad_reward_claim', { p_session_id: sessionId });
  }
  async log(e: Parameters<AdsApi['log']>[0]) {
    await this.call('ad_event_log', {
      p_platform: e.platform, p_placement: e.placement, p_event: e.event,
      p_session_id: e.sessionId ?? null, p_screen: e.screen ?? null, p_code: e.code ?? null,
    });
  }
}

export type RewardedResult =
  | { kind: 'rewarded'; result: AdClaimResult }
  | { kind: 'not_completed' }
  | { kind: 'not_verified' }
  | { kind: 'unavailable' }
  | { kind: 'error'; code: EconomyError };

export interface AdServiceOptions {
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  /** Tentatives de réclamation pendant que le rappel de la régie arrive au serveur. */
  claimAttempts?: number;
  claimDelayMs?: number;
  build?: { prod: boolean; adsMode: string | undefined };
}

export class AdService {
  private statusCache: AdPlatformStatus | null = null;
  private ready: boolean | null = null;
  private readonly inter: InterstitialState;
  private readonly now: () => number;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(
    private readonly api: AdsApi,
    readonly provider: AdProvider,
    private readonly options: AdServiceOptions = {},
  ) {
    this.now = options.now ?? (() => Date.now());
    this.sleep = options.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
    this.inter = newInterstitialState(this.now());
  }

  get platform(): AdPlatform {
    return this.provider.platform;
  }

  /** État serveur de la plateforme ; publicité utilisable seulement si la régie de l'appareil est la même. */
  async status(refresh = false): Promise<AdPlatformStatus | null> {
    if (!this.statusCache || refresh) {
      try {
        this.statusCache = await this.api.status(this.platform);
      } catch {
        this.statusCache = null;
      }
    }
    return this.statusCache;
  }

  usable(s: AdPlatformStatus | null): s is AdPlatformStatus {
    return !!s && s.enabled && !!this.provider.id && s.provider === this.provider.id && !s.treatment.age_gate_required;
  }

  /** Initialise le SDK une fois, avec le traitement du joueur (enfant, consentement, contenu). */
  private async init(s: AdPlatformStatus): Promise<boolean> {
    if (this.ready === null) {
      this.ready = await this.provider.init({
        mode: effectiveAdMode(s.mode, this.options.build ?? { prod: false, adsMode: undefined }),
        treatment: s.treatment,
      });
    }
    return this.ready;
  }

  async declareAge(band: AgeBand) {
    await this.api.declareAge(band);
    this.ready = null; // traitement modifié : le SDK sera réinitialisé
    return this.status(true);
  }

  private async log(e: Parameters<AdsApi['log']>[0]) {
    try {
      await this.api.log(e);
    } catch {
      // Statistiques seulement : une erreur de journal n'empêche rien.
    }
  }

  /** Vidéo récompensée choisie par le joueur (récompense annoncée à l'écran avant l'appel). */
  async watchRewarded(placement: RewardedPlacement, item: string | null = null): Promise<RewardedResult> {
    const s = await this.status(true);
    if (!this.usable(s) || !s.placements[placement]?.enabled || !(await this.init(s))) return { kind: 'unavailable' };
    let session: AdSession;
    try {
      session = await this.api.start(placement, this.platform, item, null);
    } catch (e) {
      return { kind: 'error', code: economyErrorCode(e) };
    }
    const shown = await this.provider.showRewarded(placement, session.session_id);
    if (shown.started) await this.log({ platform: this.platform, placement, event: 'video_started', sessionId: session.session_id });
    if (shown.outcome === 'error') {
      await this.log({ platform: this.platform, placement, event: 'error', sessionId: session.session_id, code: shown.code ?? 'provider_error' });
    }
    if (shown.outcome !== 'completed') return { kind: 'not_completed' };
    await this.log({ platform: this.platform, placement, event: 'video_completed', sessionId: session.session_id });
    const attempts = Math.max(1, this.options.claimAttempts ?? 6);
    for (let i = 0; i < attempts; i++) {
      try {
        const result = await this.api.claim(session.session_id);
        this.statusCache = null;
        return { kind: 'rewarded', result };
      } catch (e) {
        const code = economyErrorCode(e);
        if (code !== 'ad_not_verified') return { kind: 'error', code };
        if (i < attempts - 1) await this.sleep(this.options.claimDelayMs ?? 1500);
      }
    }
    return { kind: 'not_verified' };
  }

  /**
   * Transition naturelle (après des résultats, entre deux destinations, fin de séquence) :
   * interstitielle éventuelle, selon la règle locale puis le serveur. Jamais d'erreur visible.
   */
  async transition(trigger: AdTrigger, nextScreen: string): Promise<boolean> {
    const s = this.statusCache ?? (await this.status());
    const c = s?.placements.interstitial;
    const decision = decideInterstitial(this.inter, trigger, nextScreen, {
      enabled: this.usable(s) && !!c?.enabled,
      everyN: c?.every_n_transitions ?? null,
      minIntervalSeconds: c?.min_interval_seconds ?? null,
    }, this.now());
    if (!decision.show || !s || !(await this.init(s))) return false;
    let session: AdSession;
    try {
      session = await this.api.start('interstitial', this.platform, null, trigger);
    } catch {
      return false; // plafond, délai, partie en cours… : le serveur a refusé, rien n'est affiché
    }
    const r = await this.provider.showInterstitial(session.session_id);
    if (r.outcome === 'shown') {
      markInterstitialShown(this.inter, this.now());
      await this.log({ platform: this.platform, placement: 'interstitial', event: 'interstitial_shown', sessionId: session.session_id });
      return true;
    }
    if (r.outcome === 'error') {
      await this.log({ platform: this.platform, placement: 'interstitial', event: 'error', sessionId: session.session_id, code: r.code ?? 'provider_error' });
    }
    return false;
  }

  /**
   * Remplit les emplacements réservés d'un écran (`[data-ad-slot]`) : au plus UN par écran,
   * seulement si l'écran est autorisé. Sans publicité, l'emplacement reste masqué (aucun vide).
   */
  async mountDisplays(root: ParentNode, screen: string): Promise<DisplayHandle[]> {
    const slots = [...root.querySelectorAll<HTMLElement>('[data-ad-slot]')];
    if (!slots.length) return [];
    const s = this.statusCache ?? (await this.status());
    if (!this.usable(s) || !(await this.init(s))) return [];
    const handles: DisplayHandle[] = [];
    for (const slot of slots.slice(0, 1)) {
      const kind = slot.dataset.adSlot === 'native' ? 'native' : 'banner';
      if (!displayAllowed(screen, kind === 'native' ? s.native_screens : s.banner_screens)) continue;
      const box = slot.querySelector<HTMLElement>('.ad-slot-content') ?? slot;
      const h = await this.provider.display(kind, screen, box);
      if (h.shown) {
        slot.hidden = false;
        handles.push(h);
        await this.log({ platform: this.platform, placement: kind, event: 'impression', screen });
      }
    }
    return handles;
  }
}
