import type { LivesState } from './quiz';

/**
 * Publicité sur deux plateformes (migration 0030) : jeu web et application Android.
 * Le serveur fait foi (régie de la plateforme, audience, plafonds, délais, récompense) ;
 * ces types décrivent seulement ce qu'il renvoie.
 */
export const AD_PLATFORMS = ['web', 'android'] as const;
export type AdPlatform = (typeof AD_PLATFORMS)[number];

export const REWARDED_PLACEMENTS = ['rewarded_life', 'rewarded_coins', 'rewarded_aid'] as const;
export type RewardedPlacement = (typeof REWARDED_PLACEMENTS)[number];
export type SessionPlacement = RewardedPlacement | 'interstitial';
export type DisplayPlacement = 'banner' | 'native';

/** Écrans où une bannière ou une publicité native peut apparaître (jamais quiz ni duel). */
export const AD_DISPLAY_SCREENS = ['home', 'menu', 'map', 'shop', 'results'] as const;
export type AdDisplayScreen = (typeof AD_DISPLAY_SCREENS)[number];

/** Transitions naturelles où une interstitielle peut être demandée. */
export const AD_TRIGGERS = ['results', 'between_destinations', 'sequence_end'] as const;
export type AdTrigger = (typeof AD_TRIGGERS)[number];

export const AGE_BANDS = ['under_13', '13_15', '16_17', '18_plus'] as const;
export type AgeBand = (typeof AGE_BANDS)[number];

export type AdEventKind = 'impression' | 'video_started' | 'video_completed' | 'interstitial_shown' | 'error';
export type AdMode = 'test' | 'production';

/** Paramètres de traitement à transmettre au SDK (enfants, consentement, contenu). */
export interface AdTreatment {
  audience: 'children' | 'mixed' | 'adults' | null;
  age_band: AgeBand | null;
  /** Audience mixte sans âge déclaré : écran d'âge neutre avant toute publicité. */
  age_gate_required: boolean;
  child_directed: boolean;
  under_age_of_consent: boolean;
  max_ad_content_rating: 'G' | 'PG' | 'T' | 'MA';
  /** Autorisé par le serveur ; le consentement de l'appareil (CMP) reste en plus obligatoire. */
  personalized_allowed: boolean;
}

export interface AdReward {
  lives?: number;
  coins?: number;
  items?: Record<string, number>;
}

export interface AdPlacementState {
  enabled: boolean;
  daily_cap: number | null;
  used_today: number;
  /** Récompense ANNONCÉE avant le visionnage (null si l'emplacement est fermé). */
  reward: { lives: number; max_lives: number } | { coins: number } | { items: string[] } | null;
  min_interval_seconds: number | null;
  every_n_transitions: number | null;
}

export interface AdPlatformStatus {
  platform: AdPlatform;
  enabled: boolean;
  provider: string | null;
  mode: AdMode;
  treatment: AdTreatment;
  lives: LivesState;
  placements: Record<SessionPlacement, AdPlacementState>;
  banner_screens: AdDisplayScreen[];
  native_screens: AdDisplayScreen[];
  server_now: string;
}

export interface AdSession {
  session_id: string;
  provider: string;
  platform: AdPlatform;
  placement: SessionPlacement;
  mode: AdMode;
  treatment: AdTreatment;
  reward: AdReward | null;
}

export interface AdClaimResult {
  status: 'ok';
  placement: RewardedPlacement;
  reward: AdReward;
  lives: LivesState;
}
