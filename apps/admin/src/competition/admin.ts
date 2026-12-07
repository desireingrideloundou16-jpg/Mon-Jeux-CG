import type { SupabaseClient } from '@supabase/supabase-js';
import type { HonoraryTitleKey, League, SeasonTheme, TournamentFormat, TournamentKind, TournamentReward, TournamentState, TournamentStandings } from '@jcc/shared';

/**
 * Compétition dans le back-office (migration 0015) : tournois (création et modification par un
 * administrateur, lecture par un modérateur, journalisés par la base), classement d'un tournoi,
 * état des saisons et des ligues (lecture seule ; règles décidées hors interface, §21).
 * Migration 0021 : format à élimination directe (tableau, durée des tours, édition, trophée du
 * champion), thèmes des saisons, état des règles des ligues, des régions, du direct et des titres.
 */
export interface TournamentInput {
  kind: TournamentKind;
  nameFr: string;
  nameEn: string;
  descriptionFr: string | null;
  descriptionEn: string | null;
  regionCode: string | null;
  categoryKey: string | null;
  questionCount: number;
  startsAt: string;
  endsAt: string;
  maxParticipants: number | null;
  qualifierIds: string[];
  qualifiersPerTournament: number | null;
  regionTopN: number | null;
  rewards: TournamentReward[];
  isPublished: boolean;
  format: TournamentFormat;
  bracketSize: number | null;
  roundHours: number | null;
  edition: number | null;
  championBadge: string | null;
}
export interface TournamentRecord extends TournamentInput {
  id: string;
  started: boolean;
  closedAt: string | null;
  updatedAt: string;
}
export interface CompetitionStatus {
  seasonStart: string | null;
  lengthDays: number;
  leagueThresholds: number[];
  leaguesDefined: boolean;
  leagueRewards: Record<string, { xp?: number; coins?: number; items?: Record<string, number> }>;
  currentSeason: { number: number; startsAt: string; endsAt: string } | null;
  closedSeasons: number;
  tournaments: Record<string, { state: TournamentState; participants: number; played: number; matches: number; matchesDone: number }>;
  maintenancePoints: number[];
  relegationDefined: boolean;
  regional: { topN: number | null; minPlayers: number | null };
  liveDuel: { enabled: boolean; inviteSeconds: number | null; countdownSeconds: number | null; maxDurationSeconds: number | null; speedMaxRatio: number };
  titleRules: Record<string, { category?: string; min_correct?: number | null; min_accuracy?: number | null; min_titles?: number | null }>;
  titles: { key: HonoraryTitleKey; nameFr: string; criterion: string; holders: number }[];
  leagueCounts: Partial<Record<League, number>>;
  themes: SeasonThemeRecord[];
}
export interface SeasonThemeRecord {
  seasonNumber: number;
  theme: SeasonTheme['theme'];
  categoryKey: string | null;
  nameFr: string;
  nameEn: string;
  descriptionFr: string | null;
  descriptionEn: string | null;
}

export interface CompetitionAdmin {
  list(): Promise<TournamentRecord[]>;
  save(input: TournamentInput, id: string | null): Promise<void>;
  status(): Promise<CompetitionStatus>;
  standings(id: string): Promise<TournamentStandings>;
  saveTheme(theme: SeasonThemeRecord): Promise<void>;
}

export const COMPETITION_ADMIN_ERRORS = ['forbidden', 'tournament_invalid_reward', 'tournament_started', 'demo_content_forbidden', 'season_closed', 'invalid_data', 'unknown'] as const;
export type CompetitionAdminError = (typeof COMPETITION_ADMIN_ERRORS)[number];

export function competitionAdminErrorCode(e: unknown): CompetitionAdminError {
  const err = e as { code?: string; message?: string } | null;
  const msg = String(err?.message ?? e ?? '');
  if (msg.includes('demo_content_forbidden')) return 'demo_content_forbidden';
  if (msg.includes('tournament_invalid_reward')) return 'tournament_invalid_reward';
  if (msg.includes('tournament_started')) return 'tournament_started';
  if (msg.includes('season_closed')) return 'season_closed';
  if (err?.code === '42501' || /row-level security|forbidden/i.test(msg)) return 'forbidden';
  if (err?.code?.startsWith('23') || err?.code?.startsWith('22')) return 'invalid_data';
  return 'unknown';
}

const COLUMNS =
  'id, kind, name_fr, name_en, description_fr, description_en, region_code, category_key, question_count, starts_at, ends_at, max_participants, qualifier_ids, qualifiers_per_tournament, region_top_n, rewards, is_published, question_ids, closed_at, updated_at, format, bracket_size, round_hours, edition, champion_badge';
type Row = Record<string, unknown>;

export function toTournament(r: Row): TournamentRecord {
  return {
    id: String(r.id),
    kind: r.kind as TournamentKind,
    nameFr: String(r.name_fr),
    nameEn: String(r.name_en),
    descriptionFr: (r.description_fr as string | null) ?? null,
    descriptionEn: (r.description_en as string | null) ?? null,
    regionCode: (r.region_code as string | null) ?? null,
    categoryKey: (r.category_key as string | null) ?? null,
    questionCount: Number(r.question_count),
    startsAt: String(r.starts_at),
    endsAt: String(r.ends_at),
    maxParticipants: (r.max_participants as number | null) ?? null,
    qualifierIds: (r.qualifier_ids as string[] | null) ?? [],
    qualifiersPerTournament: (r.qualifiers_per_tournament as number | null) ?? null,
    regionTopN: (r.region_top_n as number | null) ?? null,
    rewards: (r.rewards as TournamentReward[] | null) ?? [],
    isPublished: r.is_published === true,
    format: r.format === 'knockout' ? 'knockout' : 'single',
    bracketSize: (r.bracket_size as number | null) ?? null,
    roundHours: (r.round_hours as number | null) ?? null,
    edition: (r.edition as number | null) ?? null,
    championBadge: (r.champion_badge as string | null) ?? null,
    started: Array.isArray(r.question_ids),
    closedAt: (r.closed_at as string | null) ?? null,
    updatedAt: String(r.updated_at),
  };
}

export const toTournamentRow = (i: TournamentInput) => ({
  kind: i.kind,
  name_fr: i.nameFr.trim(),
  name_en: i.nameEn.trim(),
  description_fr: i.descriptionFr?.trim() || null,
  description_en: i.descriptionEn?.trim() || null,
  region_code: i.kind === 'regional_championship' ? i.regionCode : null,
  category_key: i.categoryKey || null,
  question_count: i.questionCount,
  starts_at: i.startsAt,
  ends_at: i.endsAt,
  max_participants: i.maxParticipants,
  qualifier_ids: i.kind === 'cup' ? i.qualifierIds : [],
  qualifiers_per_tournament: i.kind === 'cup' ? i.qualifiersPerTournament : null,
  region_top_n: i.kind === 'interregional' ? i.regionTopN : null,
  rewards: i.rewards,
  is_published: i.isPublished,
  format: i.format,
  bracket_size: i.format === 'knockout' ? i.bracketSize : null,
  round_hours: i.format === 'knockout' ? i.roundHours : null,
  edition: i.edition,
  champion_badge: i.championBadge || null,
});

const nums = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is number => typeof x === 'number') : []);
const numOrNull = (v: unknown) => (typeof v === 'number' ? v : null);

export function toCompetitionStatus(d: Row): CompetitionStatus {
  const rules = (d.season_rules ?? {}) as Row;
  const cur = d.current_season as Row | null;
  return {
    seasonStart: typeof rules.start_at === 'string' ? rules.start_at : null,
    lengthDays: typeof rules.length_days === 'number' ? rules.length_days : 30,
    leagueThresholds: nums(rules.league_thresholds),
    leaguesDefined: d.leagues_defined === true,
    leagueRewards: (rules.league_rewards ?? {}) as CompetitionStatus['leagueRewards'],
    currentSeason: cur ? { number: Number(cur.number), startsAt: String(cur.starts_at), endsAt: String(cur.ends_at) } : null,
    closedSeasons: Number(d.closed_seasons ?? 0),
    tournaments: Object.fromEntries(
      ((d.tournaments ?? []) as Row[]).map((t) => [
        String(t.id),
        { state: t.state as TournamentState, participants: Number(t.participants), played: Number(t.played), matches: Number(t.matches ?? 0), matchesDone: Number(t.matches_done ?? 0) },
      ]),
    ),
    maintenancePoints: nums(((d.league_rules ?? {}) as Row).maintenance_points),
    relegationDefined: d.relegation_defined === true,
    regional: { topN: numOrNull(((d.regional_ranking_rules ?? {}) as Row).top_n), minPlayers: numOrNull(((d.regional_ranking_rules ?? {}) as Row).min_players) },
    liveDuel: (() => {
      const l = (d.live_duel_rules ?? {}) as Row;
      return {
        enabled: d.live_duels_enabled === true,
        inviteSeconds: numOrNull(l.invite_seconds),
        countdownSeconds: numOrNull(l.countdown_seconds),
        maxDurationSeconds: numOrNull(l.max_duration_seconds),
        speedMaxRatio: typeof l.speed_max_ratio === 'number' ? l.speed_max_ratio : 0,
      };
    })(),
    titleRules: (d.honorary_title_rules ?? {}) as CompetitionStatus['titleRules'],
    titles: ((d.titles ?? []) as Row[]).map((t) => ({ key: t.key as HonoraryTitleKey, nameFr: String(t.name_fr), criterion: String(t.criterion), holders: Number(t.holders ?? 0) })),
    leagueCounts: (d.league_counts ?? {}) as CompetitionStatus['leagueCounts'],
    themes: ((d.themes ?? []) as Row[]).map((t) => ({
      seasonNumber: Number(t.season_number),
      theme: t.theme as SeasonThemeRecord['theme'],
      categoryKey: (t.category_key as string | null) ?? null,
      nameFr: String(t.name_fr),
      nameEn: String(t.name_en),
      descriptionFr: (t.description_fr as string | null) ?? null,
      descriptionEn: (t.description_en as string | null) ?? null,
    })),
  };
}

export class SupabaseCompetitionAdmin implements CompetitionAdmin {
  constructor(private readonly client: SupabaseClient) {}

  async list() {
    const { data, error } = await this.client.from('tournaments').select(COLUMNS).order('starts_at', { ascending: false });
    if (error) throw error;
    return (data as Row[]).map(toTournament);
  }
  async save(input: TournamentInput, id: string | null) {
    const q = id
      ? this.client.from('tournaments').update(toTournamentRow(input)).eq('id', id).select('id')
      : this.client.from('tournaments').insert(toTournamentRow(input)).select('id');
    const { data, error } = await q;
    if (error) throw error;
    if (!data?.length) throw Object.assign(new Error('forbidden'), { code: '42501' });
  }
  async status() {
    const { data, error } = await this.client.rpc('admin_competition_status');
    if (error) throw error;
    return toCompetitionStatus(data as Row);
  }
  async standings(id: string) {
    const { data, error } = await this.client.rpc('tournament_standings', { p_id: id, p_limit: 200 });
    if (error) throw error;
    return data as TournamentStandings;
  }
  async saveTheme(th: SeasonThemeRecord) {
    const { error } = await this.client.rpc('admin_season_theme_save', {
      p_number: th.seasonNumber,
      p_theme: th.theme,
      p_category: th.categoryKey ?? '',
      p_name_fr: th.nameFr,
      p_name_en: th.nameEn,
      p_description_fr: th.descriptionFr,
      p_description_en: th.descriptionEn,
    });
    if (error) throw error;
  }
}
