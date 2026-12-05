import type { SupabaseClient } from '@supabase/supabase-js';
import type { AnswerResult, AttemptState, AttemptSummary, LivesState, NextResult, PlayerProgression, QuizRules, StartResult } from '@jcc/shared';

/**
 * Accès du jeu au moteur de quiz serveur (bloc S8). Le client n'envoie que des intentions
 * (démarrer, afficher la suite, choisir une proposition) : il ne transmet jamais de temps, de
 * score ni de résultat, et ne reçoit la bonne réponse qu'après avoir répondu.
 * L'écran de quiz sera branché sur cette interface dans un bloc ultérieur.
 */
export interface QuizApi {
  rules(): Promise<QuizRules>;
  lives(): Promise<LivesState>;
  /** requestId : généré une fois par clic ; renvoyé tel quel en cas de nouvelle tentative réseau. */
  startAdventure(destinationId: string, requestId: string): Promise<StartResult>;
  next(attemptId: string): Promise<NextResult>;
  /** optionId null : délai écoulé côté client (le serveur vérifie de toute façon l'échéance). */
  answer(attemptId: string, position: number, optionId: string | null): Promise<AnswerResult>;
  abandon(attemptId: string): Promise<{ attempt: AttemptSummary; lives: LivesState }>;
  state(attemptId: string): Promise<AttemptState>;
  activeAttempt(): Promise<AttemptSummary | null>;
  /** Niveau, XP et Quiz Coins calculés par le serveur (lecture seule). */
  progression(): Promise<PlayerProgression>;
}

export class SupabaseQuizApi implements QuizApi {
  constructor(private readonly client: SupabaseClient) {}

  private async call<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
    const { data, error } = await this.client.rpc(fn, args);
    if (error) throw error;
    return data as T;
  }

  rules() {
    return this.call<QuizRules>('quiz_rules');
  }
  lives() {
    return this.call<LivesState>('get_my_lives');
  }
  startAdventure(destinationId: string, requestId: string) {
    return this.call<StartResult>('quiz_start_adventure', { p_destination_id: destinationId, p_request_id: requestId });
  }
  next(attemptId: string) {
    return this.call<NextResult>('quiz_next_question', { p_attempt_id: attemptId });
  }
  answer(attemptId: string, position: number, optionId: string | null) {
    return this.call<AnswerResult>('quiz_submit_answer', { p_attempt_id: attemptId, p_position: position, p_option_id: optionId });
  }
  abandon(attemptId: string) {
    return this.call<{ attempt: AttemptSummary; lives: LivesState }>('quiz_abandon_attempt', { p_attempt_id: attemptId });
  }
  state(attemptId: string) {
    return this.call<AttemptState>('quiz_attempt_state', { p_attempt_id: attemptId });
  }
  activeAttempt() {
    return this.call<AttemptSummary | null>('quiz_my_active_attempt');
  }
  progression() {
    return this.call<PlayerProgression>('get_my_progress');
  }
}

/**
 * Répète une requête idempotente après une coupure réseau (mêmes arguments, donc même résultat
 * côté serveur : aucune double réponse, perte de vie ou récompense). Les refus métier ne sont
 * jamais répétés.
 */
export async function withNetworkRetry<T>(
  fn: () => Promise<T>,
  { attempts = 3, delayMs = 800, sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms)) } = {},
): Promise<T> {
  let lastError: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      const network = error instanceof TypeError || /failed to fetch|network/i.test(String((error as { message?: unknown })?.message ?? ''));
      if (!network || i === attempts - 1) throw error;
      await sleep(delayMs * (i + 1));
    }
  }
  throw lastError;
}
