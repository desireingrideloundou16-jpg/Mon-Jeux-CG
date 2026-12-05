import type { Bilingual } from './geography';

/**
 * Moteur de quiz (bloc S8) — contrat partagé jeu / back-office.
 * Le SERVEUR est la seule autorité (migration 20261204000700_quiz_engine.sql) : sélection des
 * questions, chronomètre, correction, score, vies, réussite et récompenses. Ce module ne contient
 * que des types, des constantes d'affichage et des pré-contrôles pour les formulaires ; il ne
 * calcule jamais un résultat qui ferait foi.
 */

export const QUESTION_FORMATS = ['mcq', 'true_false', 'photo_id'] as const;
export type QuestionFormat = (typeof QUESTION_FORMATS)[number];

export const QUESTION_DIFFICULTIES = ['easy', 'medium', 'hard'] as const;
export type QuestionDifficulty = (typeof QUESTION_DIFFICULTIES)[number];

/** Statut éditorial (§6.4). */
export const QUESTION_STATUSES = ['draft', 'in_review', 'validated', 'published', 'archived'] as const;
export type QuestionStatus = (typeof QUESTION_STATUSES)[number];

/** Une question « ai_generated » ne peut jamais être validée ni publiée (§6.7). */
export const QUESTION_ORIGINS = ['human', 'ai_generated'] as const;
export type QuestionOrigin = (typeof QUESTION_ORIGINS)[number];

/** Modes prévus (§7) ; seul « adventure » est ouvert côté serveur pour l'instant. */
export const QUIZ_MODES = ['adventure', 'daily_challenge', 'category', 'duel', 'tournament', 'event'] as const;
export type QuizMode = (typeof QUIZ_MODES)[number];

export const ATTEMPT_STATUSES = ['in_progress', 'passed', 'failed', 'abandoned', 'expired'] as const;
export type AttemptStatus = (typeof ATTEMPT_STATUSES)[number];

/** Transitions éditoriales autorisées (identiques au déclencheur `_questions_rules`). */
export const QUESTION_TRANSITIONS: Readonly<Record<QuestionStatus, readonly QuestionStatus[]>> = {
  draft: ['in_review', 'archived'],
  in_review: ['draft', 'validated', 'archived'],
  validated: ['in_review', 'published', 'archived'],
  published: ['in_review', 'archived'],
  archived: ['draft', 'in_review'],
};

/** Nombre de propositions attendu par format. */
export const OPTIONS_PER_FORMAT: Readonly<Record<QuestionFormat, number>> = { mcq: 4, true_false: 2, photo_id: 4 };

// --- Réponses des fonctions serveur (RPC) -------------------------------------------------

export interface QuizRules {
  difficulties: { difficulty: QuestionDifficulty; time_limit_seconds: number; base_points: number }[];
  questions_per_destination: number;
  pass_threshold: number;
  correction_seconds: number;
  lives_max: number;
  life_regen_minutes: number;
  bonuses: Record<string, number>;
  server_now: string;
}

export interface LivesState {
  current: number;
  max: number;
  /** null quand les vies sont au maximum. */
  next_life_at: string | null;
  server_now: string;
}

/**
 * Progression du joueur (get_my_progress, migration 0011), calculée par le serveur à partir du
 * journal des récompenses. level null : seuils de niveaux non définis (levels_defined false).
 */
export interface PlayerProgression {
  xp: number;
  coins: number;
  level: number | null;
  levels_defined: boolean;
  level_xp_start: number | null;
  next_level_xp: number | null;
  completed_destinations: number;
  server_now: string;
}

export interface AttemptSummary {
  id: string;
  mode: QuizMode;
  destination_id: string | null;
  status: AttemptStatus;
  question_count: number;
  pass_threshold: number;
  answered_count: number;
  correct_count: number;
  score: number;
  perfect_bonus: number;
  best_streak: number;
  started_at: string;
  finished_at: string | null;
}

/** Question affichée : jamais la bonne réponse, ni l'explication. */
export interface ServedQuestion {
  position: number;
  format: QuestionFormat;
  difficulty: QuestionDifficulty;
  prompt: Bilingual;
  media: { path: string; alt: Bilingual; credit: string | null } | null;
  options: { id: string; label: Bilingual }[];
  time_limit_ms: number;
  base_points: number;
  served_at: string;
  deadline_at: string;
}

/** Correction renvoyée après la réponse (ou l'expiration du délai). */
export interface QuestionCorrection {
  position: number;
  is_correct: boolean;
  timed_out: boolean;
  chosen_option_id: string | null;
  correct_option_id: string;
  explanation: Bilingual;
  fact: Bilingual;
  points: number;
  base_points: number;
  speed_bonus: number;
  streak_bonus: number;
  response_ms: number;
  time_limit_ms: number;
  life_lost: boolean;
}

export interface StartResult {
  attempt: AttemptSummary;
  resumed: boolean;
  lives: LivesState;
}
export interface NextResult {
  attempt: AttemptSummary;
  question?: ServedQuestion | null;
  /** Question précédente expirée pendant une déconnexion. */
  expired_correction?: QuestionCorrection | null;
  /** Zéro vie : partie en pause, reprise après régénération. */
  paused?: boolean;
  server_now: string;
  lives: LivesState;
}
export interface AnswerResult {
  attempt: AttemptSummary;
  correction: QuestionCorrection;
  server_now: string;
  lives: LivesState;
}
export interface AttemptState {
  attempt: AttemptSummary;
  answers: QuestionCorrection[];
  question: ServedQuestion | null;
  server_now: string;
  lives: LivesState;
}

/** Codes d'erreur du moteur (traduits dans l'interface ; jamais le message brut). */
export const QUIZ_ERRORS = [
  'not_authenticated',
  'profile_not_found',
  'invalid_request',
  'attempt_in_progress',
  'destination_not_available',
  'destination_locked',
  'no_lives',
  'not_enough_questions',
  'attempt_not_found',
  'attempt_closed',
  'question_not_served',
  'invalid_option',
] as const;
export type QuizError = (typeof QUIZ_ERRORS)[number] | 'network' | 'unknown';

export function quizErrorCode(error: unknown): QuizError {
  if (error instanceof TypeError) return 'network'; // fetch impossible (connexion perdue)
  const raw = (error as { message?: unknown } | null)?.message;
  const message = typeof raw === 'string' ? raw : String(error ?? '');
  if (/failed to fetch|network/i.test(message)) return 'network';
  return [...QUIZ_ERRORS].sort((a, b) => b.length - a.length).find((c) => message.includes(c)) ?? 'unknown';
}

// --- Horloge : affichage du chronomètre à partir de l'heure du SERVEUR ---------------------

/**
 * Décalage entre l'horloge de l'appareil et celle du serveur. Le chronomètre affiché en dépend,
 * mais le serveur décide seul : changer l'heure de l'appareil ne donne aucun temps en plus.
 */
export function clockOffsetMs(serverNow: string, clientNowMs: number): number {
  return new Date(serverNow).getTime() - clientNowMs;
}

/** Temps restant à afficher (jamais négatif). */
export function remainingMs(deadlineAt: string, clientNowMs: number, offsetMs: number): number {
  return Math.max(0, new Date(deadlineAt).getTime() - (clientNowMs + offsetMs));
}

// --- Pré-contrôle éditorial (back-office ; le serveur fait foi) ------------------------------

export interface QuestionDraft {
  format: QuestionFormat;
  origin: QuestionOrigin;
  prompt: Bilingual;
  explanation: Bilingual;
  fact: Bilingual;
  options: { label: Bilingual; isCorrect: boolean }[];
  media: { path: string | null; altFr: string | null; altEn: string | null; credit: string | null; license: string | null; rightsVerified: boolean };
  sourceCount: number;
}

export type QuestionIssue =
  | 'question_ai_not_allowed'
  | 'question_incomplete'
  | 'question_invalid_options'
  | 'question_media_incomplete'
  | 'question_unsourced';

/** Ce qui empêche de valider une question (mêmes règles et codes que `_question_publishable`). */
export function questionPublicationIssues(q: QuestionDraft): QuestionIssue[] {
  const issues: QuestionIssue[] = [];
  const both = (b: Bilingual) => !!b.fr?.trim() && !!b.en?.trim();
  if (q.origin !== 'human') issues.push('question_ai_not_allowed');
  if (!both(q.prompt) || !both(q.explanation) || !both(q.fact)) issues.push('question_incomplete');
  const correct = q.options.filter((o) => o.isCorrect).length;
  if (correct !== 1 || q.options.length !== OPTIONS_PER_FORMAT[q.format] || !q.options.every((o) => both(o.label))) {
    issues.push('question_invalid_options');
  }
  const m = q.media;
  if ((q.format === 'photo_id' && !m.path) || (m.path && !(m.altFr && m.altEn && m.credit && m.license && m.rightsVerified))) {
    issues.push('question_media_incomplete');
  }
  if (q.sourceCount < 1) issues.push('question_unsourced');
  return issues;
}
