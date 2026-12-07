import type { SupabaseClient } from '@supabase/supabase-js';
import type { ReportReason, ReportTargetKind } from '@jcc/shared';

/**
 * Modération (migration 0016) : signalements (extrait figé, jamais la conversation entière),
 * restrictions sociales, commentaires des questions, suggestions des joueurs et retours (notes).
 * Accessible dès le rôle modérateur ; chaque décision est journalisée par la base.
 */
export type ReportStatus = 'open' | 'actioned' | 'dismissed';
export type ReportDecision = 'dismiss' | 'hide_content' | 'restrict';
export interface ReportRecord {
  id: string;
  /** « message » : anciens signalements de messages privés (messagerie retirée), historique seulement. */
  target_kind: ReportTargetKind | 'message';
  target_id: string;
  reason: ReportReason;
  details: string | null;
  excerpt: string | null;
  status: ReportStatus;
  decision: ReportDecision | null;
  resolution_note: string | null;
  created_at: string;
  handled_at: string | null;
  reporter: string;
  target_player: string | null;
  target_reports: number;
  target_restricted_until: string | null;
  content_hidden: boolean | null;
}
export interface SocialStatus {
  open_reports: number;
  open_suggestions: number;
  active_restrictions: number;
  hidden_comments: number;
}
export interface RestrictionRecord {
  pseudonym: string;
  until: string;
  reason: string;
  created_at: string;
}
export interface CommentRecord {
  id: string;
  question_id: string;
  prompt_fr: string | null;
  pseudonym: string;
  body: string;
  status: 'visible' | 'hidden';
  created_at: string;
}
export type SuggestionStatus = 'open' | 'accepted' | 'rejected';
export interface SuggestionRecord {
  id: string;
  kind: 'correction' | 'new_question';
  question_id: string | null;
  prompt_fr: string | null;
  category_key: string | null;
  body: string;
  status: SuggestionStatus;
  review_note: string | null;
  pseudonym: string;
  created_at: string;
  reviewed_at: string | null;
}
export interface FeedbackRecord {
  question_id: string;
  prompt_fr: string | null;
  category_key: string;
  rating_avg: number | null;
  rating_count: number;
  comment_count: number;
  open_corrections: number;
}

export interface ModerationAdmin {
  status(): Promise<SocialStatus>;
  reports(status: ReportStatus): Promise<ReportRecord[]>;
  resolve(id: string, decision: ReportDecision, note: string | null, restrictDays: number | null): Promise<void>;
  restrictions(): Promise<RestrictionRecord[]>;
  lift(pseudonym: string): Promise<void>;
  comments(status: 'visible' | 'hidden'): Promise<CommentRecord[]>;
  setCommentStatus(id: string, status: 'visible' | 'hidden'): Promise<void>;
  suggestions(status: SuggestionStatus): Promise<SuggestionRecord[]>;
  review(id: string, status: 'accepted' | 'rejected', note: string | null): Promise<void>;
  feedback(): Promise<FeedbackRecord[]>;
}

export type ModerationAdminError = 'forbidden' | 'report_closed' | 'not_found' | 'invalid_data' | 'unknown';
export function moderationAdminErrorCode(e: unknown): ModerationAdminError {
  const err = e as { code?: string; message?: string } | null;
  const msg = String(err?.message ?? e ?? '');
  if (msg.includes('report_closed')) return 'report_closed';
  if (/_not_found/.test(msg)) return 'not_found';
  if (err?.code === '42501' || /forbidden/i.test(msg)) return 'forbidden';
  if (msg.includes('invalid_request') || err?.code?.startsWith('22')) return 'invalid_data';
  return 'unknown';
}

export class SupabaseModerationAdmin implements ModerationAdmin {
  constructor(private readonly client: SupabaseClient) {}
  private async call<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
    const { data, error } = await this.client.rpc(fn, args);
    if (error) throw error;
    return data as T;
  }
  status() {
    return this.call<SocialStatus>('admin_social_status');
  }
  reports(status: ReportStatus) {
    return this.call<ReportRecord[]>('admin_reports_list', { p_status: status });
  }
  async resolve(id: string, decision: ReportDecision, note: string | null, restrictDays: number | null) {
    await this.call('admin_report_resolve', { p_id: id, p_decision: decision, p_note: note, p_restrict_days: restrictDays });
  }
  restrictions() {
    return this.call<RestrictionRecord[]>('admin_restrictions_list');
  }
  async lift(pseudonym: string) {
    await this.call('admin_restriction_lift', { p_pseudonym: pseudonym });
  }
  comments(status: 'visible' | 'hidden') {
    return this.call<CommentRecord[]>('admin_question_comments', { p_status: status, p_question_id: null });
  }
  async setCommentStatus(id: string, status: 'visible' | 'hidden') {
    await this.call('admin_question_comment_set_status', { p_id: id, p_status: status });
  }
  suggestions(status: SuggestionStatus) {
    return this.call<SuggestionRecord[]>('admin_suggestions_list', { p_status: status });
  }
  async review(id: string, status: 'accepted' | 'rejected', note: string | null) {
    await this.call('admin_suggestion_review', { p_id: id, p_status: status, p_note: note });
  }
  feedback() {
    return this.call<FeedbackRecord[]>('admin_question_feedback');
  }
}
