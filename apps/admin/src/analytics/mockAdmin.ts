import { roleAtLeast, type AdminRole } from '@jcc/shared';
import type { AdAnalyticsReport, AdPlatformReport, AnalyticsAdmin, AnalyticsReport } from './admin';

/**
 * Mode simulé : aucun événement n'existe en mémoire, donc tous les compteurs sont à zéro et les
 * indicateurs non mesurables à null (jamais de chiffres inventés). Même refus que la base.
 */
export class MockAnalyticsAdmin implements AnalyticsAdmin {
  constructor(private readonly role: () => AdminRole | null) {}
  async ads(days: number): Promise<AdAnalyticsReport> {
    if (!roleAtLeast(this.role(), 'admin')) throw new Error('forbidden');
    const empty = (): AdPlatformReport => ({
      provider: null,
      mode: 'test',
      verified: { sessions: {}, verifications: 0, rewards: {} },
      declared: { impressions: 0, video_started: 0, video_completed: 0, interstitial_shown: 0, errors: [] },
      revenue: null,
    });
    return { days: Math.min(Math.max(Math.trunc(days) || 30, 1), 365), audience: null, age_declarations: {}, platforms: { web: empty(), android: empty() } };
  }
  async report(days: number): Promise<AnalyticsReport> {
    if (!roleAtLeast(this.role(), 'admin')) throw new Error('forbidden');
    const d = Math.min(Math.max(Math.trunc(days) || 30, 7), 365);
    const today = new Date().toISOString().slice(0, 10);
    const day = (i: number) => new Date(Date.parse(today) - i * 86_400_000).toISOString().slice(0, 10);
    return {
      generated_at: new Date().toISOString(),
      timezone: 'Africa/Douala',
      today,
      from: day(d - 1),
      days: d,
      acquisition: { accounts_total: 0, accounts_confirmed: 0, profiles_total: 0, signups_completed: 0, signups_by_region: [] },
      engagement: {
        dau: 0, wau: 0, mau: 0,
        daily: Array.from({ length: d }, (_, i) => ({ day: day(d - 1 - i), active: 0, games: 0 })),
        games_finished: 0, players_with_games: 0, games_per_player: null, avg_game_seconds: null,
        by_mode: [], top_destinations: [], by_category: [],
      },
      retention: {
        cohorts: [1, 7, 30].map((n) => ({ day_n: n, cohort: 0, retained: 0 })),
        active_streaks: [],
        rewards_claimed: { daily: 0, missions: 0, comeback: 0, collections: 0, collective: 0 },
      },
      quality: {
        first_games: 0, first_games_passed: 0, games_abandoned: 0, games_expired: 0,
        question_reports: 0, question_reports_open: 0, player_reports: 0, player_reports_open: 0,
        errors: [], exit_screens: [],
      },
      monetization: { provider: null, ads_offered: 0, ads_verified: 0, ads_rewarded: 0, revenue: null },
    };
  }
}
