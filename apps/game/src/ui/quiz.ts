import {
  bilingual,
  clockOffsetMs,
  quizErrorCode,
  remainingMs,
  type AttemptSummary,
  type BackendMode,
  type Bilingual,
  type LivesState,
  type Locale,
  type NextResult,
  type QuestionCorrection,
  type QuizError,
  type ServedQuestion,
} from '@jcc/shared';
import type { I18n, MessageKey } from '../i18n';
import { withNetworkRetry, type QuizApi } from '../quiz/quizApi';
import { bindHeader, escapeHtml, headerHtml } from './chrome';

export interface QuizDeps {
  i18n: I18n;
  mode: BackendMode;
  quiz: QuizApi;
  onLocaleChange: (l: Locale) => void;
  /** Fin de l'écran (retour carte) ; replay : rejouer la même destination. */
  onExit: (replayDestinationId?: string) => void;
  rerender: () => void;
  /** Injectables pour les tests. */
  now?: () => number;
  confirm?: (message: string) => boolean;
}

type Phase =
  | { kind: 'loading' }
  | { kind: 'question'; question: ServedQuestion; submitting: boolean }
  | { kind: 'correction'; question: ServedQuestion; correction: QuestionCorrection }
  | { kind: 'paused' }
  | { kind: 'finished' }
  | { kind: 'error'; code: QuizError; retry: () => void };

const t = (b: Bilingual, l: Locale) => escapeHtml(bilingual(b, l) ?? '');

/**
 * Écran de partie. Le SERVEUR décide de tout (questions, échéance, correction, score, vies,
 * réussite) : l'écran envoie des intentions et affiche ce qu'il reçoit. Le chronomètre affiché
 * est calé sur l'heure du serveur ; à l'échéance, l'écran demande la correction (réponse vide).
 */
export class QuizScreen {
  private phase: Phase = { kind: 'loading' };
  private attempt: AttemptSummary | null = null;
  private lives: LivesState | null = null;
  private offset = 0;
  private correctionSeconds = 5;
  private notice: MessageKey | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private autoNextAt: number | null = null;
  private disposed = false;

  constructor(private readonly deps: QuizDeps) {}

  private now() {
    return (this.deps.now ?? Date.now)();
  }

  /** Nouvelle partie (un identifiant de demande par clic : une répétition réseau reprend la même partie). */
  async start(destinationId: string) {
    const requestId = crypto.randomUUID();
    await this.guard(async () => {
      void this.loadRules();
      const res = await withNetworkRetry(() => this.deps.quiz.startAdventure(destinationId, requestId));
      this.attempt = res.attempt;
      this.lives = res.lives;
      if (res.resumed) this.notice = 'quiz.resumed';
      await this.advance();
    }, () => void this.start(destinationId));
  }

  /** Reprise d'une partie en cours (après rechargement, déconnexion ou depuis l'accueil). */
  async resume(attemptId: string) {
    await this.guard(async () => {
      void this.loadRules();
      const st = await withNetworkRetry(() => this.deps.quiz.state(attemptId));
      this.attempt = st.attempt;
      this.lives = st.lives;
      this.offset = clockOffsetMs(st.server_now, this.now());
      this.notice = 'quiz.resumed';
      if (st.attempt.status !== 'in_progress') return this.show({ kind: 'finished' });
      // Question déjà affichée : on la remontre avec SON échéance (aucun temps offert).
      if (st.question) return this.show({ kind: 'question', question: st.question, submitting: false });
      await this.advance();
    }, () => void this.resume(attemptId));
  }

  private async loadRules() {
    try {
      this.correctionSeconds = (await this.deps.quiz.rules()).correction_seconds;
    } catch {
      /* valeur par défaut */
    }
  }

  private async advance() {
    const res: NextResult = await withNetworkRetry(() => this.deps.quiz.next(this.attempt!.id));
    this.attempt = res.attempt;
    this.lives = res.lives;
    this.offset = clockOffsetMs(res.server_now, this.now());
    if (res.expired_correction) this.notice = 'quiz.recovered';
    if (res.attempt.status !== 'in_progress') return this.show({ kind: 'finished' });
    if (res.paused) return this.show({ kind: 'paused' });
    if (res.question) return this.show({ kind: 'question', question: res.question, submitting: false });
    this.show({ kind: 'finished' });
  }

  async answer(optionId: string | null) {
    const p = this.phase;
    if (p.kind !== 'question' || p.submitting) return;
    this.phase = { ...p, submitting: true };
    this.deps.rerender();
    await this.guard(async () => {
      const res = await withNetworkRetry(() => this.deps.quiz.answer(this.attempt!.id, p.question.position, optionId));
      this.attempt = res.attempt;
      this.lives = res.lives;
      this.offset = clockOffsetMs(res.server_now, this.now());
      this.notice = null;
      this.autoNextAt = res.attempt.status === 'in_progress' ? this.now() + this.correctionSeconds * 1000 : null;
      this.show({ kind: 'correction', question: p.question, correction: res.correction });
    }, () => {
      // Même réponse renvoyée : le serveur rend la même correction (aucune double perte de vie).
      this.phase = { kind: 'question', question: p.question, submitting: false };
      void this.answer(optionId);
    });
  }

  async next() {
    if (this.phase.kind !== 'correction') return;
    this.autoNextAt = null;
    if (this.attempt?.status !== 'in_progress') return this.show({ kind: 'finished' });
    this.phase = { kind: 'loading' };
    this.deps.rerender();
    await this.guard(() => this.advance(), () => void this.next());
  }

  async abandon() {
    if (!this.attempt || this.attempt.status !== 'in_progress') return;
    const ask = this.deps.confirm ?? ((m: string) => window.confirm(m));
    if (!ask(this.deps.i18n.t('quiz.abandonConfirm'))) return;
    await this.guard(async () => {
      const res = await this.deps.quiz.abandon(this.attempt!.id);
      this.notice = null;
      this.attempt = res.attempt;
      this.lives = res.lives;
      this.show({ kind: 'finished' });
    }, () => void this.abandon());
  }

  /** Pause (zéro vie) : redemande la suite ; le serveur reprend quand une vie est revenue. */
  async checkAgain() {
    this.phase = { kind: 'loading' };
    this.deps.rerender();
    await this.guard(() => this.advance(), () => void this.checkAgain());
  }

  dispose() {
    this.disposed = true;
    this.stopTimer();
  }

  private async guard(fn: () => Promise<void>, retry: () => void) {
    try {
      await fn();
    } catch (e) {
      this.show({ kind: 'error', code: quizErrorCode(e), retry });
    }
  }

  private show(phase: Phase) {
    if (this.disposed) return;
    this.phase = phase;
    this.stopTimer();
    if (phase.kind === 'question' || phase.kind === 'correction') this.timer = setInterval(() => this.tick(), 200);
    this.deps.rerender();
  }

  private stopTimer() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** Met à jour le chronomètre sans redessiner l'écran ; déclenche l'expiration. */
  tick() {
    const p = this.phase;
    if (p.kind === 'question') {
      const left = remainingMs(p.question.deadline_at, this.now(), this.offset);
      const label = document.getElementById('quiz-time');
      const bar = document.getElementById('quiz-bar');
      if (label) label.textContent = this.deps.i18n.t('quiz.seconds', { s: Math.ceil(left / 1000) });
      if (bar) bar.style.width = `${(100 * left) / p.question.time_limit_ms}%`;
      if (left <= 0 && !p.submitting) void this.answer(null);
    } else if (p.kind === 'correction' && this.autoNextAt !== null) {
      const left = this.autoNextAt - this.now();
      const el = document.getElementById('quiz-auto');
      if (el) el.textContent = this.deps.i18n.t('quiz.autoNext', { s: Math.max(0, Math.ceil(left / 1000)) });
      if (left <= 0) void this.next();
    }
  }

  render(root: HTMLElement) {
    const { i18n } = this.deps;
    const a = this.attempt;
    const status = a
      ? `<div class="quiz-status">
          <span class="pill">${i18n.t('quiz.progress', { n: Math.min(a.answered_count + (this.phase.kind === 'question' ? 1 : 0), a.question_count) || 1, total: a.question_count })}</span>
          <span class="pill" aria-live="polite">${i18n.t('quiz.score', { score: a.score })}</span>
          ${this.lives ? `<span class="pill" aria-live="polite">${i18n.t('quiz.lives', { current: this.lives.current, max: this.lives.max })}</span>` : ''}
        </div>`
      : '';
    root.innerHTML = `${headerHtml(i18n, this.deps.mode)}
      <main class="quiz">
        ${status}
        ${this.notice ? `<p class="notice" role="status">${i18n.t(this.notice)}</p>` : ''}
        <section class="card quiz-card">${this.body()}</section>
        ${a?.status === 'in_progress' && this.phase.kind !== 'loading' ? `<button type="button" class="link" id="quiz-abandon">${i18n.t('quiz.abandon')}</button>` : ''}
      </main>`;
    bindHeader(root, this.deps.onLocaleChange);
    root.querySelectorAll<HTMLButtonElement>('[data-option]').forEach((b) => b.addEventListener('click', () => void this.answer(b.dataset.option!)));
    root.querySelector('#quiz-next')?.addEventListener('click', () => void this.next());
    root.querySelector('#quiz-abandon')?.addEventListener('click', () => void this.abandon());
    root.querySelector('#quiz-map')?.addEventListener('click', () => this.deps.onExit());
    root.querySelector('#quiz-replay')?.addEventListener('click', () => this.deps.onExit(a?.destination_id ?? undefined));
    root.querySelector('#quiz-check')?.addEventListener('click', () => void this.checkAgain());
    root.querySelector('#quiz-retry')?.addEventListener('click', () => (this.phase as { retry: () => void }).retry());
    this.tick();
    if (this.phase.kind === 'question' && !this.phase.submitting) root.querySelector<HTMLElement>('#quiz-prompt')?.focus();
    if (this.phase.kind === 'correction') root.querySelector<HTMLElement>('#quiz-verdict')?.focus();
  }

  private body(): string {
    const { i18n } = this.deps;
    const l = i18n.locale;
    const p = this.phase;
    switch (p.kind) {
      case 'loading':
        return `<p role="status">${i18n.t('quiz.loading')}</p>`;
      case 'question': {
        const q = p.question;
        return `<div class="timer" role="timer" aria-label="${i18n.t('quiz.timer')}">
            <div class="timer-bar"><div id="quiz-bar"></div></div><span id="quiz-time"></span></div>
          <h2 id="quiz-prompt" tabindex="-1">${t(q.prompt, l)}</h2>
          <div class="options">${q.options
            .map((o) => `<button type="button" class="option" data-option="${o.id}" ${p.submitting ? 'disabled' : ''}>${t(o.label, l)}</button>`)
            .join('')}</div>`;
      }
      case 'correction': {
        const { question: q, correction: c } = p;
        const verdict = c.is_correct ? 'quiz.correct' : c.timed_out ? 'quiz.timedOut' : 'quiz.wrong';
        const right = q.options.find((o) => o.id === c.correct_option_id);
        const last = this.attempt?.status !== 'in_progress';
        return `<h2 id="quiz-verdict" tabindex="-1" class="${c.is_correct ? 'success' : 'failure'}">${i18n.t(verdict)}</h2>
          <p class="hint">${t(q.prompt, l)}</p>
          <div class="options">${q.options
            .map((o) => {
              const cls = o.id === c.correct_option_id ? ' right' : o.id === c.chosen_option_id ? ' chosen-wrong' : '';
              return `<div class="option${cls}">${t(o.label, l)}</div>`;
            })
            .join('')}</div>
          ${!c.is_correct && right ? `<p>${i18n.t('quiz.answerWas', { answer: t(right.label, l) })}</p>` : ''}
          <p>${c.is_correct ? i18n.t('quiz.points', { points: c.points }) : ''} ${c.life_lost ? `<strong class="failure">${i18n.t('quiz.lifeLost')}</strong>` : ''}</p>
          <h3>${i18n.t('quiz.explanation')}</h3><p>${t(c.explanation, l)}</p>
          <h3>${i18n.t('quiz.fact')}</h3><p>${t(c.fact, l)}</p>
          <button type="button" class="primary" id="quiz-next">${i18n.t(last ? 'quiz.seeResult' : 'quiz.next')}</button>
          ${last ? '' : `<p class="hint" id="quiz-auto" aria-live="off"></p>`}`;
      }
      case 'paused': {
        const at = this.lives?.next_life_at ? new Date(new Date(this.lives.next_life_at).getTime() - this.offset) : null;
        const time = at ? at.toLocaleTimeString(l, { hour: '2-digit', minute: '2-digit' }) : '';
        return `<h2>${i18n.t('quiz.paused')}</h2>
          ${time ? `<p>${i18n.t('quiz.nextLife', { time })}</p>` : ''}
          <p class="hint">${i18n.t('quiz.keptForLater')}</p>
          <button type="button" class="primary" id="quiz-check">${i18n.t('quiz.checkAgain')}</button>
          <button type="button" class="secondary" id="quiz-map">${i18n.t('quiz.backToMap')}</button>`;
      }
      case 'finished': {
        const a = this.attempt!;
        const title = a.status === 'passed' ? 'quiz.passed' : a.status === 'abandoned' ? 'quiz.abandoned' : a.status === 'expired' ? 'quiz.expired' : 'quiz.failed';
        return `<h2 class="${a.status === 'passed' ? 'success' : 'failure'}">${i18n.t(title)}</h2>
          <p>${i18n.t('quiz.summary', { correct: a.correct_count, total: a.question_count, threshold: a.pass_threshold, score: a.score, streak: a.best_streak })}</p>
          ${a.perfect_bonus > 0 ? `<p class="success">${i18n.t('quiz.perfect', { bonus: a.perfect_bonus })}</p>` : ''}
          <button type="button" class="primary" id="quiz-map">${i18n.t('quiz.backToMap')}</button>
          ${a.destination_id ? `<button type="button" class="secondary" id="quiz-replay">${i18n.t('quiz.retry')}</button>` : ''}`;
      }
      case 'error':
        return `<p class="form-error" role="alert">${i18n.t(`quiz.error.${p.code}` as MessageKey)}</p>
          <button type="button" class="primary" id="quiz-retry">${i18n.t('quiz.retryAction')}</button>
          <button type="button" class="secondary" id="quiz-map">${i18n.t('quiz.backToMap')}</button>`;
    }
  }
}
