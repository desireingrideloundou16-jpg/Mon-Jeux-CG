import type { Bilingual } from './geography';
import type { AttemptSummary } from './quiz';
import type { Reward } from './economy';

/** Classements, saisons, ligues, tournois et Hall of Fame (migration 0015). */
export const LEADERBOARD_PERIODS = ['weekly', 'season', 'all_time'] as const;
export type LeaderboardPeriod = (typeof LEADERBOARD_PERIODS)[number];
export const LEADERBOARD_SCOPES = ['national', 'regional'] as const;
export type LeaderboardScope = (typeof LEADERBOARD_SCOPES)[number];
export const LEAGUES = ['bronze', 'silver', 'gold', 'platinum', 'diamond', 'legend'] as const;
export type League = (typeof LEAGUES)[number];

export interface LeaderboardEntry {
  rank: number;
  pseudonym: string;
  region_code: string;
  points: number;
  me: boolean;
}
export interface Leaderboard {
  period: LeaderboardPeriod;
  period_key: string;
  starts_at: string | null;
  ends_at: string | null;
  scope: LeaderboardScope;
  region_code: string | null;
  category_key: string | null;
  entries: LeaderboardEntry[];
  me: { rank: number; points: number } | null;
  server_now: string;
}

export type SeasonStatus =
  | { enabled: false; starts_at: string | null; length_days: number }
  | {
      enabled: true;
      number: number;
      starts_at: string;
      ends_at: string;
      server_now: string;
      length_days: number;
      points: number;
      rank: number | null;
      league: League | null;
      /** Vide tant que les seuils des ligues ne sont pas définis. */
      leagues: { key: League; min_points: number; reward: Reward | null }[];
      previous: { number: number; points: number; national_rank: number; regional_rank: number; league: League | null } | null;
    };

export const TOURNAMENT_KINDS = ['tournament', 'regional_championship', 'cup', 'interregional'] as const;
export type TournamentKind = (typeof TOURNAMENT_KINDS)[number];
export type TournamentState = 'draft' | 'upcoming' | 'open' | 'finished' | 'closed';
export interface TournamentReward {
  rank_from: number;
  rank_to: number;
  xp?: number;
  coins?: number;
  items?: Record<string, number>;
}
export interface TournamentView {
  id: string;
  kind: TournamentKind;
  name: Bilingual;
  description: Bilingual;
  region_code: string | null;
  category_key: string | null;
  question_count: number;
  starts_at: string;
  ends_at: string;
  max_participants: number | null;
  region_top_n: number | null;
  qualifiers_per_tournament: number | null;
  rewards: TournamentReward[];
  state: TournamentState;
  participants: number;
  joined: boolean;
  eligible: boolean;
  attempt: AttemptSummary | null;
  my_rank: number | null;
}
export interface TournamentList {
  server_now: string;
  tournaments: TournamentView[];
}
export interface TournamentStandings {
  tournament: TournamentView;
  entries: { rank: number; pseudonym: string; region_code: string; score: number; correct: number; duration_ms: number; me: boolean }[];
  regions: { rank: number; region_code: string; points: number; players: number }[] | null;
}
export interface HallOfFame {
  seasons: {
    number: number;
    starts_at: string;
    ends_at: string;
    national: { rank: number; pseudonym: string; region_code: string; points: number }[] | null;
    regional: { region_code: string; pseudonym: string; points: number }[] | null;
  }[];
  tournaments: {
    id: string;
    kind: TournamentKind;
    name: Bilingual;
    ends_at: string;
    region_code: string | null;
    champions: { rank: number; pseudonym: string; region_code: string; score: number }[] | null;
  }[];
}
