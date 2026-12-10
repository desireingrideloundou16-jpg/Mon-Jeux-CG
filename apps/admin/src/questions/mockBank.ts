import {
  QUESTION_IMAGE_TYPES,
  QUESTION_LIMITS,
  QUESTION_TRANSITIONS,
  questionPublicationIssues,
  roleAtLeast,
  type AdminQuestion,
  type AdminQuestionDetail,
  type AdminQuestionOption,
  type AdminRole,
  type EditorialDecision,
  type EditorialReviewKind,
  type EditorialState,
  type QuestionEditorial,
  type QuestionRevision,
  type QuestionReview,
  type QuestionSearch,
  type QuestionSnapshot,
  type QuestionStatus,
  type ReviewVerdict,
  type SourceKind,
} from '@jcc/shared';
import type { SourceRecord } from '../geography/repository';
import { neutralImagePath, type DestinationChoice, type QuestionBank, type QuestionCategory } from './bank';

/**
 * ⚠️ MODE SIMULÉ — banque en mémoire, perdue au rechargement, AUCUNE sécurité réelle.
 * Imite les refus du serveur (rôle, versions, contrôles de qualité, refus des questions IA)
 * pour vérifier l'interface. Les questions fournies sont des EXEMPLES FICTIFS : aucun contenu
 * réel n'est inventé ici.
 */
const CATEGORY_KEYS: [string, string, string][] = [
  ['geography', 'Géographie', 'Geography'],
  ['history', 'Histoire', 'History'],
  ['culture', 'Culture et traditions', 'Culture and traditions'],
  ['music', 'Musique', 'Music'],
  ['sport', 'Sport', 'Sport'],
  ['politics', 'Politique et institutions', 'Politics and institutions'],
  ['religion', 'Religion et faits religieux', 'Religion and religious history'],
  ['arts', 'Arts', 'Arts'],
  ['cinema', 'Cinéma', 'Cinema'],
  ['personalities', 'Personnalités', 'Notable figures'],
  ['tourism', 'Tourisme et patrimoine', 'Tourism and heritage'],
  ['environment', 'Environnement et biodiversité', 'Environment and biodiversity'],
  ['science', 'Sciences et faits de société', 'Science and society'],
];

const CONTENT_FIELDS = [
  'format', 'difficulty', 'category_key', 'subcategory_key', 'region_code', 'destination_id',
  'prompt_fr', 'prompt_en', 'explanation_fr', 'explanation_en', 'fact_fr', 'fact_en', 'hint_fr', 'hint_en',
  'media_path', 'media_alt_fr', 'media_alt_en', 'media_caption_fr', 'media_caption_en', 'media_credit', 'media_license',
  'media_source_id', 'media_rights_verified', 'valid_as_of',
] as const;

interface Stored {
  q: AdminQuestion;
  options: AdminQuestionOption[];
  sources: { source_id: string; locator: string | null }[];
  reviews: QuestionReview[];
  revisions: QuestionRevision[];
  /** Mode solo (migration 0032) : validation par l'auteur des avis, seconde relecture. */
  soloAt?: string | null;
  soloConfirmedBy?: string | null;
}

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
/** Délai du mode solo (réglage serveur editorial_rules.solo_min_delay_hours, 24 h par défaut). */
const MOCK_SOLO_DELAY_MS = 24 * 3600 * 1000;

export class MockQuestionBank implements QuestionBank {
  private readonly store = new Map<string, Stored>();
  private readonly cats: QuestionCategory[] = CATEGORY_KEYS.map(([key, nameFr, nameEn], i) => ({ key, parentKey: null, nameFr, nameEn, isActive: true, sortOrder: (i + 1) * 10 }));
  private readonly dests: DestinationChoice[] = [{ id: 'mock-destination-1', regionCode: 'CE', nameFr: 'Destination fictive', nameEn: 'Placeholder destination' }];
  private readonly srcs: SourceRecord[] = [
    { id: 'mock-source-1', kind: 'other', title: 'Source fictive du mode simulé', author: null, publisher: null, url: null, publishedOn: null, accessedOn: null },
  ];
  private readonly blobs = new Map<string, string>();
  private seq = 0;
  private reviewSeq = 0;
  private revisionSeq = 0;
  /** Journal simulé (le vrai journal est la table audit_logs). */
  readonly audit: { action: string; id: string }[] = [];

  constructor(
    private readonly currentRole: () => AdminRole | null,
    private readonly currentEmail: () => string | null = () => 'mock-user',
    seed = true,
  ) {
    if (seed) [1, 2].forEach((n) => this.seedQuestion(n));
  }

  // --- Lecture -------------------------------------------------------------------------------

  async search(f: QuestionSearch) {
    this.need('moderator');
    if (f.language && !['complete', 'missing_fr', 'missing_en'].includes(f.language)) throw new Error('invalid_filter');
    const query = f.query?.trim().toLowerCase();
    const has = (s: string | null) => !!s;
    const items = [...this.store.values()]
      .map((s) => s.q)
      .filter((q) =>
        (!query || [q.ref, q.prompt_fr ?? '', q.prompt_en ?? ''].some((t) => t.toLowerCase().includes(query))) &&
        (!f.category || q.category_key === f.category || q.subcategory_key === f.category) &&
        (!f.region || q.region_code === f.region) &&
        (!f.destination || q.destination_id === f.destination) &&
        (!f.difficulty || q.difficulty === f.difficulty) &&
        (!f.format || q.format === f.format) &&
        (!f.status || q.status === f.status) &&
        (!f.origin || q.origin === f.origin) &&
        (!f.language ||
          (f.language === 'complete' && [q.prompt_fr, q.prompt_en, q.explanation_fr, q.explanation_en, q.fact_fr, q.fact_en].every(has)) ||
          (f.language === 'missing_fr' && ![q.prompt_fr, q.explanation_fr, q.fact_fr].every(has)) ||
          (f.language === 'missing_en' && ![q.prompt_en, q.explanation_en, q.fact_en].every(has))),
      )
      .sort((a, b) => b.updated_at.localeCompare(a.updated_at) || a.id.localeCompare(b.id));
    const limit = Math.min(Math.max(f.limit ?? 25, 1), 100);
    const offset = Math.max(f.offset ?? 0, 0);
    return { total: items.length, limit, offset, items: clone(items.slice(offset, offset + limit)) };
  }

  async get(id: string) {
    this.need('moderator');
    return this.detail(this.find(id));
  }

  async history(id: string) {
    this.need('moderator');
    return clone([...this.find(id).revisions].reverse());
  }

  // --- Écriture ------------------------------------------------------------------------------

  async save(payload: Record<string, unknown>, expectedVersion: number | null) {
    this.need('admin');
    const p = payload as Partial<AdminQuestion> & { options?: AdminQuestionOption[]; sources?: { source_id: string; locator: string | null }[] };
    const options = p.options ?? [];
    const n = options.length;
    if (n > 4 || new Set(options.map((o) => o.position)).size !== n || options.some((o) => o.position < 1 || o.position > n)) {
      throw new Error('question_invalid_options');
    }
    if (options.filter((o) => o.is_correct).length > 1) throw new Error('question_invalid_options');
    if (!p.prompt_fr && !p.prompt_en) throw new Error('questions_has_prompt check constraint');
    if (!this.cats.some((c) => c.key === p.category_key)) throw new Error('foreign key violation');
    for (const [k, max] of [['prompt_fr', 500], ['prompt_en', 500], ['explanation_fr', 1000], ['explanation_en', 1000]] as const) {
      if ((p[k] ?? '').length > max) throw new Error('check constraint');
    }
    let region = p.region_code ?? null;
    if (p.destination_id) {
      const d = this.dests.find((x) => x.id === p.destination_id);
      if (!d) throw new Error('foreign key violation');
      if (region && region !== d.regionCode) throw new Error('geo_hierarchy_mismatch');
      region = d.regionCode;
    }
    const now = new Date().toISOString();
    const fields = Object.fromEntries(CONTENT_FIELDS.map((k) => [k, (p as Record<string, unknown>)[k] ?? null])) as Partial<AdminQuestion>;
    fields.region_code = region;
    fields.media_rights_verified = !!p.media_rights_verified;
    const cleanOptions = options.map((o) => ({ ...o, id: o.id ?? `mock-option-${++this.seq}` }));
    const sources = (p.sources ?? []).map((s) => ({ source_id: s.source_id, locator: s.locator ?? null }));

    if (!p.id) {
      const id = `mock-question-${++this.seq}`;
      const s: Stored = {
        q: {
          ...(fields as AdminQuestion),
          id,
          ref: `Q${String(this.store.size + 1 + this.seq).padStart(6, '0')}`,
          origin: p.origin ?? 'human',
          status: 'draft',
          version: 1,
          editor_notes: p.editor_notes ?? null,
          reviewed_at: null,
          published_at: null,
          created_at: now,
          updated_at: now,
          created_by_email: this.currentEmail(),
          updated_by_email: this.currentEmail(),
          reviewed_by_email: null,
          // Auteur réel fixé par le « serveur » ; aucun auteur humain pour l'IA.
          author_email: (p.origin ?? 'human') === 'human' ? this.currentEmail() : null,
          author_declared_at: (p.origin ?? 'human') === 'human' ? now : null,
        },
        options: cleanOptions,
        sources,
        reviews: [],
        revisions: [],
      };
      this.store.set(id, s);
      this.snapshot(s);
      this.audit.push({ action: 'questions.insert', id });
      return this.detail(s);
    }

    const s = this.find(p.id);
    if (expectedVersion === null || s.q.version !== expectedVersion) throw new Error('question_version_conflict');
    if (p.origin && p.origin !== s.q.origin) throw new Error('question_origin_immutable');
    const before = JSON.stringify([CONTENT_FIELDS.map((k) => s.q[k] ?? null), s.options.map(({ id: _i, ...o }) => o), s.sources]);
    const after = JSON.stringify([CONTENT_FIELDS.map((k) => fields[k] ?? null), options.map(({ id: _i, ...o }) => o), sources]);
    s.q.editor_notes = p.editor_notes ?? null;
    if (before !== after) {
      Object.assign(s.q, fields);
      s.options = options.map((o) => ({ ...o, id: s.options.find((x) => x.position === o.position)?.id ?? `mock-option-${++this.seq}` }));
      s.sources = sources;
      s.q.version += 1;
      // Toute correction d'une question validée ou publiée doit être revérifiée.
      if (s.q.status === 'validated' || s.q.status === 'published') s.q.status = 'in_review';
      s.soloAt = null;
      s.soloConfirmedBy = null;
      s.q.reviewed_at = null;
      s.q.reviewed_by_email = null;
      s.q.updated_at = now;
      s.q.updated_by_email = this.currentEmail();
      this.snapshot(s);
      this.audit.push({ action: 'questions.update', id: s.q.id });
    }
    return this.detail(s);
  }

  async setStatus(id: string, status: QuestionStatus, expectedVersion: number) {
    this.need('admin');
    const s = this.find(id);
    if (s.q.version !== expectedVersion) throw new Error('question_version_conflict');
    if (s.q.status === status) return this.detail(s);
    if (!QUESTION_TRANSITIONS[s.q.status].includes(status)) throw new Error('question_invalid_status');
    if (status === 'validated' || status === 'published') this.assertPublishable(s);
    if (status === 'validated') {
      const blockers = this.editorial(s).blockers;
      if (blockers.length) throw new Error(blockers[0]);
    }
    const now = new Date().toISOString();
    if (status === 'validated') {
      const me = this.currentEmail();
      s.q.reviewed_at = now;
      s.q.reviewed_by_email = me;
      s.soloAt = s.reviews.some((r) => r.kind && r.version === s.q.version && r.reviewer_email === me) ? now : null;
      s.soloConfirmedBy = null;
    } else if (status === 'published') {
      s.q.published_at = now;
    } else {
      s.q.reviewed_at = null;
      s.q.reviewed_by_email = null;
      s.soloAt = null;
      s.soloConfirmedBy = null;
    }
    this.audit.push({ action: 'questions.update', id });
    s.q.status = status;
    s.q.updated_at = now;
    s.q.updated_by_email = this.currentEmail();
    this.snapshot(s);
    return this.detail(s);
  }

  async deleteDraft(id: string) {
    this.need('admin');
    const s = this.find(id);
    if (s.q.status !== 'draft') throw new Error('question_not_deletable');
    this.store.delete(id);
    this.audit.push({ action: 'questions.delete', id });
  }

  async addReview(id: string, verdict: ReviewVerdict, comment: string) {
    this.need('moderator');
    const s = this.find(id);
    if (verdict !== 'approve' && !comment.trim()) throw new Error('question_reviews_comment_needed');
    s.reviews.unshift({
      id: ++this.reviewSeq,
      version: s.q.version,
      verdict,
      kind: null,
      comment: comment.trim() || null,
      created_at: new Date().toISOString(),
      reviewer_email: this.currentEmail(),
    });
    this.audit.push({ action: 'question.review', id });
    return this.detail(s);
  }

  async addEditorialReview(id: string, version: number, kind: EditorialReviewKind, decision: EditorialDecision, comment: string) {
    this.need('moderator');
    const s = this.find(id);
    if (s.q.version !== version) throw new Error('question_version_conflict');
    if (s.q.status !== 'in_review') throw new Error('review_question_not_in_review');
    if (s.q.origin === 'human' && !s.q.author_email) throw new Error('question_author_missing');
    if (s.q.author_email === this.currentEmail()) throw new Error('review_by_author_forbidden');
    if (decision === 'changes_requested' && !comment.trim()) throw new Error('question_reviews_comment_needed');
    s.reviews.unshift({
      id: ++this.reviewSeq,
      version: s.q.version,
      verdict: decision === 'approved' ? 'approve' : 'request_changes',
      kind,
      comment: comment.trim() || null,
      created_at: new Date().toISOString(),
      reviewer_email: this.currentEmail(),
    });
    this.audit.push({ action: 'question.editorial_review', id });
    return this.detail(s);
  }

  /** Même calcul que _question_validation_blockers (migration 0031), sur les adresses. */
  private editorial(s: Stored): QuestionEditorial {
    const state = (kind: EditorialReviewKind): EditorialState => {
      const rs = s.reviews.filter((r) => r.kind === kind && r.version === s.q.version);
      if (rs.some((r) => r.verdict === 'request_changes')) return 'changes_requested';
      if (rs.some((r) => r.verdict === 'approve' && r.reviewer_email && r.reviewer_email !== s.q.author_email)) return 'approved';
      return 'missing';
    };
    const factual = state('factual');
    const bilingual = state('bilingual');
    const me = this.currentEmail();
    const mine = s.reviews.filter((r) => r.kind && r.version === s.q.version && !!me && r.reviewer_email === me);
    const isReviewer = mine.length > 0;
    const lastReview = Math.max(0, ...mine.map((r) => Date.parse(r.created_at)));
    const soloMode = s.q.origin === 'ai_generated';
    const blockers = [
      s.q.origin === 'human' && !s.q.author_email && 'question_author_missing',
      (!me || !roleAtLeast(this.currentRole(), 'admin')) && 'question_validator_not_allowed',
      !!me && me === s.q.author_email && 'question_self_validation_forbidden',
      isReviewer && !soloMode && 'question_validator_is_reviewer',
      // Mode solo : 24 heures depuis son dernier avis sur cette version.
      isReviewer && soloMode && Date.now() - lastReview < MOCK_SOLO_DELAY_MS && 'question_solo_delay_not_elapsed',
      factual === 'changes_requested' ? 'question_factual_changes_requested' : factual === 'missing' && 'question_factual_review_missing',
      bilingual === 'changes_requested' ? 'question_bilingual_changes_requested' : bilingual === 'missing' && 'question_bilingual_review_missing',
    ].filter((x): x is string => typeof x === 'string');
    const pending = (s.q.status === 'validated' || s.q.status === 'published') && !!s.soloAt && !s.soloConfirmedBy;
    return {
      version: s.q.version, factual, bilingual, blockers,
      solo: { mode: soloMode, validated_at: s.soloAt ?? null, pending, confirmed_by_email: s.soloConfirmedBy ?? null },
    };
  }

  async confirmSolo(id: string, version: number) {
    this.need('admin');
    const s = this.find(id);
    if (s.q.version !== version) throw new Error('question_version_conflict');
    if (!this.editorial(s).solo?.pending) throw new Error('question_not_solo_pending');
    const me = this.currentEmail();
    if (me === s.q.reviewed_by_email || s.reviews.some((r) => r.kind && r.version === s.q.version && r.reviewer_email === me)) {
      throw new Error('solo_confirm_same_person');
    }
    s.soloConfirmedBy = me;
    this.audit.push({ action: 'question.solo_confirmed', id });
    return this.detail(s);
  }

  async uploadImage(file: File) {
    this.need('admin');
    const ext = QUESTION_IMAGE_TYPES[file.type as keyof typeof QUESTION_IMAGE_TYPES];
    if (!ext) throw new Error('image_type');
    if (file.size > QUESTION_LIMITS.imageBytes) throw new Error('image_too_large');
    const path = neutralImagePath(ext);
    if (typeof URL.createObjectURL === 'function') this.blobs.set(path, URL.createObjectURL(file));
    return path;
  }

  async visualUrl(path: string | null) {
    return path ? (this.blobs.get(path) ?? null) : null;
  }

  async categories() {
    return clone(this.cats);
  }
  async saveCategory(c: QuestionCategory, isNew: boolean) {
    this.need('admin');
    const existing = this.cats.find((x) => x.key === c.key);
    if (isNew) {
      if (existing) throw new Error('category_exists');
      if (c.parentKey && this.cats.find((x) => x.key === c.parentKey)?.parentKey) throw new Error('category_too_deep');
      this.cats.push(clone(c));
    } else {
      if (!existing) throw new Error('forbidden');
      Object.assign(existing, { nameFr: c.nameFr, nameEn: c.nameEn, sortOrder: c.sortOrder, isActive: c.isActive });
    }
  }
  async destinations() {
    return clone(this.dests);
  }
  async sources() {
    return clone(this.srcs);
  }
  async createSource(input: { kind: SourceKind; title: string; url: string | null }) {
    this.need('admin');
    if (!input.title.trim()) throw new Error('check constraint');
    const s: SourceRecord = { id: `mock-source-${++this.seq}`, kind: input.kind, title: input.title.trim(), author: null, publisher: null, url: input.url, publishedOn: null, accessedOn: null };
    this.srcs.push(s);
    return clone(s);
  }

  /** Outil de test : désactive une catégorie. */
  setCategoryActive(key: string, active: boolean) {
    const c = this.cats.find((x) => x.key === key);
    if (c) c.isActive = active;
  }

  // --- Interne -------------------------------------------------------------------------------

  private need(role: AdminRole) {
    if (!roleAtLeast(this.currentRole(), role)) throw new Error('forbidden');
  }

  private find(id: string) {
    const s = this.store.get(id);
    if (!s) throw new Error('question_not_found');
    return s;
  }

  private assertPublishable(s: Stored) {
    const q = s.q;
    const issues = questionPublicationIssues({
      format: q.format,
      origin: q.origin,
      prompt: { fr: q.prompt_fr, en: q.prompt_en },
      explanation: { fr: q.explanation_fr, en: q.explanation_en },
      fact: { fr: q.fact_fr, en: q.fact_en },
      options: s.options.map((o) => ({ label: { fr: o.label_fr, en: o.label_en }, isCorrect: o.is_correct })),
      media: { path: q.media_path, altFr: q.media_alt_fr, altEn: q.media_alt_en, credit: q.media_credit, license: q.media_license, rightsVerified: q.media_rights_verified },
      sourceCount: s.sources.length,
    });
    if (issues.length) throw new Error(issues[0]);
    const active = (k: string | null) => !k || this.cats.some((c) => c.key === k && c.isActive);
    if (!active(q.category_key) || !active(q.subcategory_key)) throw new Error('question_invalid_category');
  }

  private snapshot(s: Stored) {
    const snap: QuestionSnapshot = { ...clone(s.q), options: clone(s.options), sources: clone(s.sources) };
    s.revisions.push({ id: ++this.revisionSeq, version: s.q.version, status: s.q.status, changed_at: new Date().toISOString(), changed_by_email: this.currentEmail(), author_email: s.q.author_email, created_by_email: s.q.created_by_email, snapshot: snap });
  }

  private detail(s: Stored): AdminQuestionDetail {
    const sources = s.sources.map((x) => {
      const src = this.srcs.find((r) => r.id === x.source_id);
      return { ...x, title: src?.title ?? x.source_id, kind: src?.kind, url: src?.url ?? null };
    });
    return clone({ question: s.q, options: s.options, sources, reviews: s.reviews, editorial: this.editorial(s), usage: { attempts: 0, in_progress: 0 } });
  }

  private seedQuestion(n: number) {
    const id = `mock-question-${++this.seq}`;
    const now = new Date(Date.UTC(2026, 0, n)).toISOString();
    const s: Stored = {
      q: {
        id, ref: `Q${String(n).padStart(6, '0')}`, format: 'mcq', difficulty: 'easy', category_key: 'geography', subcategory_key: null,
        region_code: null, destination_id: null, origin: 'human', status: 'draft', version: 1,
        prompt_fr: `Question fictive du mode simulé n° ${n}`, prompt_en: `Simulated-mode placeholder question #${n}`,
        explanation_fr: null, explanation_en: null, fact_fr: null, fact_en: null, hint_fr: null, hint_en: null,
        media_path: null, media_alt_fr: null, media_alt_en: null, media_caption_fr: null, media_caption_en: null,
        media_credit: null, media_license: null, media_source_id: null, media_rights_verified: false, valid_as_of: null,
        editor_notes: null, reviewed_at: null, published_at: null, created_at: now, updated_at: now,
        created_by_email: 'mock-user', updated_by_email: 'mock-user', reviewed_by_email: null,
        author_email: 'mock-user', author_declared_at: now,
      },
      options: [1, 2, 3, 4].map((p) => ({ id: `mock-option-${++this.seq}`, position: p, label_fr: `Proposition fictive ${p}`, label_en: `Placeholder option ${p}`, is_correct: p === 1 })),
      sources: [],
      reviews: [],
      revisions: [],
    };
    this.store.set(id, s);
    this.snapshot(s);
  }
}
