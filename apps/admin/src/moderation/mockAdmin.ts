import { roleAtLeast, type AdminRole } from '@jcc/shared';
import type {
  CommentRecord,
  FeedbackRecord,
  ModerationAdmin,
  ReportDecision,
  ReportRecord,
  ReportStatus,
  RestrictionRecord,
  SuggestionRecord,
  SuggestionStatus,
} from './admin';

/**
 * Mode simulé : mêmes refus principaux que la base, données en mémoire. Vide au départ (aucun
 * joueur simulé) ; `seed` sert seulement aux tests de l'interface.
 */
export class MockModerationAdmin implements ModerationAdmin {
  readonly data = {
    reports: [] as ReportRecord[],
    restrictions: [] as RestrictionRecord[],
    comments: [] as CommentRecord[],
    suggestions: [] as SuggestionRecord[],
    feedback: [] as FeedbackRecord[],
  };
  constructor(private readonly role: () => AdminRole | null) {}

  seed(d: Partial<MockModerationAdmin['data']>) {
    Object.assign(this.data, structuredClone(d));
  }
  private need() {
    if (!roleAtLeast(this.role(), 'moderator')) throw Object.assign(new Error('forbidden'), { code: '42501' });
  }
  async status() {
    this.need();
    return {
      open_reports: this.data.reports.filter((r) => r.status === 'open').length,
      open_suggestions: this.data.suggestions.filter((s) => s.status === 'open').length,
      active_restrictions: this.data.restrictions.length,
      hidden_comments: this.data.comments.filter((c) => c.status === 'hidden').length,
    };
  }
  async reports(status: ReportStatus) {
    this.need();
    return structuredClone(this.data.reports.filter((r) => r.status === status));
  }
  async resolve(id: string, decision: ReportDecision, note: string | null, days: number | null) {
    this.need();
    const r = this.data.reports.find((x) => x.id === id);
    if (!r) throw new Error('report_not_found');
    if (r.status !== 'open') throw new Error('report_closed');
    if ((decision === 'hide_content' && r.target_kind === 'player') || (decision === 'restrict' && (!days || days < 1 || days > 365)))
      throw new Error('invalid_request');
    const now = new Date().toISOString();
    if (decision !== 'dismiss' && r.target_kind !== 'player') r.content_hidden = true;
    if (decision === 'restrict' && r.target_player) {
      const until = new Date(Date.now() + days! * 86_400_000).toISOString();
      this.data.restrictions = this.data.restrictions.filter((x) => x.pseudonym !== r.target_player);
      this.data.restrictions.push({ pseudonym: r.target_player, until, reason: note || r.reason, created_at: now });
      r.target_restricted_until = until;
    }
    for (const x of this.data.reports.filter((y) => y.status === 'open' && y.target_id === r.target_id))
      Object.assign(x, { status: decision === 'dismiss' ? 'dismissed' : 'actioned', decision, resolution_note: note, handled_at: now });
  }
  async restrictions() {
    this.need();
    return structuredClone(this.data.restrictions);
  }
  async lift(pseudonym: string) {
    this.need();
    this.data.restrictions = this.data.restrictions.filter((x) => x.pseudonym !== pseudonym);
  }
  async comments(status: 'visible' | 'hidden') {
    this.need();
    return structuredClone(this.data.comments.filter((c) => c.status === status));
  }
  async setCommentStatus(id: string, status: 'visible' | 'hidden') {
    this.need();
    const c = this.data.comments.find((x) => x.id === id);
    if (!c) throw new Error('comment_not_found');
    c.status = status;
  }
  async suggestions(status: SuggestionStatus) {
    this.need();
    return structuredClone(this.data.suggestions.filter((s) => s.status === status));
  }
  async review(id: string, status: 'accepted' | 'rejected', note: string | null) {
    this.need();
    const s = this.data.suggestions.find((x) => x.id === id && x.status === 'open');
    if (!s) throw new Error('suggestion_not_found');
    Object.assign(s, { status, review_note: note, reviewed_at: new Date().toISOString() });
  }
  async feedback() {
    this.need();
    return structuredClone(this.data.feedback);
  }
}
