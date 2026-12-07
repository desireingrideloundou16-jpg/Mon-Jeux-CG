import type { Bilingual } from './geography';
import type { Reward } from './economy';

/** Défis collectifs, retour, collections de cartes, mini-jeux (migrations 0018 et 0019). */
export type CollectiveMetric = 'correct_answers' | 'attempts_played' | 'destinations_completed';
export interface CollectiveChallenge {
  id: string;
  title: Bilingual;
  description: Bilingual;
  metric: CollectiveMetric;
  target: number;
  region_code: string | null;
  min_contribution: number;
  reward: { xp: number; coins: number; items: Record<string, number> };
  starts_at: string;
  ends_at: string;
  state: 'upcoming' | 'open' | 'ended';
  total: number;
  reached: boolean;
  eligible_region: boolean;
  my_contribution: number;
  claimed: boolean;
  claimable: boolean;
}
export interface CollectiveRankingEntry {
  rank: number;
  pseudonym: string;
  region_code: string;
  contribution: number;
  me: boolean;
}
export interface CollectiveRanking {
  challenge: CollectiveChallenge;
  entries: CollectiveRankingEntry[];
  me: { rank: number; contribution: number } | null;
  participants: number;
  /** Défi national uniquement : contribution de chaque région. */
  regions: { region_code: string; contribution: number }[] | null;
}

export interface ComebackStatus {
  enabled: boolean;
  inactive_days: number | null;
  offer: { id: string; absent_since: string; expires_at: string; days_away: number } | null;
  reward: Reward;
}

export const CARD_TYPES = ['personality', 'monument_site', 'fauna_flora', 'culture_region'] as const;
export type CardType = (typeof CARD_TYPES)[number];
export const CARD_RARITIES = ['common', 'rare', 'epic', 'legendary'] as const;
export type CardRarity = (typeof CARD_RARITIES)[number];
/** reward_granted : carte offerte par une récompense serveur (calendrier quotidien, palier de série). */
export type CardUnlockKind = 'destination_completed' | 'category_correct' | 'level_reached' | 'tournament_played' | 'duel_won' | 'reward_granted';
export interface CollectionCard {
  key: string;
  unlocked: boolean;
  progress: number;
  unlock_kind: CardUnlockKind;
  unlock_ref: string | null;
  unlock_count: number;
  unlock_label: Bilingual | null;
  name: Bilingual;
  description: Bilingual | null;
  image_path: string | null;
  card_type: CardType | null;
  rarity: CardRarity;
  region_code: string | null;
  category: (Bilingual & { key: string }) | null;
}
export interface CollectionView {
  key: string;
  title: Bilingual;
  description: Bilingual;
  reward: { xp: number; coins: number; items: Record<string, number> };
  cards: CollectionCard[];
  unlocked: number;
  total: number;
  claimed: boolean;
}

export const MINIGAME_KEYS = ['mystery_map', 'who_am_i', 'chronology', 'flags_symbols', 'photo', 'true_false'] as const;
export type MinigameKey = (typeof MINIGAME_KEYS)[number];
export interface MinigameEntry {
  key: MinigameKey;
  question_count: number | null;
  available: number;
  enabled: boolean;
  /** Récompense d'une partie menée à son terme (une fois par jour et par mini-jeu). */
  reward: { xp: number; coins: number };
  rewarded_today: boolean;
}
export interface MinigameResult {
  reward: { xp: number; coins: number };
  rewarded_today: boolean;
}

/** Vie contre publicité récompensée : état serveur (désactivé tant qu'aucune régie n'est configurée). */
export interface AdStatus {
  enabled: boolean;
  provider: string | null;
  daily_cap: number | null;
  used_today: number;
}
