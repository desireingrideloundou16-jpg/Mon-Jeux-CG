import {
  OPTIONS_PER_FORMAT,
  QUESTION_TRANSITIONS,
  questionPublicationIssues,
  type QuestionDifficulty,
  type QuestionDraft,
  type QuestionFormat,
  type QuestionIssue,
  type QuestionOrigin,
  type QuestionStatus,
} from './quiz';
import { roleAtLeast, type AdminRole } from './adminRoles';

/**
 * Banque de questions du back-office (bloc S9) — contrat avec les fonctions `admin_*` de la
 * migration 20261204000800_question_bank_admin.sql. Les objets gardent les noms de champs du
 * serveur (JSON renvoyé par les fonctions). Le SERVEUR fait foi : ce module ne sert qu'à
 * préparer les formulaires, pré-contrôler et afficher.
 */

export interface AdminQuestion {
  id: string;
  /** Identifiant stable et lisible (Q000123), attribué par le serveur, jamais modifié. */
  ref: string;
  format: QuestionFormat;
  difficulty: QuestionDifficulty;
  category_key: string;
  subcategory_key: string | null;
  region_code: string | null;
  destination_id: string | null;
  origin: QuestionOrigin;
  status: QuestionStatus;
  version: number;
  prompt_fr: string | null;
  prompt_en: string | null;
  explanation_fr: string | null;
  explanation_en: string | null;
  fact_fr: string | null;
  fact_en: string | null;
  hint_fr: string | null;
  hint_en: string | null;
  media_path: string | null;
  media_alt_fr: string | null;
  media_alt_en: string | null;
  media_caption_fr: string | null;
  media_caption_en: string | null;
  media_credit: string | null;
  media_license: string | null;
  media_source_id: string | null;
  media_rights_verified: boolean;
  valid_as_of: string | null;
  editor_notes: string | null;
  reviewed_at: string | null;
  published_at: string | null;
  created_at: string;
  updated_at: string;
  created_by_email: string | null;
  updated_by_email: string | null;
  reviewed_by_email: string | null;
  /** Auteur réel (migration 0031) : fixé par le serveur, distinct de l'importateur (created_by). */
  author_email: string | null;
  author_declared_at: string | null;
}

export interface AdminQuestionOption {
  id?: string;
  position: number;
  label_fr: string | null;
  label_en: string | null;
  is_correct: boolean;
}

export interface AdminQuestionSource {
  source_id: string;
  /** Référence précise dans la source (page, chapitre, minute…). */
  locator: string | null;
  title?: string;
  kind?: string;
  url?: string | null;
}

export const REVIEW_VERDICTS = ['approve', 'request_changes', 'comment'] as const;
export type ReviewVerdict = (typeof REVIEW_VERDICTS)[number];

/** Contrôles obligatoires avant validation (migration 0031), enregistrés séparément. */
export const EDITORIAL_REVIEW_KINDS = ['factual', 'bilingual'] as const;
export type EditorialReviewKind = (typeof EDITORIAL_REVIEW_KINDS)[number];
export const EDITORIAL_DECISIONS = ['approved', 'changes_requested'] as const;
export type EditorialDecision = (typeof EDITORIAL_DECISIONS)[number];
/** État d'un contrôle sur la VERSION COURANTE, calculé par le serveur. */
export type EditorialState = 'approved' | 'changes_requested' | 'missing';

export interface QuestionEditorial {
  version: number;
  factual: EditorialState;
  bilingual: EditorialState;
  /** Motifs qui empêchent la personne connectée de valider (vide : validation possible). */
  blockers: string[];
  /** Mode solo de la bêta fermée (migration 0032) ; absent sur un serveur antérieur. */
  solo?: QuestionSolo;
  /** Jouable en bêta sans relecture humaine (migration 0033) ; absent sur un serveur antérieur. */
  beta_unreviewed?: QuestionBetaUnreviewed;
}

/**
 * Question IA jouable pendant la bêta fermée SANS relecture humaine (décision du 10/12/2026) :
 * aucun avis n'est créé ; seul le contrôle automatique (sources, citation) est enregistré.
 */
export interface QuestionBetaUnreviewed {
  /** Le mode « bêta non relue » est actif. */
  mode: boolean;
  /** Date de la mise en bêta (null : la question n'est pas jouable sans relecture). */
  at: string | null;
  by_email: string | null;
  /** Dernier contrôle automatique enregistré (ce n'est jamais un avis). */
  auto_check: { ok: boolean; tool: string; checked_at: string; version: number } | null;
}

/**
 * Question IA validée par la personne qui a aussi produit les avis (mode solo, bêta fermée) :
 * marquée jusqu'à la seconde relecture d'un autre administrateur.
 */
export interface QuestionSolo {
  /** Le mode solo s'applique à cette question (origine IA et mode actif). */
  mode: boolean;
  validated_at: string | null;
  /** Validée ou publiée en solo, sans seconde relecture de la version courante. */
  pending: boolean;
  confirmed_by_email: string | null;
}

export interface QuestionReview {
  id: number;
  version: number;
  verdict: ReviewVerdict;
  /** Avis obligatoire (factual, bilingual) ; null : remarque libre, jamais comptée pour valider. */
  kind: EditorialReviewKind | null;
  comment: string | null;
  created_at: string;
  reviewer_email: string | null;
}

export interface AdminQuestionDetail {
  question: AdminQuestion;
  options: AdminQuestionOption[];
  sources: AdminQuestionSource[];
  reviews: QuestionReview[];
  editorial: QuestionEditorial;
  /** Parties qui utilisent déjà la question (effet d'une correction). */
  usage: { attempts: number; in_progress: number };
}

export type QuestionListItem = Pick<
  AdminQuestion,
  | 'id' | 'ref' | 'format' | 'difficulty' | 'category_key' | 'subcategory_key' | 'region_code' | 'destination_id'
  | 'prompt_fr' | 'prompt_en' | 'status' | 'origin' | 'version' | 'created_at' | 'updated_at' | 'published_at'
>;

export const LANGUAGE_FILTERS = ['complete', 'missing_fr', 'missing_en'] as const;
export type LanguageFilter = (typeof LANGUAGE_FILTERS)[number];

export interface QuestionSearch {
  query?: string;
  category?: string;
  region?: string;
  destination?: string;
  difficulty?: QuestionDifficulty;
  format?: QuestionFormat;
  status?: QuestionStatus;
  language?: LanguageFilter;
  origin?: QuestionOrigin;
  limit?: number;
  offset?: number;
}

export interface QuestionPage {
  total: number;
  limit: number;
  offset: number;
  items: QuestionListItem[];
}

/** Instantané d'une version (champs de la question + propositions + sources). */
export type QuestionSnapshot = Partial<AdminQuestion> & {
  options?: AdminQuestionOption[];
  sources?: { source_id: string; locator: string | null }[];
};

export interface QuestionRevision {
  id: number;
  version: number;
  status: QuestionStatus;
  changed_at: string;
  /** Personne qui a enregistré ce changement. */
  changed_by_email: string | null;
  /** Auteur réel de la question à cette version (migration 0031). */
  author_email?: string | null;
  /** Créateur de la fiche : l'importateur pour une question importée. */
  created_by_email?: string | null;
  snapshot: QuestionSnapshot;
}

// --- Formulaire ------------------------------------------------------------------------------

/** Champs texte éditables (chaînes vides = champ non rempli). */
export const QUESTION_TEXT_FIELDS = [
  'prompt_fr', 'prompt_en', 'explanation_fr', 'explanation_en', 'fact_fr', 'fact_en', 'hint_fr', 'hint_en',
  'media_path', 'media_alt_fr', 'media_alt_en', 'media_caption_fr', 'media_caption_en', 'media_credit', 'media_license',
  'valid_as_of', 'editor_notes',
] as const;
export type QuestionTextField = (typeof QUESTION_TEXT_FIELDS)[number];

export type QuestionForm = {
  id: string | null;
  format: QuestionFormat;
  difficulty: QuestionDifficulty;
  category_key: string;
  subcategory_key: string;
  region_code: string;
  destination_id: string;
  origin: QuestionOrigin;
  media_source_id: string;
  media_rights_verified: boolean;
  options: { position: number; label_fr: string; label_en: string; is_correct: boolean }[];
  sources: { source_id: string; locator: string }[];
} & Record<QuestionTextField, string>;

/** Limites de longueur (identiques aux contraintes SQL). */
export const QUESTION_LIMITS = {
  prompt: 500,
  explanation: 1000,
  fact: 1000,
  hint: 300,
  option: 200,
  alt: 200,
  caption: 300,
  credit: 200,
  license: 100,
  locator: 200,
  imageBytes: 524_288,
} as const;

export const QUESTION_IMAGE_TYPES = { 'image/webp': 'webp', 'image/png': 'png', 'image/jpeg': 'jpg' } as const;
export const QUESTION_MEDIA_PATTERN = /^questions\/[a-z0-9-]{1,60}\/[a-z0-9_-]{1,64}\.(webp|jpg|png)$/;

/** Propositions par défaut d'un format (vrai/faux : libellés à saisir, jamais devinés). */
export function blankOptions(format: QuestionFormat): QuestionForm['options'] {
  return Array.from({ length: OPTIONS_PER_FORMAT[format] }, (_, i) => ({ position: i + 1, label_fr: '', label_en: '', is_correct: false }));
}

/** Ajuste les propositions au format choisi (en conservant celles qui existent déjà). */
export function optionsForFormat(format: QuestionFormat, current: QuestionForm['options']): QuestionForm['options'] {
  const n = OPTIONS_PER_FORMAT[format];
  const kept = current.filter((o) => o.position <= n);
  return blankOptions(format).map((b) => kept.find((o) => o.position === b.position) ?? b);
}

export function emptyQuestionForm(): QuestionForm {
  const texts = Object.fromEntries(QUESTION_TEXT_FIELDS.map((f) => [f, ''])) as Record<QuestionTextField, string>;
  return {
    ...texts,
    id: null,
    format: 'mcq',
    difficulty: 'easy',
    category_key: '',
    subcategory_key: '',
    region_code: '',
    destination_id: '',
    origin: 'human',
    media_source_id: '',
    media_rights_verified: false,
    options: blankOptions('mcq'),
    sources: [],
  };
}

export function formFromDetail(d: AdminQuestionDetail): QuestionForm {
  const q = d.question;
  const texts = Object.fromEntries(QUESTION_TEXT_FIELDS.map((f) => [f, q[f] ?? ''])) as Record<QuestionTextField, string>;
  return {
    ...texts,
    id: q.id,
    format: q.format,
    difficulty: q.difficulty,
    category_key: q.category_key,
    subcategory_key: q.subcategory_key ?? '',
    region_code: q.region_code ?? '',
    destination_id: q.destination_id ?? '',
    origin: q.origin,
    media_source_id: q.media_source_id ?? '',
    media_rights_verified: q.media_rights_verified,
    options: optionsForFormat(
      q.format,
      d.options.map((o) => ({ position: o.position, label_fr: o.label_fr ?? '', label_en: o.label_en ?? '', is_correct: o.is_correct })),
    ),
    sources: d.sources.map((s) => ({ source_id: s.source_id, locator: s.locator ?? '' })),
  };
}

/** Données envoyées à `admin_save_question` (le serveur nettoie et valide de nouveau). */
export function formToPayload(f: QuestionForm): Record<string, unknown> {
  const t = (s: string) => (s.trim() === '' ? null : s.trim());
  const texts = Object.fromEntries(QUESTION_TEXT_FIELDS.map((k) => [k, t(f[k])]));
  return {
    ...texts,
    ...(f.id ? { id: f.id } : {}),
    format: f.format,
    difficulty: f.difficulty,
    category_key: f.category_key,
    subcategory_key: t(f.subcategory_key),
    region_code: t(f.region_code),
    destination_id: t(f.destination_id),
    origin: f.origin,
    media_source_id: t(f.media_source_id),
    media_rights_verified: f.media_rights_verified,
    options: f.options.map((o) => ({ position: o.position, label_fr: t(o.label_fr), label_en: t(o.label_en), is_correct: o.is_correct })),
    sources: f.sources.filter((s) => s.source_id).map((s) => ({ source_id: s.source_id, locator: t(s.locator) })),
  };
}

/** Formulaire → brouillon pour `questionPublicationIssues` (mêmes règles que le serveur). */
export function formToDraft(f: QuestionForm): QuestionDraft {
  const n = (s: string) => s.trim() || null;
  return {
    format: f.format,
    origin: f.origin,
    prompt: { fr: f.prompt_fr, en: f.prompt_en },
    explanation: { fr: f.explanation_fr, en: f.explanation_en },
    fact: { fr: f.fact_fr, en: f.fact_en },
    options: f.options.map((o) => ({ label: { fr: o.label_fr, en: o.label_en }, isCorrect: o.is_correct })),
    media: {
      path: n(f.media_path),
      altFr: n(f.media_alt_fr),
      altEn: n(f.media_alt_en),
      credit: n(f.media_credit),
      license: n(f.media_license),
      rightsVerified: f.media_rights_verified,
    },
    sourceCount: f.sources.filter((s) => s.source_id).length,
  };
}

export type FormIssue = QuestionIssue | 'question_missing_category' | 'question_too_long' | 'question_no_prompt' | 'question_invalid_media_path';

/** Erreurs qui empêchent d'ENREGISTRER (un brouillon peut être incomplet, pas invalide). */
export function formSaveIssues(f: QuestionForm): FormIssue[] {
  const issues: FormIssue[] = [];
  if (!f.category_key) issues.push('question_missing_category');
  if (!f.prompt_fr.trim() && !f.prompt_en.trim()) issues.push('question_no_prompt');
  if (f.options.filter((o) => o.is_correct).length > 1) issues.push('question_invalid_options');
  const long = (s: string, max: number) => s.trim().length > max;
  const L = QUESTION_LIMITS;
  if (
    long(f.prompt_fr, L.prompt) || long(f.prompt_en, L.prompt) ||
    long(f.explanation_fr, L.explanation) || long(f.explanation_en, L.explanation) ||
    long(f.fact_fr, L.fact) || long(f.fact_en, L.fact) || long(f.hint_fr, L.hint) || long(f.hint_en, L.hint) ||
    long(f.media_alt_fr, L.alt) || long(f.media_alt_en, L.alt) || long(f.media_caption_fr, L.caption) ||
    long(f.media_caption_en, L.caption) || long(f.media_credit, L.credit) || long(f.media_license, L.license) ||
    f.options.some((o) => long(o.label_fr, L.option) || long(o.label_en, L.option)) ||
    f.sources.some((s) => long(s.locator, L.locator))
  ) {
    issues.push('question_too_long');
  }
  if (f.media_path.trim() && !QUESTION_MEDIA_PATTERN.test(f.media_path.trim())) issues.push('question_invalid_media_path');
  return issues;
}

/** Ce qui empêche de VALIDER / PUBLIER (pré-contrôle ; le serveur fait foi). */
export function formPublicationIssues(f: QuestionForm): QuestionIssue[] {
  return questionPublicationIssues(formToDraft(f));
}

// --- Circuit de validation -------------------------------------------------------------------

/**
 * Actions de statut proposées à un rôle. Modérateur : aucune (il donne un avis) ;
 * administrateur et plus : transitions du serveur.
 */
export function availableTransitions(status: QuestionStatus, role: AdminRole | null): readonly QuestionStatus[] {
  return roleAtLeast(role, 'admin') ? QUESTION_TRANSITIONS[status] : [];
}

export const canEditQuestions = (role: AdminRole | null) => roleAtLeast(role, 'admin');
export const canReviewQuestions = (role: AdminRole | null) => roleAtLeast(role, 'moderator');

// --- Comparaison de versions -----------------------------------------------------------------

export interface FieldChange {
  field: string;
  before: string;
  after: string;
}

const COMPARED_FIELDS = [
  'format', 'difficulty', 'category_key', 'subcategory_key', 'region_code', 'destination_id',
  ...QUESTION_TEXT_FIELDS, 'media_source_id', 'media_rights_verified', 'status', 'origin',
] as const;

const show = (v: unknown) => (v === null || v === undefined || v === '' ? '' : String(v));

/** Différences entre deux versions (champs, propositions, sources), pour l'historique. */
export function compareSnapshots(before: QuestionSnapshot, after: QuestionSnapshot): FieldChange[] {
  const changes: FieldChange[] = [];
  for (const f of COMPARED_FIELDS) {
    const a = show(before[f as keyof QuestionSnapshot]);
    const b = show(after[f as keyof QuestionSnapshot]);
    if (a !== b) changes.push({ field: f, before: a, after: b });
  }
  const positions = new Set([...(before.options ?? []), ...(after.options ?? [])].map((o) => o.position));
  for (const p of [...positions].sort((x, y) => x - y)) {
    const fmt = (o?: AdminQuestionOption) => (o ? `${o.is_correct ? '✓ ' : ''}${show(o.label_fr)} / ${show(o.label_en)}` : '');
    const a = fmt(before.options?.find((o) => o.position === p));
    const b = fmt(after.options?.find((o) => o.position === p));
    if (a !== b) changes.push({ field: `option_${p}`, before: a, after: b });
  }
  const src = (s: QuestionSnapshot) =>
    (s.sources ?? []).map((x) => `${x.source_id}${x.locator ? ` (${x.locator})` : ''}`).sort().join('\n');
  if (src(before) !== src(after)) changes.push({ field: 'sources', before: src(before), after: src(after) });
  return changes;
}

// --- Erreurs ---------------------------------------------------------------------------------

/** Codes renvoyés par le serveur, traduits dans l'interface (jamais le message brut). */
export const QUESTION_BANK_ERRORS = [
  'forbidden',
  'question_not_found',
  'question_version_conflict',
  'question_ai_not_allowed',
  'question_incomplete',
  'question_invalid_options',
  'question_media_incomplete',
  'question_unsourced',
  'question_invalid_category',
  'question_invalid_status',
  'question_origin_immutable',
  'question_ref_immutable',
  'question_in_use',
  'question_not_deletable',
  'question_reviews_comment_needed',
  // Séparation des responsabilités (migration 0031).
  'question_author_missing',
  'question_author_forged',
  'question_author_immutable',
  'question_validator_not_allowed',
  'question_self_validation_forbidden',
  'question_validator_is_reviewer',
  'question_factual_review_missing',
  'question_bilingual_review_missing',
  'question_factual_changes_requested',
  'question_bilingual_changes_requested',
  // Questions IA après contrôle humain, mode solo (migration 0032).
  'question_solo_delay_not_elapsed',
  'question_not_solo_pending',
  'solo_confirm_same_person',
  'question_changed_needs_review',
  'review_by_author_forbidden',
  'review_question_not_in_review',
  'review_invalid_kind',
  'review_invalid_decision',
  'geo_hierarchy_mismatch',
  'invalid_filter',
  'image_too_large',
  'image_type',
  'category_exists',
  'category_too_deep',
  'category_key_immutable',
] as const;
export type QuestionBankError = (typeof QUESTION_BANK_ERRORS)[number] | 'invalid_data' | 'unknown';

export function questionBankErrorCode(error: unknown): QuestionBankError {
  const raw = (error as { message?: unknown } | null)?.message;
  const message = typeof raw === 'string' ? raw : String(error ?? '');
  const known = [...QUESTION_BANK_ERRORS].sort((a, b) => b.length - a.length).find((c) => message.includes(c));
  if (known) return known;
  // Contraintes SQL (longueur, valeur hors liste, clé inconnue) : données refusées.
  if (/check constraint|foreign key|violates|invalid input/i.test(message)) return 'invalid_data';
  return 'unknown';
}
