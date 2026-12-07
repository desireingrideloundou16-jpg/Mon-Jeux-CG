import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  HallOfFame,
  Leaderboard,
  LeaderboardPeriod,
  LeaderboardScope,
  SeasonStatus,
  StartResult,
  TournamentList,
  TournamentStandings,
  TournamentView,
} from '@jcc/shared';

/** Classements, saisons, tournois et Hall of Fame (migration 0015) : lecture et intentions seulement. */
export interface CompetitionApi {
  leaderboard(period: LeaderboardPeriod, scope: LeaderboardScope, region: string | null, category: string | null, limit?: number): Promise<Leaderboard>;
  season(): Promise<SeasonStatus>;
  tournaments(): Promise<TournamentList>;
  join(id: string): Promise<TournamentView>;
  startTournament(id: string, requestId: string): Promise<StartResult>;
  standings(id: string, limit?: number): Promise<TournamentStandings>;
  hallOfFame(): Promise<HallOfFame>;
}

export class SupabaseCompetitionApi implements CompetitionApi {
  constructor(private readonly client: SupabaseClient) {}

  private async call<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
    const { data, error } = await this.client.rpc(fn, args);
    if (error) throw error;
    return data as T;
  }
  leaderboard(period: LeaderboardPeriod, scope: LeaderboardScope, region: string | null, category: string | null, limit = 50) {
    return this.call<Leaderboard>('leaderboard', { p_period: period, p_scope: scope, p_region: region, p_category: category, p_limit: limit });
  }
  season() {
    return this.call<SeasonStatus>('season_status');
  }
  tournaments() {
    return this.call<TournamentList>('tournaments_list');
  }
  join(id: string) {
    return this.call<TournamentView>('tournament_join', { p_id: id });
  }
  startTournament(id: string, requestId: string) {
    return this.call<StartResult>('quiz_start_tournament', { p_id: id, p_request_id: requestId });
  }
  standings(id: string, limit = 50) {
    return this.call<TournamentStandings>('tournament_standings', { p_id: id, p_limit: limit });
  }
  hallOfFame() {
    return this.call<HallOfFame>('hall_of_fame');
  }
}
