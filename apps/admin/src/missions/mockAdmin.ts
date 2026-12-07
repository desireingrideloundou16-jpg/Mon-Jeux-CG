import { roleAtLeast, type AdminRole } from '@jcc/shared';
import type { EconomyStatus, MissionInput, MissionRecord, MissionsAdmin } from './admin';

const ITEMS = ['fifty_fifty', 'hint'];

/** Mode simulé (développement) : mêmes refus principaux que la base, données en mémoire. */
export class MockMissionsAdmin implements MissionsAdmin {
  private seq = 0;
  private readonly rows: MissionRecord[] = [];
  constructor(private readonly role: () => AdminRole | null) {}

  private need(min: AdminRole) {
    if (!roleAtLeast(this.role(), min)) throw Object.assign(new Error('forbidden'), { code: '42501' });
  }
  async list() {
    this.need('moderator');
    return structuredClone(this.rows);
  }
  async save(input: MissionInput, id: string | null) {
    this.need('admin');
    for (const [k, n] of Object.entries(input.rewardItems)) {
      if (n !== 0 && (!ITEMS.includes(k) || !Number.isInteger(n) || n < 1 || n > 100)) throw new Error('mission_invalid_reward');
    }
    if (/^\[(DÉMO|DEMO)\]/.test(input.titleFr) || /^\[DEMO\]/.test(input.titleEn)) throw Object.assign(new Error('demo_content_forbidden'), { code: '42501' });
    const rewardItems = Object.fromEntries(Object.entries(input.rewardItems).filter(([, n]) => n > 0));
    const now = new Date().toISOString();
    if (id) Object.assign(this.rows.find((r) => r.id === id)!, input, { rewardItems, updatedAt: now });
    else this.rows.push({ ...input, rewardItems, id: `mock-mission-${++this.seq}`, updatedAt: now });
  }
  async status(): Promise<EconomyStatus> {
    this.need('moderator');
    // Mode simulé : barèmes « en attente », comme une base fraîchement migrée.
    return { timezone: null, weekStartsOn: 1, dailyRewards: [], lifePrice: null, itemPrices: { fifty_fifty: null, hint: null }, levelThresholds: [], levelRewards: [],
      // Titres posés par la migration 0020 (cahier des charges) ; paliers de série non définis.
      levelTitles: [
        { level: 1, fr: 'Nouveau voyageur', en: 'New traveller' }, { level: 5, fr: 'Explorateur', en: 'Explorer' },
        { level: 10, fr: 'Aventurier', en: 'Adventurer' }, { level: 20, fr: 'Grand connaisseur du Cameroun', en: 'Great connoisseur of Cameroon' },
        { level: 30, fr: 'Ambassadeur du Cameroun', en: 'Ambassador of Cameroon' }, { level: 50, fr: 'Légende du Cameroun', en: 'Legend of Cameroon' },
      ],
      streakMilestones: [] };
  }
}
