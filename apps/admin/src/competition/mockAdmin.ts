import { roleAtLeast, type AdminRole, type TournamentStandings } from '@jcc/shared';
import { toCompetitionStatus, type CompetitionAdmin, type SeasonThemeRecord, type TournamentInput, type TournamentRecord } from './admin';

/** Mode simulé : mêmes refus principaux que la base, données en mémoire, règles « en attente ». */
export class MockCompetitionAdmin implements CompetitionAdmin {
  private seq = 0;
  private readonly rows: TournamentRecord[] = [];
  private readonly themes: SeasonThemeRecord[] = [];
  constructor(private readonly role: () => AdminRole | null) {}

  private need(min: AdminRole) {
    if (!roleAtLeast(this.role(), min)) throw Object.assign(new Error('forbidden'), { code: '42501' });
  }
  async list() {
    this.need('moderator');
    return structuredClone(this.rows);
  }
  async save(input: TournamentInput, id: string | null) {
    this.need('admin');
    if (/^\[(DÉMO|DEMO)\]/.test(input.nameFr) || /^\[DEMO\]/.test(input.nameEn)) throw Object.assign(new Error('demo_content_forbidden'), { code: '42501' });
    if (input.rewards.some((r) => r.rank_from < 1 || r.rank_to < r.rank_from)) throw new Error('tournament_invalid_reward');
    const now = new Date().toISOString();
    if (id) Object.assign(this.rows.find((r) => r.id === id)!, input, { updatedAt: now });
    else this.rows.push({ ...input, id: `mock-tournament-${++this.seq}`, started: false, closedAt: null, updatedAt: now });
  }
  async status() {
    this.need('moderator');
    return toCompetitionStatus({
      season_rules: { start_at: null, length_days: 30, league_thresholds: [], league_rewards: {} },
      leagues_defined: false,
      league_rules: { maintenance_points: [] },
      regional_ranking_rules: { top_n: null, min_players: null },
      live_duel_rules: { invite_seconds: null, countdown_seconds: null, max_duration_seconds: null, speed_max_ratio: 0 },
      honorary_title_rules: {},
      relegation_defined: false,
      live_duels_enabled: false,
      themes: this.themes.map((t) => ({
        season_number: t.seasonNumber, theme: t.theme, category_key: t.categoryKey, name_fr: t.nameFr, name_en: t.nameEn,
        description_fr: t.descriptionFr, description_en: t.descriptionEn,
      })),
      titles: [],
      current_season: null,
      closed_seasons: 0,
      tournaments: this.rows.map((r) => ({ id: r.id, state: r.isPublished ? 'upcoming' : 'draft', participants: 0, played: 0, matches: 0, matches_done: 0 })),
    });
  }
  async saveTheme(theme: SeasonThemeRecord) {
    this.need('admin');
    if (!Number.isInteger(theme.seasonNumber) || theme.seasonNumber < 1) throw Object.assign(new Error('invalid_request'), { code: '22023' });
    const i = this.themes.findIndex((t) => t.seasonNumber === theme.seasonNumber);
    if (i >= 0) this.themes[i] = { ...theme };
    else this.themes.push({ ...theme });
    this.themes.sort((a, b) => a.seasonNumber - b.seasonNumber);
  }
  async standings(id: string): Promise<TournamentStandings> {
    this.need('moderator');
    const r = this.rows.find((x) => x.id === id)!;
    return {
      tournament: {
        id, kind: r.kind, name: { fr: r.nameFr, en: r.nameEn }, description: { fr: r.descriptionFr, en: r.descriptionEn },
        region_code: r.regionCode, category_key: r.categoryKey, question_count: r.questionCount, starts_at: r.startsAt, ends_at: r.endsAt,
        max_participants: r.maxParticipants, region_top_n: r.regionTopN, qualifiers_per_tournament: r.qualifiersPerTournament, rewards: r.rewards,
        state: r.isPublished ? 'upcoming' : 'draft', participants: 0, joined: false, eligible: false, attempt: null, my_rank: null,
      },
      entries: [],
      regions: null,
    };
  }
}
