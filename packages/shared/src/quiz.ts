import type { Bilingual } from './geography';
import type { MinigameKey } from './extras';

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

/**
 * Origine déclarée à la création, définitive. Une question « ai_generated » n'a pas d'auteur humain ;
 * elle n'est validée qu'après les avis humains obligatoires (décision du 10/12/2026, migration 0032).
 */
export const QUESTION_ORIGINS = ['human', 'ai_generated'] as const;
export type QuestionOrigin = (typeof QUESTION_ORIGINS)[number];

/** Modes de partie (§7) ; « minigame » : mini-jeux (migration 0017). */
export const QUIZ_MODES = ['adventure', 'daily_challenge', 'category', 'duel', 'tournament', 'event', 'minigame'] as const;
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
  /** Nombre de niveaux définis (50 au plus en V1.0), null si non définis (migration 0014). */
  max_level?: number | null;
  /** Titre du niveau atteint (ou du dernier niveau titré en dessous), null si aucun. */
  title?: Bilingual | null;
  completed_destinations: number;
  server_now: string;
}

/** Tableau des 50 niveaux (levels_overview, migration 0014). */
export interface LevelEntry {
  level: number;
  xp: number;
  title: Bilingual | null;
  reward: { coins: number; items: Record<string, number> } | null;
  reached: boolean;
  granted: boolean;
}
export type LevelsOverview = { defined: false; xp: number; levels: [] } | { defined: true; xp: number; level: number; levels: LevelEntry[] };

export interface AttemptSummary {
  id: string;
  mode: QuizMode;
  destination_id: string | null;
  /** Quiz par catégorie ou duel limité à une catégorie. */
  category_key?: string | null;
  /** Défi quotidien : jour du défi (calendrier serveur). */
  daily_day?: string | null;
  duel_id?: string | null;
  tournament_id?: string | null;
  /** Mini-jeu (migration 0017). */
  minigame_key?: MinigameKey | null;
  /** Quiz par catégorie : difficulté choisie (migration 0021), null = toutes. */
  difficulty?: QuestionDifficulty | null;
  /** Question supplémentaire de départage d'un duel (0021). */
  is_tiebreak?: boolean;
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
  /**
   * Question IA jouable en bêta fermée SANS relecture humaine (migration 0033) : le jeu affiche une
   * mention visible. Absent sur un serveur antérieur.
   */
  unreviewed?: boolean;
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
  // Modes de jeu (migration 0013)
  'calendar_undefined',
  'daily_challenge_disabled',
  'daily_challenge_done',
  'category_quiz_disabled',
  'category_not_available',
  'duels_disabled',
  'opponent_not_found',
  'opponent_invalid',
  'no_opponent_available',
  'duel_already_pending',
  'too_many_duels',
  'duel_not_found',
  'duel_not_pending',
  'duel_expired',
  // Compétition (migration 0015)
  'seasons_disabled',
  'tournament_not_found',
  'tournament_closed',
  'tournament_not_eligible',
  'tournament_full',
  'tournament_already_played',
  // Finalisation des modes et de la compétition (migration 0021)
  'live_duels_disabled',
  'opponent_required',
  'opponent_busy',
  'duel_not_started',
  'duel_not_tiebreak',
  'tiebreak_already_played',
  'match_not_found',
  'match_closed',
  'match_already_played',
  'season_not_found',
  // Social (migration 0016)
  'social_restricted',
  'player_not_found',
  'rate_limited',
  'target_not_found',
  'already_reported',
  'question_not_answered',
  'comment_not_found',
  'too_many_suggestions',
  // Mini-jeux (migration 0018)
  'minigame_disabled',
] as const;
export type QuizError = (typeof QUIZ_ERRORS)[number] | 'network' | 'unknown';

export function quizErrorCode(error: unknown): QuizError {
  if (error instanceof TypeError) return 'network'; // fetch impossible (connexion perdue)
  const raw = (error as { message?: unknown } | null)?.message;
  const message = typeof raw === 'string' ? raw : String(error ?? '');
  if (/failed to fetch|network/i.test(message)) return 'network';
  // Jeton expiré renvoyé par l'API (PostgREST) : la session doit être renouvelée.
  if (/jwt expired|invalid jwt|PGRST30[13]/i.test(message)) return 'not_authenticated';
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
  | 'question_incomplete'
  | 'question_invalid_options'
  | 'question_media_incomplete'
  | 'question_unsourced';

/** Ce qui empêche de valider une question (mêmes règles et codes que `_question_publishable`). */
export function questionPublicationIssues(q: QuestionDraft): QuestionIssue[] {
  const issues: QuestionIssue[] = [];
  const both = (b: Bilingual) => !!b.fr?.trim() && !!b.en?.trim();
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

// --- Modes de jeu (migration 0013) -----------------------------------------------------------

/** Modes ouverts par le serveur (règles définies) ; un mode fermé n'est pas proposé. */
export interface QuizModes {
  daily_challenge: boolean;
  category: boolean;
  duel: boolean;
  /** Duel en direct : réglages du créneau définis (0021). */
  live_duel?: boolean;
}
export type DailyChallengeStatus =
  | { enabled: false }
  | {
      enabled: true;
      day: string;
      question_count: number;
      resets_at: string;
      server_now: string;
      reward: { xp: number; coins: number };
      /** Partie du jour (en cours ou terminée), ou null si pas encore jouée. */
      attempt: AttemptSummary | null;
    };
export interface CategoryEntry {
  key: string;
  parent_key: string | null;
  name: Bilingual;
  available: number;
  playable: boolean;
  /** Questions publiées par difficulté et difficultés jouables (0021). */
  by_difficulty?: Record<QuestionDifficulty, number>;
  difficulties?: QuestionDifficulty[];
}
export type CategoryCatalog = { enabled: false; categories: [] } | { enabled: true; question_count: number; categories: CategoryEntry[] };
export type DuelStatus = 'pending' | 'active' | 'tiebreak' | 'completed' | 'declined' | 'expired';
export type DuelFormat = 'async' | 'live';
export type DuelDecision = 'score' | 'tiebreak' | 'forfeit' | 'default';
export interface DuelView {
  id: string;
  role: 'challenger' | 'opponent';
  opponent: string;
  format?: DuelFormat;
  status: DuelStatus;
  category_key: string | null;
  question_count: number;
  created_at: string;
  expires_at: string;
  resolved_at: string | null;
  outcome: 'won' | 'lost' | 'draw' | 'no_contest' | null;
  mine: { attempt_id: string; status: AttemptStatus; score: number; correct_count: number } | null;
  /** Résultat de l'adversaire : seulement quand le duel est terminé (ou en départage). */
  theirs: { status: AttemptStatus; score: number; correct_count: number } | null;
  /** Duel en direct : créneau commun fixé par le serveur. */
  live_starts_at?: string | null;
  live_ends_at?: string | null;
  decided_by?: DuelDecision | null;
  /** Question supplémentaire de départage (égalité de score). */
  tiebreak?: {
    mine: { attempt_id: string; status: AttemptStatus; correct: boolean } | null;
    theirs: { status: AttemptStatus; correct: boolean } | null;
  } | null;
  /** Match de tableau d'un tournoi. */
  tournament?: { match_id: string; tournament_id: string; round: number; name: Bilingual } | null;
}
export interface DuelList {
  enabled: boolean;
  live_enabled?: boolean;
  server_now: string;
  duels: DuelView[];
}
export interface DuelStart {
  duel: DuelView;
  /** Null pour une invitation en direct (les parties sont créées à l'acceptation). */
  attempt: AttemptSummary | null;
  resumed: boolean;
}
export interface DuelLiveState {
  duel: DuelView;
  server_now: string;
  progress: {
    mine: { answered: number; score: number; status: AttemptStatus } | null;
    theirs: { answered: number; score: number; status: AttemptStatus } | null;
  } | null;
}
export interface DuelStats {
  played: number;
  won: number;
  lost: number;
  draws: number;
  live: number;
  tiebreaks: number;
  forfeits_won: number;
  current_streak: number;
  best_streak: number;
}
export interface DailyRankingEntry {
  rank: number;
  pseudonym: string;
  region_code: string;
  score: number;
  correct: number;
  duration_ms: number;
  me: boolean;
}
export interface DailyRanking {
  day: string;
  today: string;
  server_now: string;
  participants: number;
  entries: DailyRankingEntry[];
  me: { rank: number; score: number; correct: number } | null;
}
export interface DailyHistoryEntry {
  day: string;
  status: AttemptStatus;
  score: number;
  correct: number;
  total: number;
  rank: number | null;
  participants: number;
  reward: { xp?: number; coins?: number } | null;
}
export interface CategoryStat {
  key: string;
  name: Bilingual;
  answered: number;
  correct: number;
  accuracy: number | null;
  games: number;
  best_score: number | null;
  last_played: string | null;
}
