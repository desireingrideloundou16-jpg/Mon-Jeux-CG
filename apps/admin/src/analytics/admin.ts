import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * Indicateurs du back-office (migration 0024) : agrégats calculés par la base à partir des seuls
 * événements réellement enregistrés. Lecture réservée aux administrateurs. Un indicateur non
 * mesuré vaut null et s'affiche comme tel ; aucune valeur n'est estimée ni complétée ici.
 */
export interface AnalyticsReport {
  generated_at: string;
  timezone: string;
  today: string;
  from: string;
  days: number;
  acquisition: {
    accounts_total: number;
    accounts_confirmed: number;
    profiles_total: number;
    signups_completed: number;
    signups_by_region: { region: string; count: number }[];
  };
  engagement: {
    dau: number;
    wau: number;
    mau: number;
    daily: { day: string; active: number; games: number }[];
    games_finished: number;
    players_with_games: number;
    games_per_player: number | null;
    avg_game_seconds: number | null;
    by_mode: { mode: string; games: number; passed: number }[];
    top_destinations: { slug: string; name_fr: string; name_en: string; games: number; passed: number }[];
    by_category: { category: string; answered: number; correct: number }[];
  };
  retention: {
    cohorts: { day_n: number; cohort: number; retained: number }[];
    active_streaks: { bucket: string; players: number }[];
    rewards_claimed: { daily: number; missions: number; comeback: number; collections: number; collective: number };
  };
  quality: {
    first_games: number;
    first_games_passed: number;
    games_abandoned: number;
    games_expired: number;
    question_reports: number;
    question_reports_open: number;
    player_reports: number;
    player_reports_open: number;
    errors: { code: string; screen: string; count: number }[];
    exit_screens: { screen: string; count: number }[];
  };
  monetization: {
    provider: string | null;
    ads_offered: number | null;
    ads_verified: number;
    ads_rewarded: number;
    revenue: number | null;
  };
}

export const ANALYTICS_WINDOWS = [7, 30, 90, 365] as const;

export interface AnalyticsAdmin {
  report(days: number): Promise<AnalyticsReport>;
}

export class SupabaseAnalyticsAdmin implements AnalyticsAdmin {
  constructor(private readonly client: SupabaseClient) {}
  async report(days: number) {
    const { data, error } = await this.client.rpc('admin_analytics', { p_days: days });
    if (error) throw error;
    return data as AnalyticsReport;
  }
}

/** Part en pourcentage (null si le dénominateur est nul : rien à mesurer). */
export function rate(part: number, total: number): number | null {
  return total > 0 ? Math.round((part / total) * 1000) / 10 : null;
}
