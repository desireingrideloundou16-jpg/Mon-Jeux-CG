import type { Bilingual } from './geography';
import type { AttemptSummary } from './quiz';
import type { Reward } from './economy';

/** Classements, saisons, ligues, tournois et Hall of Fame (migration 0015). */
export const LEADERBOARD_PERIODS = ['weekly', 'season', 'all_time'] as const;
export type LeaderboardPeriod = (typeof LEADERBOARD_PERIODS)[number];
export const LEADERBOARD_SCOPES = ['national', 'regional', 'league'] as const;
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
  /** Classement de ligue : ligue du joueur (0021). */
  league?: League | null;
  category_key: string | null;
  total?: number;
  entries: LeaderboardEntry[];
  /** previous_rank : rang sur la période précédente (semaine ou saison), null si non classé. */
  me: { rank: number; points: number; previous_rank?: number | null } | null;
  server_now: string;
}

/** Classement collectif des 10 régions (0021) : moyenne des N meilleurs joueurs de chaque région. */
export type RegionLeaderboard =
  | { enabled: false; period: LeaderboardPeriod }
  | {
      enabled: true;
      period: LeaderboardPeriod;
      period_key: string;
      starts_at: string | null;
      ends_at: string | null;
      category_key: string | null;
      top_n: number;
      min_players: number;
      my_region: string;
      server_now: string;
      regions: { rank: number | null; region_code: string; players: number; counted: number; points: number; score: number; eligible: boolean; best: string | null }[];
    };
export type LeagueMovement = 'promoted' | 'maintained' | 'relegated';
export interface SeasonTheme {
  theme: (typeof SEASON_THEMES)[number];
  category_key: string | null;
  name: Bilingual;
  description: Bilingual;
}

export type SeasonStatus =
  | { enabled: false; starts_at: string | null; length_days: number; league?: League }
  | {
      enabled: true;
      number: number;
      starts_at: string;
      ends_at: string;
      server_now: string;
      length_days: number;
      points: number;
      rank: number | null;
      /** Ligue détenue (Bronze au départ). */
      league: League | null;
      /** Points de saison pour monter / pour rester (null : non défini ou sans objet). */
      promotion_points?: number | null;
      maintenance_points?: number | null;
      projection?: LeagueMovement;
      movements_enabled?: { promotion: boolean; relegation: boolean };
      /** min_points null tant que les seuils des ligues ne sont pas définis. */
      leagues: { key: League; min_points: number | null; maintenance?: number | null; reward: Reward | null }[];
      theme?: SeasonTheme | null;
      events?: { id: string; kind: TournamentKind; name: Bilingual; starts_at: string; ends_at: string; state: TournamentState }[];
      history?: { season: number; from: League; to: League; movement: LeagueMovement; points: number }[];
      previous: {
        number: number;
        points: number;
        national_rank: number;
        regional_rank: number;
        league: League | null;
        movement?: LeagueMovement | null;
        to_league?: League | null;
      } | null;
    };
export interface SeasonArchiveList {
  seasons: {
    number: number;
    starts_at: string;
    ends_at: string;
    theme: SeasonTheme | null;
    players: number;
    champion: { pseudonym: string; region_code: string; points: number } | null;
    mine: { points: number; national_rank: number; regional_rank: number; league: League | null; movement: LeagueMovement | null; to_league: League | null } | null;
  }[];
}
export interface SeasonArchive {
  number: number;
  theme: SeasonTheme | null;
  entries: { rank: number; pseudonym: string; region_code: string; points: number; league: League | null; me: boolean }[];
}

export const TOURNAMENT_KINDS = ['tournament', 'regional_championship', 'cup', 'interregional'] as const;
export type TournamentKind = (typeof TOURNAMENT_KINDS)[number];
export type TournamentState = 'draft' | 'upcoming' | 'open' | 'knockout' | 'finished' | 'closed';
export const SEASON_THEMES = ['general', 'history', 'culture', 'sport', 'regions'] as const;
export type TournamentFormat = 'single' | 'knockout';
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
  format?: TournamentFormat;
  bracket_size?: number | null;
  round_hours?: number | null;
  edition?: number | null;
  champion_badge?: { key: string; kind: 'badge' | 'trophy'; name: Bilingual } | null;
  in_bracket?: boolean;
  eliminated?: boolean;
  /** Match de tableau à jouer (élimination directe). */
  my_match?: { id: string; round: number; deadline: string; duel_id: string | null; duel_status: string | null; opponent: string | null; attempt: AttemptSummary | null } | null;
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
  /** rank null : joueur encore en lice dans le tableau ; round_reached : tour atteint. */
  entries: { rank: number | null; pseudonym: string; region_code: string; score: number; correct: number; duration_ms: number; round_reached?: number; me: boolean }[];
  regions: { rank: number; region_code: string; points: number; players: number }[] | null;
  qualification?: { rank: number; pseudonym: string; region_code: string; score: number; correct: number; me: boolean }[] | null;
  rounds?: number | null;
  matches?: TournamentMatch[] | null;
}
export interface TournamentMatch {
  id: string;
  round: number;
  slot: number;
  deadline: string;
  a: string | null;
  b: string | null;
  seed_a: number | null;
  seed_b: number | null;
  winner: string | null;
  status: string | null;
  decided_by: string | null;
  score_a: number | null;
  score_b: number | null;
  me: boolean;
}

export const HONORARY_TITLE_KEYS = ['historian', 'geography_master', 'sport_expert', 'music_memory', 'cultural_ambassador', 'film_buff', 'legend', 'cup_champion'] as const;
export type HonoraryTitleKey = (typeof HONORARY_TITLE_KEYS)[number];
export interface HonoraryTitle {
  key: HonoraryTitleKey;
  criterion: 'category' | 'titles' | 'cup_champion';
  name: Bilingual;
  description: Bilingual;
  category_key: string | null;
  min_correct: number | null;
  min_accuracy: number | null;
  min_titles: number | null;
  /** Critères définis : attribution automatique active. */
  enabled: boolean;
  holders_count: number;
  holders: { pseudonym: string; region_code: string; awarded_at: string }[];
  mine: { awarded_at: string | null; progress: { correct?: number; answered?: number; titles?: number } | null };
}
export interface HallOfFame {
  seasons: {
    number: number;
    theme?: SeasonTheme | null;
    starts_at: string;
    ends_at: string;
    national: { rank: number; pseudonym: string; region_code: string; points: number }[] | null;
    regional: { region_code: string; pseudonym: string; points: number }[] | null;
  }[];
  tournaments: {
    id: string;
    kind: TournamentKind;
    format?: TournamentFormat;
    edition?: number | null;
    name: Bilingual;
    ends_at: string;
    region_code: string | null;
    champions: { rank: number; pseudonym: string; region_code: string; score: number }[] | null;
  }[];
  titles?: { key: HonoraryTitleKey; name: Bilingual; holders: { pseudonym: string; region_code: string; awarded_at: string }[] | null }[];
}
