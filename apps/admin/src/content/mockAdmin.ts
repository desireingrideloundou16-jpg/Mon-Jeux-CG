import { roleAtLeast, type AdminRole } from '@jcc/shared';
import { toDashboard, toQuality, type BatchFile, type BatchTransition, type ContentAdmin, type FeaturedCandidate, type FeaturedEntry, type FeaturedSlot, type ImportReport, type AutoCheckReport, type BetaPublishReport, type BetaStatus } from './admin';

const REGIONS = ['AD', 'CE', 'ES', 'EN', 'LT', 'NO', 'NW', 'OU', 'SU', 'SW'];
const forbidden = () => Object.assign(new Error('forbidden'), { code: '42501' });
/** Le mode simulé n'a pas de base : les contrôles et l'import ne sont disponibles qu'avec le backend local ou Supabase. */
const unavailable = () => Object.assign(new Error('mock_unavailable'), { code: 'mock_unavailable' });

/** Mode simulé : base vide (aucun contenu inventé), objectifs « en attente ». */
export class MockContentAdmin implements ContentAdmin {
  constructor(private readonly role: () => AdminRole | null) {}
  private need(r: AdminRole) {
    if (!roleAtLeast(this.role(), r)) throw forbidden();
  }
  async dashboard() {
    this.need('moderator');
    return toDashboard({
      targets: { questions_total: 10000, destinations_total: 170, by_category: {}, by_region: {} },
      questions: { total: 0, bilingual: 0, by_region: REGIONS.map((code) => ({ code, total: 0, validated: 0, published: 0, target: null })) },
      destinations: { total: 0, incomplete: [] },
      plan: { total: 0, by_region: REGIONS.map((code) => ({ code, planned: 0, linked: 0, playable: 0 })) },
      batches: [],
    });
  }
  async quality() {
    this.need('moderator');
    return toQuality({ checked: 0, counts: {}, issues: [] });
  }
  async importBatch(_file: BatchFile, _dryRun: boolean): Promise<ImportReport> {
    this.need('admin');
    throw unavailable();
  }
  async setBatchStatus(_batchId: string, _t: BatchTransition): ReturnType<ContentAdmin['setBatchStatus']> {
    this.need('admin');
    throw unavailable();
  }
  async plan() {
    this.need('moderator');
    return [];
  }
  async updatePlan(): Promise<never> {
    this.need('admin');
    throw unavailable();
  }
  async featured(): Promise<FeaturedEntry[]> {
    this.need('moderator');
    return [];
  }
  async featuredCandidates(): Promise<FeaturedCandidate[]> {
    this.need('moderator');
    return [];
  }
  async setFeatured(_slot: FeaturedSlot, _photoIds: string[]): Promise<FeaturedEntry[]> {
    this.need('admin');
    throw unavailable();
  }
  async betaStatus(): Promise<BetaStatus> {
    this.need('moderator');
    return { enabled: false, published: 0 };
  }
  async setBetaMode(_enabled: boolean): Promise<{ enabled: boolean; withdrawn: number }> {
    this.need('super_admin');
    throw unavailable();
  }
  async betaPublish(_report: AutoCheckReport, _dryRun: boolean): Promise<BetaPublishReport> {
    this.need('super_admin');
    throw unavailable();
  }
}
