import { roleAtLeast, type AdminRole } from '@jcc/shared';
import { toModesStatus, type ModesAdmin } from './admin';

/** Mode simulé : règles « en attente », comme une base fraîchement migrée (aucune valeur inventée). */
export class MockModesAdmin implements ModesAdmin {
  constructor(private readonly role: () => AdminRole | null) {}
  async status() {
    if (!roleAtLeast(this.role(), 'moderator')) throw Object.assign(new Error('forbidden'), { code: '42501' });
    return toModesStatus({
      daily_challenge: { question_count: null, reward_xp: 0, reward_coins: 0 },
      category: { question_count: null, pass_threshold: null },
      duel: { question_count: null, expiry_hours: null, max_pending: null, win_xp: 0, win_coins: 0 },
      timezone: null,
      today: null,
      today_questions: [],
      today_players: 0,
      duels: null,
    });
  }
}
