import type { Bilingual } from './geography';
import type { LivesState } from './quiz';

/**
 * Économie du joueur (migration 0012) : inventaire, boutique en Quiz Coins, bonus en partie,
 * récompense quotidienne, missions et historique. Le serveur fait foi : ces types décrivent
 * seulement ce qu'il renvoie. Les barèmes non définis (§21) désactivent les fonctions.
 */
export const ITEM_KEYS = ['fifty_fifty', 'hint'] as const;
export type ItemKey = (typeof ITEM_KEYS)[number];

export interface InventoryItem {
  item_key: string;
  name: Bilingual;
  quantity: number;
}
export interface ShopCatalog {
  coins: number;
  /** null : les vies ne sont pas en vente (prix non défini). */
  life_price_coins: number | null;
  /** Seuls les objets dont le prix est défini sont listés. */
  items: { item_key: string; name: Bilingual; price_coins: number }[];
}
export interface BuyResult {
  status: 'ok' | 'already_done';
  coins: number;
  lives?: LivesState;
}
export interface Reward {
  xp?: number;
  coins?: number;
  items?: Record<string, number>;
}
export type DailyStatus =
  | { enabled: false }
  | { enabled: true; day: string; claimed_today: boolean; streak: number; reward: Reward | null; next_reset_at: string; server_now: string };

export type MissionMetric = 'correct_answers' | 'attempts_played' | 'destinations_completed' | 'daily_claims';
export interface PlayerMission {
  id: string;
  period: 'daily' | 'weekly';
  metric: MissionMetric;
  target: number;
  title: Bilingual;
  reward: { xp: number; coins: number; items: Record<string, number> };
  progress: number;
  claimed: boolean;
  resets_at: string;
}
export type MissionsStatus = { enabled: false; missions: [] } | { enabled: true; server_now: string; missions: PlayerMission[] };

export interface BonusResult {
  item_key: string;
  position: number;
  removed_options: string[];
  hint: Bilingual | null;
  remaining?: number;
}
export interface Transaction {
  id: string;
  kind: 'xp' | 'coins' | 'item';
  item_key: string | null;
  amount: number;
  reason: string;
  created_at: string;
}

export const ECONOMY_ERRORS = [
  'not_authenticated',
  'profile_not_found',
  'invalid_request',
  'not_for_sale',
  'insufficient_coins',
  'lives_full',
  'item_unknown',
  'item_unavailable',
  'bonus_too_late',
  'bonus_not_applicable',
  'question_not_served',
  'attempt_not_found',
  'daily_disabled',
  'daily_already_claimed',
  'calendar_undefined',
  'mission_not_found',
  'mission_already_claimed',
  'mission_incomplete',
  // Migration 0018
  'challenge_not_found',
  'challenge_not_claimable',
  'comeback_disabled',
  'no_comeback_offer',
  'collection_not_found',
  'collection_already_claimed',
  'collection_incomplete',
  // Vie contre publicité vérifiée (migration 0018)
  'ads_disabled',
  'ad_not_verified',
  'ad_already_used',
  'ad_daily_cap',
] as const;
export type EconomyError = (typeof ECONOMY_ERRORS)[number] | 'network' | 'unknown';

export function economyErrorCode(error: unknown): EconomyError {
  if (error instanceof TypeError) return 'network';
  const raw = (error as { message?: unknown } | null)?.message;
  const message = typeof raw === 'string' ? raw : String(error ?? '');
  if (/failed to fetch|network/i.test(message)) return 'network';
  return [...ECONOMY_ERRORS].sort((a, b) => b.length - a.length).find((c) => message.includes(c)) ?? 'unknown';
}

/** Raisons connues du journal (affichage de l'historique) ; les autres s'affichent telles quelles. */
export const TRANSACTION_REASONS = [
  'destination_first_pass',
  'shop_purchase',
  'life_purchase',
  'quiz_bonus_used',
  'daily_reward',
  'mission_reward',
  'daily_challenge',
  'duel_win',
  'level_reward',
  'season_reward',
  'tournament_reward',
  'collective_reward',
  'comeback_reward',
  'collection_reward',
  'minigame_reward',
] as const;
