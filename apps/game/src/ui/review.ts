import {
  bilingual,
  quizErrorCode,
  type BackendMode,
  type CategoryCatalog,
  type Locale,
  type QuestionFeedback,
  type QuizError,
  type ReviewedQuestion,
  type Suggestion,
} from '@jcc/shared';
import type { SocialApi } from '../game/social';
import type { I18n, MessageKey } from '../i18n';
import type { QuizApi } from '../quiz/quizApi';
import { bindHeader, escapeHtml, headerHtml } from './chrome';

export interface ReviewDeps {
  i18n: I18n;
  mode: BackendMode;
  social: SocialApi;
  quiz: QuizApi;
  /** Partie terminée à revoir ; null : seulement « proposer une question » et « mes suggestions ». */
  attemptId: string | null;
  onLocaleChange: (l: Locale) => void;
  onBack: () => void;
  rerender: () => void;
}

type Loaded<T> = T | 'loading' | { error: QuizError };
const isErr = (v: unknown): v is { error: QuizError } => typeof v === 'object' && v !== null && 'error' in v && Object.keys(v).length === 1;

/**
 * Avis sur les questions d'une partie terminée : note (1 à 5), commentaires des joueurs qui
 * ont répondu, signalement d'un commentaire, suggestion de correction ; proposition d'une
 * nouvelle question. Rien n'est publié automatiquement : l'équipe éditoriale examine tout.
 */
export class ReviewScreen {
  private list: Loaded<ReviewedQuestion[]> = 'loading';
  private mine: Loaded<Suggestion[]> = 'loading';
  private catalog: CategoryCatalog | null = null;
  open: { questionId: string; data: Loaded<QuestionFeedback> } | null = null;
  private suggesting = false;
  private reporting: string | null = null;
  private busy = false;
  private notice: { ok: boolean; key: MessageKey } | null = null;

  constructor(private readonly deps: ReviewDeps) {}

  private async get<T>(fn: () => Promise<T>): Promise<Loaded<T>> {
    try {
      return await fn();
    } catch (e) {
      return { error: quizErrorCode(e) };
    }
  }

  async load() {
    const { social, attemptId } = this.deps;
    [this.list, this.mine] = await Promise.all([
      attemptId ? this.get(() => social.review(attemptId)) : Promise.resolve([] as ReviewedQuestion[]),
      this.get(() => social.suggestions()),
    ]);
    if (!this.catalog) this.catalog = await this.deps.quiz.categories().catch(() => null);
    if (this.open) this.open.data = await this.get(() => social.feedback(this.open!.questionId));
    this.deps.rerender();
  }

  toggle(questionId: string) {
    this.open = this.open?.questionId === questionId ? null : { questionId, data: 'loading' };
    this.suggesting = false;
    this.reporting = null;
    this.notice = null;
    this.deps.rerender();
    if (this.open) void this.get(() => this.deps.social.feedback(questionId)).then((d) => {
      if (this.open?.questionId === questionId) this.open.data = d;
      this.deps.rerender();
    });
  }

  private async act(fn: () => Promise<unknown>, ok?: MessageKey) {
    if (this.busy) return;
    this.busy = true;
    this.notice = null;
    this.deps.rerender();
    try {
      await fn();
      if (ok) this.notice = { ok: true, key: ok };
    } catch (e) {
      this.notice = { ok: false, key: `quiz.error.${quizErrorCode(e)}` as MessageKey };
    }
    this.busy = false;
    await this.load();
  }

  rate(q: string, r: number) {
    return this.act(() => this.deps.social.rate(q, r), 'review.rated');
  }
  comment(q: string, body: string) {
    if (!body.trim()) return;
    return this.act(() => this.deps.social.comment(q, body.trim()), 'review.commented');
  }
  deleteComment(id: string) {
    return this.act(() => this.deps.social.deleteComment(id));
  }
  reportComment(id: string, reason: 'insult' | 'spam' | 'inappropriate' | 'other') {
    this.reporting = null;
    return this.act(() => this.deps.social.report('question_comment', id, reason, null), 'social.reported');
  }
  suggestCorrection(q: string, body: string) {
    return this.act(async () => {
      await this.deps.social.suggest('correction', q, null, body.trim());
      this.suggesting = false;
    }, 'review.suggested');
  }
  proposeQuestion(category: string, body: string) {
    return this.act(() => this.deps.social.suggest('new_question', null, category || null, body.trim()), 'review.suggested');
  }

  private t(key: MessageKey, params?: Record<string, string | number>) {
    return this.deps.i18n.t(key, params);
  }

  private feedbackHtml(q: string, d: Loaded<QuestionFeedback>) {
    if (d === 'loading') return `<p role="status">${this.t('common.loading')}</p>`;
    if (isErr(d)) return `<p class="form-error" role="alert">${this.t(`quiz.error.${d.error}` as MessageKey)}</p>`;
    const stars = [1, 2, 3, 4, 5]
      .map((n) => `<button type="button" class="emoji ${d.my_rating !== null && n <= d.my_rating ? 'on' : ''}" data-rate="${n}" aria-pressed="${d.my_rating === n}" aria-label="${this.t('review.rateN', { n })}">★</button>`)
      .join('');
    const avg = d.rating_count ? this.t('review.average', { avg: Number(d.rating_avg).toFixed(1), n: d.rating_count }) : this.t('review.noRatings');
    const comments = d.comments.length
      ? `<ul class="duels">${d.comments
          .map(
            (c) => `<li class="duel"><p><strong>${escapeHtml(c.pseudonym)}</strong> · <span class="hint">${new Date(c.created_at).toLocaleDateString(this.deps.i18n.locale)}</span></p>
              <p>${escapeHtml(c.body)}</p><p>${
                c.mine
                  ? `<button type="button" class="link" data-del-comment="${c.id}">${this.t('review.delete')}</button>`
                  : this.reporting === c.id
                    ? `${(['insult', 'spam', 'inappropriate', 'other'] as const).map((r) => `<button type="button" class="secondary" data-report-comment="${c.id}" data-reason="${r}">${this.t(`social.reason.${r}`)}</button>`).join(' ')}`
                    : `<button type="button" class="link" data-start-report="${c.id}">${this.t('social.report')}</button>`
              }</p></li>`,
          )
          .join('')}</ul>`
      : `<p class="hint">${this.t('review.noComments')}</p>`;
    return `<div class="feedback" data-feedback="${q}">
      <p class="stars" role="group" aria-label="${this.t('review.yourRating')}">${stars}</p><p class="hint">${avg}</p>
      <h4>${this.t('review.comments')}</h4>${comments}
      <form class="comment-form"><label>${this.t('review.addComment')}<textarea name="body" maxlength="500" rows="2" required></textarea></label>
        <button type="submit" class="secondary">${this.t('review.publish')}</button></form>
      ${
        this.suggesting
          ? `<form class="suggest-form"><label>${this.t('review.correctionLabel')}<textarea name="body" minlength="10" maxlength="1000" rows="3" required></textarea></label>
              <p class="hint">${this.t('review.correctionHint')}</p>
              <button type="submit" class="primary">${this.t('review.sendSuggestion')}</button></form>`
          : `<p><button type="button" class="link" id="rev-suggest">${this.t('review.suggestCorrection')}</button>${d.my_open_suggestions ? ` <span class="pill">${this.t('review.pending', { n: d.my_open_suggestions })}</span>` : ''}</p>`
      }</div>`;
  }

  render(root: HTMLElement) {
    const { i18n } = this.deps;
    const list =
      this.deps.attemptId === null
        ? ''
        : `<section class="card eco-card" aria-labelledby="rev-q"><h2 id="rev-q">${this.t('review.title')}</h2><p class="hint">${this.t('review.intro')}</p>
          ${
            this.list === 'loading'
              ? `<p role="status">${this.t('common.loading')}</p>`
              : isErr(this.list)
                ? `<p class="form-error" role="alert">${this.t(`quiz.error.${this.list.error}` as MessageKey)}</p>`
                : `<ol class="duels">${this.list
                    .map(
                      (q) => `<li class="duel"><p>${q.is_correct ? '✓' : '✗'} ${escapeHtml(bilingual(q.prompt, i18n.locale) ?? '')}</p>
                        <p><button type="button" class="secondary" data-open="${q.question_id}" aria-expanded="${this.open?.questionId === q.question_id}">${this.t('review.giveOpinion')}</button>
                        ${q.my_rating ? `<span class="hint">${this.t('review.myRating', { n: q.my_rating })}</span>` : ''}</p>
                        ${this.open?.questionId === q.question_id ? this.feedbackHtml(q.question_id, this.open.data) : ''}</li>`,
                    )
                    .join('')}</ol>`
          }</section>`;
    const cats = this.catalog?.categories ?? [];
    const propose = `<section class="card eco-card" aria-labelledby="rev-new"><h2 id="rev-new">${this.t('review.proposeTitle')}</h2>
      <form id="rev-propose"><label>${this.t('review.category')}<select name="category"><option value="">${this.t('review.anyCategory')}</option>
        ${cats.map((c) => `<option value="${escapeHtml(c.key)}">${escapeHtml(bilingual(c.name, i18n.locale) ?? c.key)}</option>`).join('')}</select></label>
        <label>${this.t('review.proposeLabel')}<textarea name="body" minlength="10" maxlength="1000" rows="3" required></textarea></label>
        <p class="hint">${this.t('review.proposeHint')}</p>
        <button type="submit" class="secondary">${this.t('review.sendSuggestion')}</button></form></section>`;
    const mine =
      this.mine === 'loading' || isErr(this.mine) || !this.mine.length
        ? ''
        : `<section class="card eco-card" aria-labelledby="rev-mine"><h2 id="rev-mine">${this.t('review.mine')}</h2><ul class="duels">${this.mine
            .map(
              (s) => `<li class="duel"><p><span class="pill">${this.t(`review.status.${s.status}`)}</span> ${this.t(`review.kind.${s.kind}`)}</p>
                <p>${escapeHtml(s.body)}</p>${s.review_note ? `<p class="hint">${escapeHtml(s.review_note)}</p>` : ''}</li>`,
            )
            .join('')}</ul></section>`;
    root.innerHTML = `${headerHtml(i18n, this.deps.mode)}
      <main class="economy modes review">
        <button type="button" class="link" id="rev-back">${this.t('modes.back')}</button>
        ${this.notice ? `<p class="${this.notice.ok ? 'notice' : 'form-error'}" role="${this.notice.ok ? 'status' : 'alert'}">${this.t(this.notice.key)}</p>` : ''}
        ${list}${propose}${mine}
      </main>`;
    bindHeader(root, this.deps.onLocaleChange);
    const on = (sel: string, fn: (el: HTMLElement) => void) => root.querySelectorAll<HTMLElement>(sel).forEach((b) => b.addEventListener('click', () => fn(b)));
    root.querySelector('#rev-back')?.addEventListener('click', () => this.deps.onBack());
    on('[data-open]', (b) => this.toggle(b.dataset.open!));
    const q = this.open?.questionId;
    if (q) {
      on('[data-rate]', (b) => void this.rate(q, Number(b.dataset.rate)));
      on('[data-del-comment]', (b) => void this.deleteComment(b.dataset.delComment!));
      on('[data-start-report]', (b) => ((this.reporting = b.dataset.startReport!), this.deps.rerender()));
      on('[data-report-comment]', (b) => void this.reportComment(b.dataset.reportComment!, b.dataset.reason as 'spam'));
      root.querySelector('#rev-suggest')?.addEventListener('click', () => ((this.suggesting = true), this.deps.rerender()));
      root.querySelector<HTMLFormElement>('.comment-form')?.addEventListener('submit', (e) => {
        e.preventDefault();
        void this.comment(q, (e.target as HTMLFormElement).querySelector<HTMLTextAreaElement>('textarea')!.value);
      });
      root.querySelector<HTMLFormElement>('.suggest-form')?.addEventListener('submit', (e) => {
        e.preventDefault();
        void this.suggestCorrection(q, (e.target as HTMLFormElement).querySelector<HTMLTextAreaElement>('textarea')!.value);
      });
    }
    root.querySelector<HTMLFormElement>('#rev-propose')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const f = e.target as HTMLFormElement;
      void this.proposeQuestion(f.querySelector<HTMLSelectElement>('select')!.value, f.querySelector<HTMLTextAreaElement>('textarea')!.value);
    });
  }
}
