import {
  bilingual,
  clockOffsetMs,
  economyErrorCode,
  quizErrorCode,
  remainingMs,
  type AttemptSummary,
  type BackendMode,
  type Bilingual,
  type BonusResult,
  type EconomyError,
  type LivesState,
  type Locale,
  type MinigameResult,
  type NextResult,
  type QuestionCorrection,
  type QuizError,
  type QuizMode,
  type ServedQuestion,
  type GameNotification,
  type PlayerProgression,
} from '@jcc/shared';
import type { I18n, MessageKey } from '../i18n';
import type { EconomyApi } from '../game/economy';
import type { MapRegion } from '../game/content';
import type { ExtrasApi } from '../game/extras';
import { createProjection } from '../game/projection';
import { rewardText } from './extras';
import { progressNoticeText } from './home';
import { withNetworkRetry, type QuizApi } from '../quiz/quizApi';
import { bindHeader, escapeHtml, headerHtml } from './chrome';
import { loadingHtml } from './loading';
import { feedback } from '../feedback';
import { icon } from './icons';

export interface QuizDeps {
  /** Session expirée : ouvre la connexion (la partie reprendra ensuite côté serveur). */
  onSignIn?: () => void;
  /** Plus de vies : ouvre la boutique (achat d'une vie en Quiz Coins) ; la partie reste en pause côté serveur. */
  onShop?: () => void;
  /** Erreur affichée : code seulement, pour les statistiques agrégées du back-office. */
  onError?: (code: QuizError) => void;
  i18n: I18n;
  mode: BackendMode;
  quiz: QuizApi;
  /** Bonus 50/50 et indice (inventaire serveur). Absent : aucun bouton de bonus. */
  economy?: EconomyApi;
  /** Mini-jeux : point de la Carte mystère, récompense de fin de partie, visuels des questions. */
  extras?: ExtrasApi;
  /** Contours des régions (fond de la Carte mystère, sans noms pour ne pas donner la réponse). */
  regions?: () => Promise<MapRegion[]>;
  /** Notifications de progression non lues (montée de niveau, badge, palier) : affichées en fin de partie. */
  progressNotices?: () => Promise<GameNotification[]>;
  onLocaleChange: (l: Locale) => void;
  /** Fin de l'écran (retour carte) ; replay : rejouer la même destination. */
  onExit: (replayDestinationId?: string) => void;
  /** Avis sur les questions de la partie terminée (notes, commentaires, corrections). */
  onReview?: (attemptId: string) => void;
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
  /** Quantités d'objets du joueur (null : inconnues, boutons masqués). */
  private items: Record<string, number> | null = null;
  /** Bonus déjà utilisés, par position de question (reprise comprise). */
  private used = new Map<number, BonusResult[]>();
  private bonusError: EconomyError | null = null;
  private bonusBusy = false;
  /** Carte mystère : point de la question affichée (null : indisponible). */
  private mapPoint: { position: number; point: { latitude: number; longitude: number } | null } | null = null;
  private regionList: MapRegion[] | null = null;
  private result: MinigameResult | null = null;
  private notices: GameNotification[] = [];
  /** Progression serveur au début et à la fin de la partie (gains réels, jamais calculés ici). */
  private progressBefore: Promise<PlayerProgression | null> | null = null;
  private progressAfter: { before: PlayerProgression | null; after: PlayerProgression } | null = null;
  /** Animation d'entrée jouée une seule fois par phase (pas à chaque rafraîchissement). */
  private phaseSeq = 0;
  private renderedSeq = -1;

  constructor(private readonly deps: QuizDeps) {}

  private now() {
    return (this.deps.now ?? Date.now)();
  }

  /** Mode de la partie affichée (null avant le démarrage). */
  /** Écran de résultats : seul moment d'une partie où un emplacement publicitaire est permis. */
  get adScreen(): 'results' | null {
    return this.phase.kind === 'finished' ? 'results' : null;
  }

  get mode(): QuizMode | null {
    return this.attempt?.mode ?? null;
  }

  /** Nouvelle partie d'aventure (un identifiant de demande par clic : une répétition réseau reprend la même partie). */
  start(destinationId: string) {
    return this.startWith((requestId) => this.deps.quiz.startAdventure(destinationId, requestId));
  }

  /**
   * Nouvelle partie de n'importe quel mode (défi du jour, catégorie, duel) : le démarrage reçoit
   * un identifiant de demande fixé une fois, réutilisé si le réseau oblige à répéter l'appel.
   */
  async startWith(starter: (requestId: string) => Promise<{ attempt: AttemptSummary; resumed: boolean; lives?: LivesState }>) {
    const requestId = crypto.randomUUID();
    this.progressBefore ??= this.readProgress();
    await this.guard(async () => {
      void this.loadRules();
      const res = await withNetworkRetry(() => starter(requestId));
      this.attempt = res.attempt;
      if (res.attempt.mode === 'tournament' && !res.resumed) feedback.event('competitionStart');
      this.lives = res.lives ?? (await this.deps.quiz.lives().catch(() => null));
      if (res.resumed) this.notice = 'quiz.resumed';
      void this.loadBonuses(res.resumed ?? false);
      await this.advance();
    }, () => void this.startWith(starter));
  }

  /** Reprise d'une partie en cours (après rechargement, déconnexion ou depuis l'accueil). */
  async resume(attemptId: string) {
    this.progressBefore ??= this.readProgress();
    await this.guard(async () => {
      void this.loadRules();
      const st = await withNetworkRetry(() => this.deps.quiz.state(attemptId));
      this.attempt = st.attempt;
      this.lives = st.lives;
      this.offset = clockOffsetMs(st.server_now, this.now());
      this.notice = 'quiz.resumed';
      void this.loadBonuses(true);
      if (st.attempt.status !== 'in_progress') return this.show({ kind: 'finished' });
      // Question déjà affichée : on la remontre avec SON échéance (aucun temps offert).
      if (st.question) {
        await Promise.all([this.loadMapPoint(st.question.position), this.prepareMedia(st.question)]);
        return this.show({ kind: 'question', question: st.question, submitting: false });
      }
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

  /** Inventaire et, à la reprise, bonus déjà utilisés (50/50 et indice restent appliqués). */
  private async loadBonuses(resumed: boolean) {
    const eco = this.deps.economy;
    if (!eco || !this.attempt) return;
    try {
      const [inv, used] = await Promise.all([eco.inventory(), resumed ? eco.bonuses(this.attempt.id) : Promise.resolve([])]);
      this.items = Object.fromEntries(inv.map((i) => [i.item_key, i.quantity]));
      for (const b of used) this.used.set(b.position, [...(this.used.get(b.position) ?? []), b]);
    } catch {
      this.items = null; // bonus indisponibles : la partie continue normalement
    }
    if (this.phase.kind === 'question') this.deps.rerender();
  }

  /** Utilise un bonus sur la question affichée ; le serveur vérifie l'échéance et le stock. */
  async useBonus(item: 'fifty_fifty' | 'hint') {
    const p = this.phase;
    const eco = this.deps.economy;
    if (!eco || p.kind !== 'question' || p.submitting || this.bonusBusy || !this.attempt) return;
    this.bonusBusy = true;
    this.bonusError = null;
    this.deps.rerender();
    try {
      const r = await withNetworkRetry(() => eco.useBonus(this.attempt!.id, p.question.position, item));
      const list = (this.used.get(r.position) ?? []).filter((b) => b.item_key !== r.item_key);
      this.used.set(r.position, [...list, r]);
      if (this.items && typeof r.remaining === 'number') this.items[item] = r.remaining;
    } catch (e) {
      this.bonusError = economyErrorCode(e);
    }
    this.bonusBusy = false;
    this.deps.rerender();
  }

  private bonusesHtml(q: ServedQuestion, submitting: boolean) {
    const { i18n } = this.deps;
    const used = this.used.get(q.position) ?? [];
    const has = (k: string) => used.some((b) => b.item_key === k);
    const hint = used.find((b) => b.item_key === 'hint')?.hint;
    const hintText = hint ? bilingual(hint, i18n.locale) : null;
    let bar = '';
    if (this.items) {
      const btn = (k: 'fifty_fifty' | 'hint', label: MessageKey, extraDisabled = false) => {
        const n = this.items![k] ?? 0;
        const off = submitting || this.bonusBusy || has(k) || n < 1 || extraDisabled;
        return `<button type="button" class="secondary bonus" data-bonus="${k}" ${off ? 'disabled' : ''}>${i18n.t(label, { n })}</button>`;
      };
      bar = `<div class="bonuses" role="group" aria-label="${i18n.t('quiz.bonus.group')}">
        ${btn('fifty_fifty', 'quiz.bonus.fifty', q.options.length < 4)}${btn('hint', 'quiz.bonus.hint')}</div>`;
    }
    return `${bar}
      ${hintText ? `<p class="quiz-hint" role="status">${i18n.t('quiz.bonus.hintText', { hint: escapeHtml(hintText) })}</p>` : ''}
      ${this.bonusError ? `<p class="form-error" role="alert">${i18n.t(`eco.error.${this.bonusError}` as MessageKey)}</p>` : ''}`;
  }

  private async advance() {
    const res: NextResult = await withNetworkRetry(() => this.deps.quiz.next(this.attempt!.id));
    this.attempt = res.attempt;
    this.lives = res.lives;
    this.offset = clockOffsetMs(res.server_now, this.now());
    if (res.expired_correction) this.notice = 'quiz.recovered';
    if (res.attempt.status !== 'in_progress') return this.show({ kind: 'finished' });
    if (res.paused) return this.show({ kind: 'paused' });
    this.bonusError = null;
    if (res.question) {
      await Promise.all([this.loadMapPoint(res.question.position), this.prepareMedia(res.question)]);
      return this.show({ kind: 'question', question: res.question, submitting: false });
    }
    this.show({ kind: 'finished' });
  }

  /** Image de la question : lien temporaire signé (compartiment privé, migration 0027). Un échec n'empêche pas de jouer. */
  private async prepareMedia(q: ServedQuestion) {
    if (q.media && this.deps.extras) await this.deps.extras.prepareAssets([q.media.path]).catch(() => undefined);
  }

  /** Carte mystère : le serveur ne donne le point qu'une fois la question servie. */
  private async loadMapPoint(position: number) {
    const a = this.attempt;
    const x = this.deps.extras;
    if (!x || a?.mode !== 'minigame' || a.minigame_key !== 'mystery_map' || this.mapPoint?.position === position) return;
    const [pt, regions] = await Promise.all([
      x.mapPoint(a.id, position).catch(() => null),
      this.regionList ? Promise.resolve(this.regionList) : (this.deps.regions?.() ?? Promise.resolve([])).catch(() => []),
    ]);
    this.regionList = regions;
    this.mapPoint = { position, point: pt };
  }

  /** Mini-jeu terminé : récompense réellement accordée par le serveur (ou déjà obtenue aujourd'hui). */
  private async loadResult() {
    const a = this.attempt;
    if (!this.deps.extras || a?.mode !== 'minigame' || a.status === 'in_progress' || this.result) return;
    try {
      this.result = await this.deps.extras.minigameResult(a.id);
      this.deps.rerender();
    } catch {
      /* résultat affiché sans la ligne de récompense */
    }
  }

  /** Fin de partie : montée de niveau ou badge décidés par le serveur pendant la partie. */
  private readProgress(): Promise<PlayerProgression | null> {
    return (this.deps.quiz.progression?.() ?? Promise.resolve(null)).catch(() => null);
  }

  private async loadProgress() {
    const after = await this.readProgress();
    if (!after || this.disposed) return;
    this.progressAfter = { before: (await this.progressBefore) ?? null, after };
    this.deps.rerender();
  }

  private progressHtml(): string {
    const p = this.progressAfter;
    if (!p) return '';
    const { i18n } = this.deps;
    const a = p.after;
    const gain = p.before ? { xp: Math.max(0, a.xp - p.before.xp), coins: Math.max(0, a.coins - p.before.coins) } : null;
    const level =
      a.level === null || !a.levels_defined
        ? i18n.t('quiz.progress.noLevels', { xp: a.xp })
        : a.next_level_xp === null
          ? i18n.t('quiz.progress.levelMax', { level: a.level, xp: a.xp })
          : i18n.t('quiz.progress.level', { level: a.level, xp: a.xp, next: a.next_level_xp });
    const start = a.level_xp_start ?? 0;
    const pct = a.next_level_xp !== null && a.next_level_xp > start ? Math.min(100, Math.round((100 * (a.xp - start)) / (a.next_level_xp - start))) : 100;
    return `<section class="result-progress" aria-labelledby="result-progress-title">
      <h3 id="result-progress-title">${i18n.t('quiz.progress.title')}</h3>
      ${gain && (gain.xp > 0 || gain.coins > 0) ? `<p class="success">${i18n.t('quiz.progress.gained', { reward: rewardText(i18n, { xp: gain.xp, coins: gain.coins }) })}</p>` : ''}
      <p>${level}</p>
      ${a.levels_defined && a.level !== null ? `<progress max="100" value="${pct}" aria-label="${level}">${pct} %</progress>` : ''}
      <p class="hint">${i18n.t('quiz.progress.coins', { coins: a.coins })}</p>
    </section>`;
  }

  private async loadNotices() {
    if (!this.deps.progressNotices) return;
    try {
      this.notices = await this.deps.progressNotices();
      if (this.notices.some((n) => n.kind === 'level_up')) feedback.event('levelUp');
      else if (this.notices.length) feedback.event('reward');
      if (this.notices.length) this.deps.rerender();
    } catch {
      /* affichées plus tard sur l'accueil */
    }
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

  /** Retour du réseau : relance automatiquement l'action interrompue (même requête, sans double effet). */
  onOnline() {
    const p = this.phase;
    if (p.kind === 'error' && p.code === 'network') p.retry();
  }

  dispose() {
    this.disposed = true;
    this.stopTimer();
  }

  private async guard(fn: () => Promise<void>, retry: () => void) {
    try {
      await fn();
    } catch (e) {
      const code = quizErrorCode(e);
      this.deps.onError?.(code);
      this.show({ kind: 'error', code, retry });
    }
  }

  private show(phase: Phase) {
    if (this.disposed) return;
    this.phase = phase;
    this.phaseSeq++;
    this.stopTimer();
    if (phase.kind === 'correction') feedback.event(phase.correction.is_correct ? 'correct' : phase.correction.timed_out ? 'timeout' : 'wrong');
    if (phase.kind === 'finished' && this.attempt) feedback.moment({ kind: 'result', success: attemptSucceeded(this.attempt), competition: this.attempt.mode === 'tournament' });
    if (phase.kind === 'finished') {
      void this.loadResult();
      void this.loadNotices();
      void this.loadProgress();
    }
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
          ${a.mode === 'minigame' && a.minigame_key ? `<span class="pill">${i18n.t(`mg.name.${a.minigame_key}`)}</span>` : ''}
          ${this.lives && a.mode === 'adventure' ? `<span class="pill" aria-live="polite">${i18n.t('quiz.lives', { current: this.lives.current, max: this.lives.max })}</span>` : ''}
        </div>`
      : '';
    const fresh = this.renderedSeq !== this.phaseSeq;
    root.innerHTML = `${headerHtml(i18n, this.deps.mode)}
      <main class="quiz">
        ${status}
        ${this.notice ? `<p class="notice" role="status">${i18n.t(this.notice)}</p>` : ''}
        <section class="card quiz-card${fresh ? ` anim-${this.phase.kind}` : ''}">${this.body()}</section>
        ${a?.status === 'in_progress' && this.phase.kind !== 'loading' ? `<button type="button" class="link" id="quiz-abandon">${i18n.t('quiz.abandon')}</button>` : ''}
      </main>`;
    this.renderedSeq = this.phaseSeq;
    if (fresh && (this.phase.kind === 'question' || this.phase.kind === 'finished')) this.revealCard(root);
    bindHeader(root, this.deps.onLocaleChange);
    root.querySelectorAll<HTMLButtonElement>('[data-option]').forEach((b) => b.addEventListener('click', () => void this.answer(b.dataset.option!)));
    root.querySelector('#quiz-next')?.addEventListener('click', () => void this.next());
    root.querySelectorAll<HTMLButtonElement>('[data-bonus]').forEach((b) => b.addEventListener('click', () => void this.useBonus(b.dataset.bonus as 'fifty_fifty' | 'hint')));
    root.querySelector('#quiz-abandon')?.addEventListener('click', () => void this.abandon());
    root.querySelector('#quiz-map')?.addEventListener('click', () => this.deps.onExit());
    root.querySelector<HTMLElement>('#quiz-review')?.addEventListener('click', (e) => this.deps.onReview?.((e.currentTarget as HTMLElement).dataset.attempt!));
    root.querySelector('#quiz-replay')?.addEventListener('click', () => this.deps.onExit(a?.destination_id ?? undefined));
    root.querySelector('#quiz-check')?.addEventListener('click', () => void this.checkAgain());
    root.querySelector('#quiz-shop')?.addEventListener('click', () => this.deps.onShop?.());
    root.querySelector('#quiz-signin')?.addEventListener('click', () => this.deps.onSignIn?.());
    root.querySelector('#quiz-retry')?.addEventListener('click', () => (this.phase as { retry: () => void }).retry());
    this.tick();
    if (this.phase.kind === 'question' && !this.phase.submitting) root.querySelector<HTMLElement>('#quiz-prompt')?.focus();
    if (this.phase.kind === 'correction') root.querySelector<HTMLElement>('#quiz-verdict')?.focus();
  }

  /** Retour vers la carte (aventure) ou vers les modes de jeu. */
  private backKey(): MessageKey {
    if (!this.attempt || this.attempt.mode === 'adventure') return 'quiz.backToMap';
    if (this.attempt.mode === 'minigame') return 'quiz.backToMinigames';
    return this.attempt.mode === 'tournament' ? 'quiz.backToCompetition' : 'quiz.backToModes';
  }

  private finishedHtml(a: AttemptSummary): string {
    const { i18n } = this.deps;
    const ended = a.status === 'abandoned' ? 'quiz.abandoned' : a.status === 'expired' ? 'quiz.expired' : null;
    let title: MessageKey;
    const ok = attemptSucceeded(a);
    if (ended) title = ended;
    else if (a.mode === 'adventure') title = ok ? 'quiz.passed' : 'quiz.failed';
    else if (a.mode === 'daily_challenge') title = 'quiz.dailyDone';
    else if (a.mode === 'duel') title = 'quiz.duelDone';
    else if (a.mode === 'tournament') title = 'quiz.tournamentDone';
    else if (a.mode === 'minigame') title = 'quiz.minigameDone';
    else if (a.pass_threshold > 0) title = ok ? 'quiz.categoryPassed' : 'quiz.categoryFailed';
    else title = 'quiz.categoryDone';
    const summary =
      a.mode === 'adventure' || a.pass_threshold > 0
        ? i18n.t('quiz.summary', { correct: a.correct_count, total: a.question_count, threshold: a.pass_threshold, score: a.score, streak: a.best_streak })
        : i18n.t('quiz.summaryPlain', { correct: a.correct_count, total: a.question_count, score: a.score, streak: a.best_streak });
    return `<h2 class="${ok ? 'success' : 'failure'}">${i18n.t(title)}</h2>
          <p>${summary}</p>
          ${a.mode === 'duel' && !ended ? `<p class="hint">${i18n.t('quiz.duelWait')}</p>` : ''}
          ${a.mode === 'tournament' && !ended ? `<p class="hint">${i18n.t('quiz.tournamentWait')}</p>` : ''}
          ${a.mode === 'minigame' && !ended ? this.minigameRewardHtml() : ''}
          ${this.notices.length ? `<ul class="progress-notices" role="status">${this.notices.map((n) => `<li class="success" data-notice="${n.kind}">${progressNoticeText(i18n, n)}</li>`).join('')}</ul>` : ''}
          ${a.perfect_bonus > 0 ? `<p class="success">${i18n.t('quiz.perfect', { bonus: a.perfect_bonus })}</p>` : ''}
          ${ended ? '' : this.progressHtml()}
          <button type="button" class="primary" id="quiz-map">${i18n.t(this.backKey())}</button>
          ${a.mode === 'adventure' && a.destination_id ? `<button type="button" class="secondary" id="quiz-replay">${i18n.t('quiz.retry')}</button>` : ''}
          ${this.deps.onReview ? `<button type="button" class="secondary" id="quiz-review" data-attempt="${a.id}">${i18n.t('quiz.review')}</button>` : ''}`;
  }

  /**
   * Nouvelle question (ou résultat) : sur petit écran, la carte est amenée en haut de l'écran pour
   * que les réponses soient visibles pendant le chronomètre ; le titre reçoit le focus (lecteurs
   * d'écran, clavier) sans faire défiler une seconde fois.
   */
  private revealCard(root: HTMLElement) {
    const card = root.querySelector<HTMLElement>('.quiz-card');
    if (!card) return;
    if (card.getBoundingClientRect().bottom > window.innerHeight) {
      const reduced = document.documentElement.classList.contains('reduce-motion');
      card.scrollIntoView?.({ block: 'start', behavior: reduced ? 'auto' : 'smooth' });
    }
    const title = card.querySelector<HTMLElement>('h2');
    if (title) {
      title.tabIndex = -1;
      title.focus({ preventScroll: true });
    }
  }

  private minigameRewardHtml() {
    const { i18n } = this.deps;
    const r = this.result;
    if (!r) return '';
    if (r.reward.xp > 0 || r.reward.coins > 0) return `<p class="success">${i18n.t('quiz.minigameReward', { reward: rewardText(i18n, r.reward) })}</p>`;
    return r.rewarded_today ? `<p class="hint">${i18n.t('quiz.minigameRewardedToday')}</p>` : '';
  }

  /** Visuel de la question (photo mystère, drapeaux et symboles) : droits vérifiés avant publication. */
  private mediaHtml(q: ServedQuestion) {
    const { i18n } = this.deps;
    if (!q.media || !this.deps.extras) return '';
    const alt = escapeHtml(bilingual(q.media.alt, i18n.locale) ?? '');
    const src = this.deps.extras.assetUrl(q.media.path);
    // Lien indisponible (réseau) : la description de l'image remplace la photo plutôt qu'une image cassée.
    if (!src) return `<figure class="quiz-media"><p class="hint">${alt}</p></figure>`;
    return `<figure class="quiz-media"><img src="${escapeHtml(src)}" alt="${alt}" />
      ${q.media.credit ? `<figcaption class="hint">${i18n.t('quiz.mediaCredit', { credit: escapeHtml(q.media.credit) })}</figcaption>` : ''}</figure>`;
  }

  /** Carte mystère : contours des régions (sans noms) et point de la question. */
  private mysteryMapHtml(q: ServedQuestion) {
    const { i18n } = this.deps;
    const a = this.attempt;
    if (a?.mode !== 'minigame' || a.minigame_key !== 'mystery_map') return '';
    const pt = this.mapPoint?.position === q.position ? this.mapPoint.point : null;
    const bounds = (this.regionList ?? []).filter((r) => r.boundary).map((r) => r.boundary!);
    const proj = pt ? createProjection(bounds, [{ lat: pt.latitude, lng: pt.longitude }], 600) : null;
    if (!pt || !proj) return `<p class="hint">${i18n.t('quiz.mapUnavailable')}</p>`;
    const [x, y] = proj.point(pt.latitude, pt.longitude);
    return `<svg class="map mystery-map" viewBox="0 0 ${proj.width} ${proj.height}" role="img" aria-label="${i18n.t('quiz.mapPoint')}">
      ${bounds.map((b) => `<path class="region" d="${proj.path(b)}"></path>`).join('')}
      <g class="player-dot" style="transform: translate(${x}px, ${y}px)"><circle class="pulse" r="10"></circle><circle r="10"></circle></g></svg>`;
  }

  private body(): string {
    const { i18n } = this.deps;
    const l = i18n.locale;
    const p = this.phase;
    switch (p.kind) {
      case 'loading':
        return loadingHtml(i18n, i18n.t('quiz.loading'));
      case 'question': {
        const q = p.question;
        const removed = new Set((this.used.get(q.position) ?? []).flatMap((b) => b.removed_options));
        return `<div class="timer" role="timer" aria-label="${i18n.t('quiz.timer')}">
            <div class="timer-bar"><div id="quiz-bar"></div></div><span id="quiz-time"></span></div>
          <h2 id="quiz-prompt" tabindex="-1">${t(q.prompt, l)}</h2>
          ${q.unreviewed ? `<p class="notice unreviewed">${i18n.t('quiz.unreviewed')}</p>` : ''}
          ${this.mysteryMapHtml(q)}${this.mediaHtml(q)}
          ${this.bonusesHtml(q, p.submitting)}
          <div class="options">${q.options
            .map((o) =>
              removed.has(o.id)
                ? `<button type="button" class="option removed" disabled aria-label="${t(o.label, l)} — ${i18n.t('quiz.bonus.removed')}">${t(o.label, l)}</button>`
                : `<button type="button" class="option" data-option="${o.id}" ${p.submitting ? 'disabled' : ''}>${t(o.label, l)}</button>`,
            )
            .join('')}</div>`;
      }
      case 'correction': {
        const { question: q, correction: c } = p;
        const verdict = c.is_correct ? 'quiz.correct' : c.timed_out ? 'quiz.timedOut' : 'quiz.wrong';
        const right = q.options.find((o) => o.id === c.correct_option_id);
        const last = this.attempt?.status !== 'in_progress';
        return `<h2 id="quiz-verdict" tabindex="-1" class="${c.is_correct ? 'success' : 'failure'}">${icon(c.is_correct ? 'juste' : 'faux', 'ico-lg')}${i18n.t(verdict)}</h2>
          <p class="hint">${t(q.prompt, l)}</p>
          <div class="options">${q.options
            .map((o) => {
              // Jamais la couleur seule : symbole visible et mention lue par les lecteurs d'écran.
              const isRight = o.id === c.correct_option_id;
              const isWrong = !isRight && o.id === c.chosen_option_id;
              const cls = isRight ? ' right' : isWrong ? ' chosen-wrong' : '';
              const mark = isRight ? '✓' : isWrong ? '✗' : '';
              const sr = isRight ? i18n.t('quiz.option.right') : isWrong ? i18n.t('quiz.option.chosenWrong') : '';
              return `<div class="option${cls}">${mark ? `<span class="mark" aria-hidden="true">${mark}</span> ` : ''}${t(o.label, l)}${sr ? `<span class="visually-hidden"> — ${sr}</span>` : ''}</div>`;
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
          ${this.deps.onShop ? `<button type="button" class="secondary" id="quiz-shop">${i18n.t('quiz.goShop')}</button>` : ''}
          <button type="button" class="secondary" id="quiz-map">${i18n.t(this.backKey())}</button>`;
      }
      case 'finished':
        return this.finishedHtml(this.attempt!);
      case 'error':
        return `<p class="form-error" role="alert">${i18n.t(`quiz.error.${p.code}` as MessageKey)}</p>
          ${p.code === 'not_authenticated' && this.deps.onSignIn
            ? `<button type="button" class="primary" id="quiz-signin">${i18n.t('home.signIn')}</button>`
            : `<button type="button" class="primary" id="quiz-retry">${i18n.t('quiz.retryAction')}</button>`}
          ${p.code === 'network' ? `<p class="muted">${i18n.t('net.autoRetry')}</p>` : ''}
          ${p.code === 'no_lives' && this.deps.onShop ? `<button type="button" class="secondary" id="quiz-shop">${i18n.t('quiz.goShop')}</button>` : ''}
          <button type="button" class="secondary" id="quiz-map">${i18n.t(this.backKey())}</button>`;
    }
  }
}

/** Partie réussie (présentation du résultat) : mêmes règles que l'écran de fin. */
export function attemptSucceeded(a: Pick<AttemptSummary, 'status' | 'mode' | 'pass_threshold'>): boolean {
  if (a.status === 'abandoned' || a.status === 'expired') return false;
  if (a.mode === 'adventure') return a.status === 'passed';
  if (a.mode === 'daily_challenge' || a.mode === 'duel' || a.mode === 'tournament' || a.mode === 'minigame') return true;
  return a.pass_threshold > 0 ? a.status === 'passed' : true;
}
