import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  ActivityPing,
  MyBlocks,
  NotificationList,
  PlayerCard,
  PublicProfile,
  QuestionFeedback,
  ReportReason,
  ReportTargetKind,
  ReviewedQuestion,
  Suggestion,
} from '@jcc/shared';

/**
 * Social (migrations 0016-0017) : profils publics, blocage, notifications, signalements, avis
 * sur les questions. Pas d'amis, de statut en ligne ni de messagerie privée.
 * Toutes les décisions sont prises par le serveur.
 */
export interface SocialApi {
  /** Activité (toutes les 60 s) : notifications non lues, offre de retour. */
  /** `lastScreen` : écran sur lequel la session PRÉCÉDENTE s'est terminée (statistiques agrégées). */
  ping(lastScreen?: string | null): Promise<ActivityPing>;
  /** Erreur affichée au joueur : code connu seulement (jamais le message technique). */
  logError(code: string, screen: string): Promise<void>;
  search(query: string): Promise<PlayerCard[]>;
  profile(pseudonym: string): Promise<PublicProfile>;
  blocks(): Promise<MyBlocks>;
  block(pseudonym: string): Promise<unknown>;
  unblock(pseudonym: string): Promise<unknown>;
  notifications(limit?: number): Promise<NotificationList>;
  markRead(ids: string[] | null): Promise<{ unread: number }>;
  report(kind: ReportTargetKind, target: string, reason: ReportReason, details: string | null): Promise<unknown>;
  review(attemptId: string): Promise<ReviewedQuestion[]>;
  feedback(questionId: string): Promise<QuestionFeedback>;
  rate(questionId: string, rating: number): Promise<QuestionFeedback>;
  comment(questionId: string, body: string): Promise<QuestionFeedback>;
  deleteComment(commentId: string): Promise<QuestionFeedback>;
  suggest(kind: 'correction' | 'new_question', questionId: string | null, categoryKey: string | null, body: string): Promise<unknown>;
  suggestions(): Promise<Suggestion[]>;
}

export class SupabaseSocialApi implements SocialApi {
  constructor(private readonly client: SupabaseClient) {}

  private async call<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
    const { data, error } = await this.client.rpc(fn, args);
    if (error) throw error;
    return data as T;
  }
  ping(lastScreen: string | null = null) {
    return this.call<ActivityPing>('activity_ping', { p_last_screen: lastScreen });
  }
  async logError(code: string, screen: string) {
    await this.call('log_client_error', { p_code: code, p_screen: screen });
  }
  search(query: string) {
    return this.call<PlayerCard[]>('players_search', { p_query: query });
  }
  profile(pseudonym: string) {
    return this.call<PublicProfile>('public_profile', { p_pseudonym: pseudonym });
  }
  blocks() {
    return this.call<MyBlocks>('my_blocks');
  }
  block(pseudonym: string) {
    return this.call('player_block', { p_pseudonym: pseudonym });
  }
  unblock(pseudonym: string) {
    return this.call('player_unblock', { p_pseudonym: pseudonym });
  }
  notifications(limit = 30) {
    return this.call<NotificationList>('notifications_list', { p_limit: limit });
  }
  markRead(ids: string[] | null) {
    return this.call<{ unread: number }>('notifications_mark_read', { p_ids: ids });
  }
  report(kind: ReportTargetKind, target: string, reason: ReportReason, details: string | null) {
    return this.call('report_create', { p_kind: kind, p_target: target, p_reason: reason, p_details: details });
  }
  review(attemptId: string) {
    return this.call<ReviewedQuestion[]>('quiz_attempt_review', { p_attempt_id: attemptId });
  }
  feedback(questionId: string) {
    return this.call<QuestionFeedback>('question_feedback', { p_question_id: questionId });
  }
  rate(questionId: string, rating: number) {
    return this.call<QuestionFeedback>('question_rate', { p_question_id: questionId, p_rating: rating });
  }
  comment(questionId: string, body: string) {
    return this.call<QuestionFeedback>('question_comment_add', { p_question_id: questionId, p_body: body });
  }
  deleteComment(commentId: string) {
    return this.call<QuestionFeedback>('question_comment_delete', { p_comment_id: commentId });
  }
  suggest(kind: 'correction' | 'new_question', questionId: string | null, categoryKey: string | null, body: string) {
    return this.call('suggestion_create', { p_kind: kind, p_question_id: questionId, p_category_key: categoryKey, p_body: body });
  }
  suggestions() {
    return this.call<Suggestion[]>('my_suggestions');
  }
}
