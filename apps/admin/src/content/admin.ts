import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * Production du contenu (migration 0022) : tableau de suivi, contrôles de qualité, import de lots
 * avec aperçu, actions groupées et catalogue de planification des destinations.
 * Lecture : modérateur et plus. Import, actions groupées et catalogue : administrateur et plus.
 * La base refuse toute validation groupée ; une question (humaine ou IA, migration 0032) n'est
 * validée qu'une par une après ses avis obligatoires : l'interface ne propose donc que la soumission
 * en relecture, la publication de questions déjà validées une par une, et l'archivage.
 */
type Row = Record<string, unknown>;
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : Number(v ?? 0) || 0);
const optNum = (v: unknown) => (v === null || v === undefined || v === '' ? null : num(v));
const str = (v: unknown) => (v === null || v === undefined ? '' : String(v));
const optStr = (v: unknown) => (v === null || v === undefined || v === '' ? null : String(v));
const counts = (v: unknown) => Object.fromEntries(Object.entries((v ?? {}) as Row).map(([k, n]) => [k, num(n)]));

export interface Progress {
  total: number;
  validated: number;
  published: number;
  target: number | null;
}
export interface CategoryProgress extends Progress {
  key: string;
  nameFr: string;
  nameEn: string;
}
export interface RegionProgress extends Progress {
  code: string;
}
export interface IncompleteDestination {
  id: string;
  slug: string;
  nameFr: string;
  region: string;
  status: string;
  missing: string[];
  summary: boolean;
  sourced: boolean;
  coordinatesVerified: boolean;
}
export interface BatchSummary {
  id: string;
  key: string;
  titleFr: string;
  titleEn: string;
  origin: 'human' | 'ai_generated';
  region: string | null;
  category: string | null;
  createdAt: string;
  byStatus: Record<string, number>;
}
export interface ContentDashboard {
  targets: { questionsTotal: number | null; destinationsTotal: number | null };
  questions: {
    total: number;
    bilingual: number;
    byStatus: Record<string, number>;
    byOrigin: Record<string, number>;
    byDifficulty: Record<string, number>;
    byFormat: Record<string, number>;
    byCategory: CategoryProgress[];
    byRegion: RegionProgress[];
    national: number;
    demoExcluded: number;
  };
  destinations: {
    total: number;
    documented: number;
    readyForValidation: number;
    published: number;
    playable: number;
    incomplete: IncompleteDestination[];
    demoExcluded: number;
  };
  plan: { total: number; rejected: number; linked: number; byRegion: { code: string; planned: number; linked: number; playable: number }[] };
  batches: BatchSummary[];
}

export function toDashboard(d: Row): ContentDashboard {
  const targets = (d.targets ?? {}) as Row;
  const q = (d.questions ?? {}) as Row;
  const ds = (d.destinations ?? {}) as Row;
  const p = (d.plan ?? {}) as Row;
  const prog = (r: Row): Progress => ({ total: num(r.total), validated: num(r.validated), published: num(r.published), target: optNum(r.target) });
  return {
    targets: { questionsTotal: optNum(targets.questions_total), destinationsTotal: optNum(targets.destinations_total) },
    questions: {
      total: num(q.total),
      bilingual: num(q.bilingual),
      byStatus: counts(q.by_status),
      byOrigin: counts(q.by_origin),
      byDifficulty: counts(q.by_difficulty),
      byFormat: counts(q.by_format),
      byCategory: ((q.by_category ?? []) as Row[]).map((r) => ({ key: str(r.key), nameFr: str(r.name_fr), nameEn: str(r.name_en), ...prog(r) })),
      byRegion: ((q.by_region ?? []) as Row[]).map((r) => ({ code: str(r.code), ...prog(r) })),
      national: num(q.national),
      demoExcluded: num(q.demo_excluded),
    },
    destinations: {
      total: num(ds.total),
      documented: num(ds.documented),
      readyForValidation: num(ds.ready_for_validation),
      published: num(ds.published),
      playable: num(ds.playable),
      incomplete: ((ds.incomplete ?? []) as Row[]).map((r) => ({
        id: str(r.id), slug: str(r.slug), nameFr: str(r.name_fr), region: str(r.region), status: str(r.status),
        missing: ((r.missing ?? []) as unknown[]).map(String), summary: Boolean(r.summary), sourced: Boolean(r.sourced),
        coordinatesVerified: Boolean(r.coordinates_verified),
      })),
      demoExcluded: num(ds.demo_excluded),
    },
    plan: {
      total: num(p.total),
      rejected: num(p.rejected),
      linked: num(p.linked),
      byRegion: ((p.by_region ?? []) as Row[]).map((r) => ({ code: str(r.code), planned: num(r.planned), linked: num(r.linked), playable: num(r.playable) })),
    },
    batches: ((d.batches ?? []) as Row[]).map((b) => ({
      id: str(b.id), key: str(b.key), titleFr: str(b.title_fr), titleEn: str(b.title_en),
      origin: b.origin === 'human' ? 'human' : 'ai_generated', region: optStr(b.region), category: optStr(b.category),
      createdAt: str(b.created_at), byStatus: counts(b.by_status),
    })),
  };
}

export interface QualityIssue {
  id: string;
  key: string | null;
  prompt: string;
  status: string;
  origin: string;
  kind: string;
  detail: string | null;
}
export interface QualityReport {
  checked: number;
  counts: Record<string, number>;
  issues: QualityIssue[];
}
export const toQuality = (d: Row): QualityReport => ({
  checked: num(d.checked),
  counts: counts(d.counts),
  issues: ((d.issues ?? []) as Row[]).map((r) => ({
    id: str(r.id), key: optStr(r.key), prompt: str(r.prompt), status: str(r.status), origin: str(r.origin), kind: str(r.kind), detail: optStr(r.detail),
  })),
});

export interface ImportItemReport {
  index: number;
  key: string;
  promptFr: string;
  category: string | null;
  difficulty: string | null;
  format: string | null;
  errors: string[];
  warnings: string[];
  similar: { key: string | null; prompt: string; score: number; status: string }[];
}
export interface ImportReport {
  dryRun: boolean;
  ok: boolean;
  imported: number;
  batchExists: boolean;
  origin: string;
  total: number;
  blocking: number;
  warnings: number;
  items: ImportItemReport[];
}
export const toImportReport = (d: Row): ImportReport => ({
  dryRun: Boolean(d.dry_run),
  ok: Boolean(d.ok),
  imported: num(d.imported),
  batchExists: Boolean(d.batch_exists),
  origin: str(d.origin),
  total: num(d.total),
  blocking: num(d.blocking),
  warnings: num(d.warnings),
  items: ((d.items ?? []) as Row[]).map((r) => ({
    index: num(r.index), key: str(r.key), promptFr: str(r.prompt_fr), category: optStr(r.category), difficulty: optStr(r.difficulty),
    format: optStr(r.format), errors: ((r.errors ?? []) as unknown[]).map(String), warnings: ((r.warnings ?? []) as unknown[]).map(String),
    similar: ((r.similar ?? []) as Row[]).map((s) => ({ key: optStr(s.key), prompt: str(s.prompt), score: num(s.score), status: str(s.status) })),
  })),
});

export interface PlanEntry {
  key: string;
  region: string;
  nameFr: string;
  nameEn: string;
  kind: string;
  department: string | null;
  wave: number;
  basis: string;
  status: 'candidate' | 'rejected';
  notes: string | null;
  source: { title: string; url: string | null } | null;
  destination: { id: string; slug: string; status: string; missing: string[]; playable: boolean; questions: number } | null;
}
export const toPlanEntry = (r: Row): PlanEntry => {
  const s = r.source as Row | null;
  const d = r.destination as Row | null;
  return {
    key: str(r.key), region: str(r.region), nameFr: str(r.name_fr), nameEn: str(r.name_en), kind: str(r.kind),
    department: optStr(r.department), wave: num(r.wave), basis: str(r.basis), status: r.status === 'rejected' ? 'rejected' : 'candidate',
    notes: optStr(r.notes),
    source: s ? { title: str(s.title), url: optStr(s.url) } : null,
    destination: d
      ? { id: str(d.id), slug: str(d.slug), status: str(d.status), missing: ((d.missing ?? []) as unknown[]).map(String), playable: Boolean(d.playable), questions: num(d.questions) }
      : null,
  };
};

/** Transitions groupées autorisées par la base (jamais vers « validated »). */
export const BATCH_TRANSITIONS = [
  { from: 'draft', to: 'in_review' },
  { from: 'validated', to: 'published' },
  { from: 'draft', to: 'archived' },
] as const;
export type BatchTransition = (typeof BATCH_TRANSITIONS)[number];

export interface BatchFile {
  batch: Row;
  items: Row[];
}
/** Lit un fichier de lot ({ batch, items }) ; les sources du lot doivent être décrites en entier. */
export function parseBatchFile(text: string): BatchFile {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('invalid_json');
  }
  const d = data as Row;
  if (!d || typeof d !== 'object' || typeof d.batch !== 'object' || d.batch === null || !Array.isArray(d.items)) throw new Error('invalid_batch_file');
  const batch = d.batch as Row;
  if (Array.isArray(batch.sources)) throw new Error('sources_by_reference');
  return { batch, items: d.items as Row[] };
}

/**
 * Questions IA « jouables en bêta, non relues » (migration 0033, décision du 10/12/2026) : mode
 * désactivé par défaut ; mise en bêta par le super-administrateur à partir du rapport du contrôle
 * automatique (scripts/content/auto-check.mjs). Aucun avis n'est créé.
 */
export interface BetaStatus {
  enabled: boolean;
  published: number;
}
export interface AutoCheckReport {
  tool: string;
  generated_at: string;
  items: Row[];
}
export interface BetaPublishReport {
  dryRun: boolean;
  published: number;
  eligible: number;
  items: { key: string; ok: boolean; reason: string | null }[];
}
export const toBetaPublishReport = (d: Row): BetaPublishReport => ({
  dryRun: Boolean(d.dry_run),
  published: num(d.published),
  eligible: num(d.eligible),
  items: ((d.items ?? []) as Row[]).map((r) => ({ key: str(r.key), ok: Boolean(r.ok), reason: optStr(r.reason) })),
});
/** Lit un rapport du contrôle automatique ({ tool, generated_at, items }). */
export function parseAutoCheckReport(text: string): AutoCheckReport {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('invalid_json');
  }
  const d = data as Row;
  if (!d || typeof d !== 'object' || typeof d.tool !== 'string' || typeof d.generated_at !== 'string' || !Array.isArray(d.items))
    throw new Error('auto_check_report_invalid');
  return { tool: d.tool, generated_at: d.generated_at, items: d.items as Row[] };
}

export interface ContentAdmin {
  dashboard(): Promise<ContentDashboard>;
  quality(batchId?: string | null): Promise<QualityReport>;
  importBatch(file: BatchFile, dryRun: boolean): Promise<ImportReport>;
  setBatchStatus(batchId: string, t: BatchTransition): Promise<{ changed: number; failed: { id: string; key: string | null; reason: string }[] }>;
  plan(region?: string | null): Promise<PlanEntry[]>;
  updatePlan(key: string, destinationSlug: string | null, status: 'candidate' | 'rejected', notes: string | null): Promise<PlanEntry>;
  /** Photos mises en avant : état des emplacements (servie ou non, avec le motif). */
  featured(): Promise<FeaturedEntry[]>;
  /** Photos éligibles (publiées, droits vérifiés, destination publiée). */
  featuredCandidates(): Promise<FeaturedCandidate[]>;
  /** Administrateur : remplace la liste d'un emplacement (vide = emplacement vidé). */
  setFeatured(slot: FeaturedSlot, photoIds: string[]): Promise<FeaturedEntry[]>;
  /** Bêta non relue : état du mode (modérateur et plus). */
  betaStatus(): Promise<BetaStatus>;
  /** Bêta non relue : bascule du mode (super-administrateur ; la désactivation retire les questions du jeu). */
  setBetaMode(enabled: boolean): Promise<{ enabled: boolean; withdrawn: number }>;
  /** Bêta non relue : aperçu ou mise en bêta à partir d'un rapport de contrôle automatique (super-administrateur). */
  betaPublish(report: AutoCheckReport, dryRun: boolean): Promise<BetaPublishReport>;
}

export class SupabaseContentAdmin implements ContentAdmin {
  constructor(private readonly client: SupabaseClient) {}
  private async rpc(fn: string, args: Row) {
    const { data, error } = await this.client.rpc(fn, args);
    if (error) throw error;
    return data as unknown;
  }
  async dashboard() {
    return toDashboard((await this.rpc('admin_content_dashboard', {})) as Row);
  }
  async quality(batchId: string | null = null) {
    return toQuality((await this.rpc('admin_content_quality', { p_batch: batchId, p_limit: 300 })) as Row);
  }
  async importBatch(file: BatchFile, dryRun: boolean) {
    return toImportReport((await this.rpc('admin_import_questions', { p_batch: file.batch, p_items: file.items, p_dry_run: dryRun })) as Row);
  }
  async setBatchStatus(batchId: string, t: BatchTransition) {
    const r = (await this.rpc('admin_batch_set_status', { p_batch: batchId, p_from: t.from, p_to: t.to })) as Row;
    return {
      changed: num(r.changed),
      failed: ((r.failed ?? []) as Row[]).map((f) => ({ id: str(f.id), key: optStr(f.key), reason: str(f.reason) })),
    };
  }
  async plan(region: string | null = null) {
    return (((await this.rpc('admin_destination_plan', { p_region: region })) ?? []) as Row[]).map(toPlanEntry);
  }
  async updatePlan(key: string, destinationSlug: string | null, status: 'candidate' | 'rejected', notes: string | null) {
    return toPlanEntry((await this.rpc('admin_plan_update', { p_key: key, p_destination_slug: destinationSlug, p_status: status, p_notes: notes })) as Row);
  }
  async featured() {
    return (((await this.rpc('admin_featured_photos', {})) ?? []) as Row[]).map(toFeaturedEntry);
  }
  async featuredCandidates() {
    return (((await this.rpc('admin_featured_candidates', {})) ?? []) as Row[]).map(toFeaturedCandidate);
  }
  async setFeatured(slot: FeaturedSlot, photoIds: string[]) {
    return (((await this.rpc('admin_featured_set', { p_slot: slot, p_photo_ids: photoIds })) ?? []) as Row[]).map(toFeaturedEntry);
  }
  async betaStatus(): Promise<BetaStatus> {
    const r = (await this.rpc('admin_beta_unreviewed_status', {})) as Row;
    return { enabled: Boolean(r.enabled), published: num(r.published) };
  }
  async setBetaMode(enabled: boolean) {
    const r = (await this.rpc('admin_set_beta_unreviewed_mode', { p_enabled: enabled })) as Row;
    return { enabled: Boolean(r.enabled), withdrawn: num(r.withdrawn) };
  }
  async betaPublish(report: AutoCheckReport, dryRun: boolean) {
    return toBetaPublishReport((await this.rpc('admin_beta_unreviewed_publish', { p_report: report, p_dry_run: dryRun })) as Row);
  }
}

/** Emplacements des photos mises en avant dans le jeu (accueil, chargement, album, événements, régions). */
export const FEATURED_SLOTS = ['home', 'loading', 'album', 'event', ...['AD', 'CE', 'ES', 'EN', 'LT', 'NO', 'NW', 'OU', 'SU', 'SW'].map((r) => `region_${r}`)] as const;
export type FeaturedSlot = (typeof FEATURED_SLOTS)[number];
export interface FeaturedEntry {
  slot: string;
  photoId: string;
  path: string;
  altFr: string | null;
  credit: string | null;
  license: string | null;
  destination: string;
  served: boolean;
  reason: string | null;
}
export interface FeaturedCandidate {
  photoId: string;
  path: string;
  altFr: string | null;
  credit: string | null;
  license: string | null;
  destination: string;
  region: string;
}
export const toFeaturedEntry = (r: Row): FeaturedEntry => ({
  slot: String(r.slot),
  photoId: String(r.photo_id),
  path: String(r.path),
  altFr: (r.alt_fr as string) ?? null,
  credit: (r.credit as string) ?? null,
  license: (r.license as string) ?? null,
  destination: String(r.destination ?? ''),
  served: r.served === true,
  reason: (r.reason as string) ?? null,
});
export const toFeaturedCandidate = (r: Row): FeaturedCandidate => ({
  photoId: String(r.photo_id),
  path: String(r.path),
  altFr: (r.alt_fr as string) ?? null,
  credit: (r.credit as string) ?? null,
  license: (r.license as string) ?? null,
  destination: String(r.destination ?? ''),
  region: String(r.region ?? ''),
});
