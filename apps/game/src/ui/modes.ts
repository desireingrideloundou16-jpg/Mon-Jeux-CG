import {
  bilingual,
  clockOffsetMs,
  quizErrorCode,
  type AttemptSummary,
  type BackendMode,
  type CategoryCatalog,
  type CategoryStat,
  type DailyChallengeStatus,
  type DailyHistoryEntry,
  type DailyRanking,
  type DuelFormat,
  type DuelList,
  type DuelStart,
  type DuelStats,
  type DuelView,
  type Locale,
  type QuestionDifficulty,
  type QuizError,
  type StartResult,
} from '@jcc/shared';
import type { I18n, MessageKey } from '../i18n';
import { withNetworkRetry, type QuizApi } from '../quiz/quizApi';
import { bindHeader, escapeHtml, headerHtml, regionKey } from './chrome';

export type ModesTab = 'daily' | 'category' | 'duels';

/** Partie créée par le serveur, remise telle quelle à l'écran de quiz. */
export type ModeStart = Pick<StartResult, 'attempt' | 'resumed'>;

export interface ModesDeps {
  i18n: I18n;
  mode: BackendMode;
  quiz: QuizApi;
  onLocaleChange: (l: Locale) => void;
  onBack: () => void;
  /** Partie démarrée (ou reprise) côté serveur : l'écran de quiz prend le relais. */
  onPlay: (start: ModeStart) => void;
  /** Reprise d'une partie déjà en cours. */
  onResume: (attemptId: string) => void;
  rerender: () => void;
  /** Injectable pour les tests. */
  newRequestId?: () => string;
  /** Intervalle de rafraîchissement d'un duel en direct (ms) ; 0 = jamais (tests). */
  livePollMs?: number;
}

type Loaded<T> = T | 'loading' | { error: QuizError };

/**
 * Défi du jour, quiz par catégorie et duels (migrations 0013 et 0021). Toutes les règles
 * viennent du serveur : un mode dont les valeurs §21 ne sont pas définies s'affiche « pas encore
 * ouvert », jamais avec une valeur inventée. Démarrer une partie se fait ici (les erreurs
 * restent sur cet écran), puis l'écran de quiz affiche la partie créée.
 */
export class ModesScreen {
  tab: ModesTab;
  private daily: Loaded<DailyChallengeStatus> = 'loading';
  private dailyRank: DailyRanking | null = null;
  private dailyHistory: DailyHistoryEntry[] = [];
  private catalog: Loaded<CategoryCatalog> = 'loading';
  private catStats: CategoryStat[] = [];
  private duels: Loaded<DuelList> = 'loading';
  private duelStats: DuelStats | null = null;
  private active: AttemptSummary | null = null;
  private busy = false;
  private notice: { ok: boolean; key: MessageKey } | null = null;
  /** Saisie du formulaire de duel, conservée entre deux rendus. */
  private opponent = '';
  private duelCategory = '';
  private duelFormat: DuelFormat = 'async';
  private suggestions: { pseudonym: string; region_code: string }[] = [];
  /** Difficulté choisie par catégorie ('' = toutes). */
  private levels = new Map<string, string>();
  private offsetMs = 0;
  private root: HTMLElement | null = null;
  private poll: ReturnType<typeof setTimeout> | null = null;
  private tick: ReturnType<typeof setInterval> | null = null;
  /** Duels en direct déjà lancés automatiquement au top départ. */
  private launched = new Set<string>();

  constructor(
    private readonly deps: ModesDeps,
    tab: ModesTab = 'daily',
    opponent = '',
  ) {
    this.tab = tab;
    this.opponent = opponent;
  }

  private async get<T>(fn: () => Promise<T>): Promise<Loaded<T>> {
    try {
      return await fn();
    } catch (e) {
      return { error: quizErrorCode(e) };
    }
  }

  async load() {
    const q = this.deps.quiz;
    const active = q.activeAttempt().catch(() => null);
    if (this.tab === 'daily') {
      this.daily = await this.get(() => q.dailyChallenge());
      const on = typeof this.daily === 'object' && 'enabled' in this.daily && this.daily.enabled;
      [this.dailyRank, this.dailyHistory] = on
        ? await Promise.all([q.dailyRanking(null).catch(() => null), q.dailyHistory(14).catch(() => [])])
        : [null, []];
    } else if (this.tab === 'category') {
      [this.catalog, this.catStats] = await Promise.all([this.get(() => q.categories()), q.categoryStats().catch(() => [])]);
    } else {
      [this.duels, this.catalog, this.duelStats] = await Promise.all([
        this.get(() => q.duels()),
        this.get(() => q.categories()),
        q.duelStats().catch(() => null),
      ]);
      if (typeof this.duels === 'object' && 'server_now' in this.duels) this.offsetMs = clockOffsetMs(this.duels.server_now, Date.now());
    }
    this.active = await active;
    this.deps.rerender();
    // Reconnexion : un duel en direct déjà commencé se rouvre aussitôt.
    this.autoLaunch();
    this.schedule();
  }

  setTab(tab: ModesTab) {
    if (tab === this.tab) return;
    this.tab = tab;
    this.notice = null;
    this.deps.rerender();
    void this.load();
  }

  // --- Duel en direct : sondage tant qu'un duel attend ou se joue ---------------------------
  private liveDuels(): DuelView[] {
    if (this.tab !== 'duels' || typeof this.duels !== 'object' || !('duels' in this.duels)) return [];
    return this.duels.duels.filter((d) => d.format === 'live' && (d.status === 'pending' || d.status === 'active' || d.status === 'tiebreak'));
  }

  private mounted() {
    return !!this.root?.isConnected && !!this.root.querySelector('main.modes');
  }

  private schedule() {
    if (this.poll) clearTimeout(this.poll);
    if (this.tick) clearInterval(this.tick);
    this.poll = this.tick = null;
    const every = this.deps.livePollMs ?? 2000;
    const live = this.liveDuels();
    if (!live.length || every <= 0) return;
    this.poll = setTimeout(() => {
      if (this.mounted() && !this.busy) void this.load();
    }, every);
    this.tick = setInterval(() => {
      if (!this.mounted()) return;
      this.autoLaunch();
      this.root?.querySelectorAll<HTMLElement>('[data-countdown]').forEach((el) => {
        el.textContent = this.countdownText(el.dataset.countdown!);
      });
    }, 500);
  }

  private serverNow() {
    return Date.now() + this.offsetMs;
  }

  private countdownText(iso: string) {
    const s = Math.max(0, Math.ceil((new Date(iso).getTime() - this.serverNow()) / 1000));
    return this.deps.i18n.t('modes.live.countdown', { s });
  }

  /** Top départ du direct : la partie s'ouvre d'elle-même (une seule fois par duel). */
  private autoLaunch() {
    for (const d of this.liveDuels()) {
      if (d.status !== 'active' || !d.live_starts_at || d.mine?.status !== 'in_progress' || this.launched.has(d.id)) continue;
      if (new Date(d.live_starts_at).getTime() <= this.serverNow()) {
        this.launched.add(d.id);
        this.deps.onResume(d.mine.attempt_id);
        return;
      }
    }
  }

  /**
   * Démarrage côté serveur. Un identifiant de demande par clic : une répétition réseau du même
   * clic reprend la même partie au lieu d'en créer une seconde.
   */
  private async begin(fn: (requestId: string) => Promise<ModeStart | DuelStart>) {
    if (this.busy) return;
    this.busy = true;
    this.notice = null;
    this.deps.rerender();
    const requestId = (this.deps.newRequestId ?? (() => crypto.randomUUID()))();
    try {
      const res = await withNetworkRetry(() => fn(requestId));
      this.busy = false;
      const duel = 'duel' in res ? res.duel : null;
      if (duel?.format === 'live' && duel.status !== 'tiebreak') {
        // Direct : invitation envoyée, ou partie créée qui s'ouvrira au top départ commun.
        this.notice = { ok: true, key: duel.status === 'pending' ? 'modes.live.sent' : 'modes.live.accepted' };
        await this.load();
        return;
      }
      if (res.attempt) this.deps.onPlay({ attempt: res.attempt, resumed: res.resumed });
      else await this.load();
    } catch (e) {
      this.busy = false;
      this.notice = { ok: false, key: `quiz.error.${quizErrorCode(e)}` as MessageKey };
      await this.load();
    }
  }

  playDaily() {
    return this.begin((id) => this.deps.quiz.startDailyChallenge(id));
  }
  playCategory(key: string) {
    const level = (this.levels.get(key) || null) as QuestionDifficulty | null;
    return this.begin((id) => (level ? this.deps.quiz.startCategoryLevel(key, level, id) : this.deps.quiz.startCategory(key, id)));
  }
  createDuel(opponent: string, categoryKey: string, format: DuelFormat = this.duelFormat) {
    return this.begin((id) =>
      format === 'live'
        ? this.deps.quiz.challengeDuel(opponent.trim() || null, categoryKey || null, 'live', id)
        : this.deps.quiz.createDuel(opponent.trim() || null, categoryKey || null, id),
    );
  }
  acceptDuel(duelId: string) {
    return this.begin((id) => this.deps.quiz.acceptDuel(duelId, id));
  }
  playTiebreak(duelId: string) {
    return this.begin((id) => this.deps.quiz.startTiebreak(duelId, id));
  }
  async declineDuel(duelId: string) {
    if (this.busy) return;
    this.busy = true;
    this.notice = null;
    this.deps.rerender();
    try {
      await this.deps.quiz.declineDuel(duelId);
      this.notice = { ok: true, key: 'modes.duels.declined' };
    } catch (e) {
      this.notice = { ok: false, key: `quiz.error.${quizErrorCode(e)}` as MessageKey };
    }
    this.busy = false;
    await this.load();
  }

  private searchSeq = 0;
  async searchOpponent(query: string) {
    const seq = ++this.searchSeq;
    const q = query.trim();
    const res = q.length >= 2 ? await this.deps.quiz.searchPlayers(q).catch(() => []) : [];
    if (seq !== this.searchSeq) return;
    this.suggestions = res.slice(0, 8);
    const list = this.root?.querySelector('#modes-opp-list');
    if (list) list.innerHTML = this.suggestionsHtml();
  }

  // --- Rendu ----------------------------------------------------------------------------------
  private when(iso: string) {
    return new Date(iso).toLocaleString(this.deps.i18n.locale, { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
  }
  private day(iso: string) {
    return new Date(`${iso}T12:00:00`).toLocaleDateString(this.deps.i18n.locale, { weekday: 'short', day: 'numeric', month: 'short' });
  }

  private state<T>(v: Loaded<T>, body: (v: T) => string) {
    const { i18n } = this.deps;
    if (v === 'loading') return `<p role="status">${i18n.t('common.loading')}</p>`;
    if (typeof v === 'object' && v !== null && 'error' in v && Object.keys(v).length === 1) {
      return `<p class="form-error" role="alert">${i18n.t(`quiz.error.${(v as { error: QuizError }).error}` as MessageKey)}</p>`;
    }
    return body(v as T);
  }

  private categoryName(key: string | null) {
    const { i18n } = this.deps;
    if (!key) return i18n.t('modes.duels.anyCategory');
    const c = typeof this.catalog === 'object' && 'categories' in this.catalog ? this.catalog.categories.find((x) => x.key === key) : undefined;
    return escapeHtml((c && bilingual(c.name, i18n.locale)) || key);
  }

  private region(code: string) {
    return this.deps.i18n.t(regionKey(code as Parameters<typeof regionKey>[0]));
  }

  private disabled() {
    return this.busy || this.active ? 'disabled' : '';
  }

  private rewardText(r: { xp?: number; coins?: number } | null | undefined) {
    const { i18n } = this.deps;
    const parts: string[] = [];
    if (r?.coins) parts.push(i18n.t('eco.reward.coins', { n: r.coins }));
    if (r?.xp) parts.push(i18n.t('eco.reward.xp', { n: r.xp }));
    return parts.length ? parts.join(', ') : i18n.t('eco.reward.none');
  }

  private dailyHtml() {
    const { i18n } = this.deps;
    return `<section class="card eco-card" aria-labelledby="modes-daily"><h2 id="modes-daily">${i18n.t('modes.tab.daily')}</h2>
      ${this.state(this.daily, (d) => {
        if (!d.enabled) return `<p class="hint">${i18n.t('modes.daily.disabled')}</p>`;
        const head = `<p>${i18n.t('modes.daily.info', { count: d.question_count })}</p>
          <p>${i18n.t('modes.daily.reward', { reward: this.rewardText(d.reward) })}</p>
          <p class="hint">${i18n.t('modes.daily.how')} ${i18n.t('modes.noLifeCost')}</p>`;
        const a = d.attempt;
        let action: string;
        if (a && a.status === 'in_progress')
          action = `<button type="button" class="primary" data-resume="${escapeHtml(a.id)}">${i18n.t('modes.resume')}</button>`;
        else if (a)
          action = `<p class="success">${i18n.t('modes.daily.done', { correct: a.correct_count, total: a.question_count, score: a.score })}</p>
            <p class="hint">${i18n.t('modes.daily.next', { time: this.when(d.resets_at) })}</p>`;
        else action = `<button type="button" class="primary" id="modes-play-daily" ${this.disabled()}>${i18n.t('modes.daily.play')}</button>`;
        return head + action;
      })}</section>
      ${this.dailyRankHtml()}${this.dailyHistoryHtml()}`;
  }

  private dailyRankHtml() {
    const { i18n } = this.deps;
    const r = this.dailyRank;
    if (!r) return '';
    const rows = r.entries
      .map((e) => `<tr class="${e.me ? 'current' : ''}"><td>${e.rank}</td><td>${escapeHtml(e.pseudonym)}</td><td>${this.region(e.region_code)}</td><td>${e.score}</td><td>${e.correct}</td></tr>`)
      .join('');
    return `<section class="card eco-card" aria-labelledby="modes-daily-rank"><h2 id="modes-daily-rank">${i18n.t('modes.daily.ranking')}</h2>
      <p class="hint">${i18n.t('modes.daily.rankingRule', { n: r.participants })}</p>
      ${r.me ? `<p><strong>${i18n.t('modes.daily.myRank', { rank: r.me.rank, n: r.participants })}</strong></p>` : `<p class="hint">${i18n.t('modes.daily.notRanked')}</p>`}
      ${rows ? `<div class="table-wrap"><table class="levels" id="modes-daily-table"><thead><tr><th>${i18n.t('compet.col.rank')}</th><th>${i18n.t('compet.col.player')}</th><th>${i18n.t('compet.col.region')}</th><th>${i18n.t('compet.col.score')}</th><th>${i18n.t('modes.col.correct')}</th></tr></thead><tbody>${rows}</tbody></table></div>` : ''}
      </section>`;
  }

  private dailyHistoryHtml() {
    const { i18n } = this.deps;
    if (!this.dailyRank) return '';
    const rows = this.dailyHistory
      .map(
        (h) => `<li data-history-day="${escapeHtml(h.day)}"><strong>${this.day(h.day)}</strong> · ${i18n.t('modes.daily.histLine', { correct: h.correct, total: h.total, score: h.score })}${
          h.rank ? ` · ${i18n.t('modes.daily.histRank', { rank: h.rank, n: h.participants })}` : ''
        }${h.reward ? ` · ${this.rewardText(h.reward)}` : ''}</li>`,
      )
      .join('');
    return `<section class="card eco-card" aria-labelledby="modes-daily-hist"><h2 id="modes-daily-hist">${i18n.t('modes.daily.history')}</h2>
      ${rows ? `<ul class="history-list">${rows}</ul>` : `<p class="hint">${i18n.t('modes.daily.noHistory')}</p>`}</section>`;
  }

  private categoryHtml() {
    const { i18n } = this.deps;
    return `<section class="card eco-card" aria-labelledby="modes-cat"><h2 id="modes-cat">${i18n.t('modes.tab.category')}</h2>
      ${this.state(this.catalog, (c) => {
        if (!c.enabled) return `<p class="hint">${i18n.t('modes.category.disabled')}</p>`;
        const playable = c.categories.filter((x) => x.playable);
        const waiting = c.categories.length - playable.length;
        if (!playable.length) return `<p class="hint">${i18n.t(c.categories.length ? 'modes.category.noneReady' : 'modes.category.none')}</p>`;
        return `<p>${i18n.t('modes.category.info', { count: c.question_count })}</p>
          <p class="hint">${i18n.t('modes.category.how')} ${i18n.t('modes.noLifeCost')}</p>
          ${waiting ? `<p class="hint" id="modes-cat-waiting">${i18n.t('modes.category.waiting', { n: waiting })}</p>` : ''}
          <ul class="categories">${playable
            .map((x) => {
              const name = escapeHtml(bilingual(x.name, i18n.locale) ?? x.key);
              const levels = x.difficulties ?? [];
              const cur = this.levels.get(x.key) ?? '';
              const select = levels.length
                ? `<label class="level-pick">${i18n.t('modes.category.level')}
                    <select data-level="${escapeHtml(x.key)}" aria-label="${i18n.t('modes.category.levelFor', { name })}">
                      <option value="">${i18n.t('modes.level.any')}</option>${levels
                        .map((l) => `<option value="${l}" ${l === cur ? 'selected' : ''}>${i18n.t(`modes.level.${l}`)}</option>`)
                        .join('')}</select></label>`
                : '';
              return `<li class="${x.parent_key ? 'sub' : ''}" data-category="${escapeHtml(x.key)}"><span><strong>${name}</strong>
                <span class="hint">${i18n.t('modes.category.available', { n: x.available })}</span></span>
                ${select}
                <button type="button" class="secondary" data-play-category="${escapeHtml(x.key)}" aria-label="${i18n.t('modes.category.playFor', { name })}"
                  ${this.disabled()}>${i18n.t('modes.category.play')}</button></li>`;
            })
            .join('')}</ul>`;
      })}</section>
      ${this.catStatsHtml()}`;
  }

  private catStatsHtml() {
    const { i18n } = this.deps;
    const rows = this.catStats
      .map(
        (s) => `<tr data-stat="${escapeHtml(s.key)}"><td>${escapeHtml(bilingual(s.name, i18n.locale) ?? s.key)}</td><td>${s.correct}/${s.answered}</td><td>${
          s.accuracy === null ? '—' : `${s.accuracy} %`
        }</td><td>${s.games}</td><td>${s.best_score ?? '—'}</td></tr>`,
      )
      .join('');
    return `<section class="card eco-card" aria-labelledby="modes-cat-stats"><h2 id="modes-cat-stats">${i18n.t('modes.category.stats')}</h2>
      ${
        rows
          ? `<div class="table-wrap"><table class="levels"><thead><tr><th>${i18n.t('compet.category')}</th><th>${i18n.t('modes.col.correct')}</th><th>${i18n.t('modes.col.accuracy')}</th><th>${i18n.t('modes.col.games')}</th><th>${i18n.t('modes.col.best')}</th></tr></thead><tbody>${rows}</tbody></table></div>`
          : `<p class="hint">${i18n.t('modes.category.noStats')}</p>`
      }</section>`;
  }

  private decidedText(d: DuelView) {
    const { i18n } = this.deps;
    return d.decided_by && d.decided_by !== 'score' ? ` · ${i18n.t(`modes.duels.decided.${d.decided_by}`)}` : '';
  }

  private duelItem(d: DuelView) {
    const { i18n } = this.deps;
    const name = escapeHtml(d.opponent);
    const live = d.format === 'live';
    const pills = [
      `<span class="pill">${i18n.t(live ? 'modes.duels.format.live' : 'modes.duels.format.async')}</span>`,
      `<span class="pill">${i18n.t(`modes.duels.status.${d.status}`)}</span>`,
      d.outcome
        ? `<span class="pill ${d.outcome === 'won' ? 'success' : d.outcome === 'lost' ? 'failure' : ''}">${i18n.t(`modes.duels.outcome.${d.outcome}`)}</span>`
        : '',
    ].join(' ');
    const title =
      d.role === 'opponent' && d.status === 'pending' ? i18n.t('modes.duels.from', { name }) : i18n.t('modes.duels.vs', { name });
    const tour = d.tournament ? `<p class="hint">${i18n.t('modes.duels.match', { name: escapeHtml(bilingual(d.tournament.name, i18n.locale) ?? ''), round: d.tournament.round })}</p>` : '';
    const meta = `<p><strong>${title}</strong> ${pills}</p>${tour}
      <p class="hint">${this.categoryName(d.category_key)} · ${d.question_count} questions${
        d.status === 'pending' || d.status === 'tiebreak' || (d.status === 'active' && !live)
          ? ` · ${i18n.t('modes.duels.expires', { time: this.when(d.expires_at) })}`
          : ''
      }${this.decidedText(d)}</p>`;
    let actions = '';
    let extra = '';
    if (d.role === 'opponent' && d.status === 'pending') {
      actions = `<button type="button" class="primary" data-accept="${escapeHtml(d.id)}" aria-label="${i18n.t('modes.duels.acceptFrom', { name })}" ${this.disabled()}>${i18n.t(live ? 'modes.live.accept' : 'modes.duels.accept')}</button>
        <button type="button" class="secondary" data-decline="${escapeHtml(d.id)}" aria-label="${i18n.t('modes.duels.declineFrom', { name })}" ${this.busy ? 'disabled' : ''}>${i18n.t('modes.duels.decline')}</button>`;
    } else if (live && d.status === 'pending') {
      extra = `<p class="hint">${i18n.t('modes.live.waitAccept')}</p>`;
    } else if (live && d.status === 'active' && d.live_starts_at && d.mine?.status === 'in_progress') {
      const started = new Date(d.live_starts_at).getTime() <= this.serverNow();
      extra = started
        ? ''
        : `<p class="live-countdown" role="status" data-countdown="${escapeHtml(d.live_starts_at)}">${this.countdownText(d.live_starts_at)}</p>`;
      actions = started ? `<button type="button" class="primary" data-resume="${escapeHtml(d.mine.attempt_id)}">${i18n.t('modes.live.play')}</button>` : '';
    } else if (d.status === 'tiebreak') {
      const tb = d.tiebreak?.mine;
      extra = `<p class="notice">${i18n.t('modes.duels.tiebreak')}</p>`;
      if (!tb) actions = `<button type="button" class="primary" data-tiebreak="${escapeHtml(d.id)}" ${this.disabled()}>${i18n.t('modes.duels.playTiebreak')}</button>`;
      else if (tb.status === 'in_progress') actions = `<button type="button" class="primary" data-resume="${escapeHtml(tb.attempt_id)}">${i18n.t('modes.duels.resume')}</button>`;
      else extra += `<p class="hint">${i18n.t('modes.duels.tiebreakWait')}</p>`;
    } else if (d.mine?.status === 'in_progress') {
      actions = `<button type="button" class="primary" data-resume="${escapeHtml(d.mine.attempt_id)}">${i18n.t('modes.duels.resume')}</button>`;
    }
    const scores = [
      d.mine && d.mine.status !== 'in_progress' ? `<p>${i18n.t('modes.duels.mine', { score: d.mine.score, correct: d.mine.correct_count })}</p>` : '',
      d.theirs ? `<p>${i18n.t('modes.duels.theirs', { score: d.theirs.score, correct: d.theirs.correct_count })}</p>` : '',
      d.tiebreak?.theirs && d.tiebreak.mine
        ? `<p class="hint">${i18n.t('modes.duels.tiebreakResult', {
            mine: i18n.t(d.tiebreak.mine.correct ? 'modes.duels.tbRight' : 'modes.duels.tbWrong'),
            theirs: i18n.t(d.tiebreak.theirs.correct ? 'modes.duels.tbRight' : 'modes.duels.tbWrong'),
          })}</p>`
        : '',
      !live && (d.status === 'active' || d.status === 'pending') && d.mine && d.mine.status !== 'in_progress' ? `<p class="hint">${i18n.t('modes.duels.waitOpponent')}</p>` : '',
    ].join('');
    return `<li class="duel" data-duel="${escapeHtml(d.id)}" data-status="${d.status}" data-format="${d.format ?? 'async'}">${meta}${extra}${scores}${actions ? `<p>${actions}</p>` : ''}</li>`;
  }

  private suggestionsHtml() {
    return this.suggestions.map((s) => `<option value="${escapeHtml(s.pseudonym)}">${this.region(s.region_code)}</option>`).join('');
  }

  private statsHtml() {
    const { i18n } = this.deps;
    const s = this.duelStats;
    if (!s) return '';
    return `<p class="duel-stats" id="modes-duel-stats">${i18n.t('modes.duels.stats', { played: s.played, won: s.won, lost: s.lost, draws: s.draws })}${
      s.current_streak ? ` · ${i18n.t('modes.duels.streak', { n: s.current_streak })}` : ''
    }${s.best_streak ? ` · ${i18n.t('modes.duels.bestStreak', { n: s.best_streak })}` : ''}</p>`;
  }

  private duelsHtml() {
    const { i18n } = this.deps;
    return this.state(this.duels, (list) => {
      if (!list.enabled) return `<section class="card eco-card"><h2>${i18n.t('modes.tab.duels')}</h2><p class="hint">${i18n.t('modes.duels.disabled')}</p></section>`;
      const cats = typeof this.catalog === 'object' && 'categories' in this.catalog ? this.catalog.categories.filter((c) => c.playable) : [];
      const liveOn = !!list.live_enabled;
      const format = liveOn ? this.duelFormat : 'async';
      const incoming = list.duels.filter((d) => d.role === 'opponent' && d.status === 'pending');
      const others = list.duels.filter((d) => !incoming.includes(d));
      const formats = liveOn
        ? `<fieldset class="duel-format"><legend>${i18n.t('modes.duels.formatLabel')}</legend>
            ${(['async', 'live'] as const)
              .map(
                (f) => `<label><input type="radio" name="format" value="${f}" ${f === format ? 'checked' : ''} /> ${i18n.t(`modes.duels.format.${f}`)}</label>`,
              )
              .join('')}
            <p class="hint">${i18n.t(format === 'live' ? 'modes.live.info' : 'modes.duels.info')}</p></fieldset>`
        : `<p class="hint">${i18n.t('modes.duels.info')}</p>`;
      return `<section class="card eco-card" aria-labelledby="modes-duel-new"><h2 id="modes-duel-new">${i18n.t('modes.duels.new')}</h2>
          ${this.statsHtml()}
          <p class="hint">${i18n.t('modes.duels.tieRule')} ${i18n.t('modes.noLifeCost')}</p>
          <form id="modes-duel-form" class="duel-form">
            ${formats}
            <label>${i18n.t('modes.duels.opponent')}
              <input name="opponent" autocomplete="off" maxlength="40" list="modes-opp-list" value="${escapeHtml(this.opponent)}" aria-describedby="modes-opp-hint" ${
                format === 'live' ? 'required' : ''
              } /></label>
            <datalist id="modes-opp-list">${this.suggestionsHtml()}</datalist>
            <p id="modes-opp-hint" class="hint">${i18n.t(format === 'live' ? 'modes.live.opponentHint' : 'modes.duels.opponentHint')}</p>
            <label>${i18n.t('modes.duels.category')}
              <select name="category"><option value="">${i18n.t('modes.duels.anyCategory')}</option>${cats
                .map((c) => `<option value="${escapeHtml(c.key)}" ${c.key === this.duelCategory ? 'selected' : ''}>${escapeHtml(bilingual(c.name, i18n.locale) ?? c.key)}</option>`)
                .join('')}</select></label>
            <button type="submit" class="primary" ${this.disabled()}>${i18n.t(format === 'live' ? 'modes.live.create' : 'modes.duels.create')}</button>
          </form></section>
        ${incoming.length ? `<section class="card eco-card" aria-labelledby="modes-duel-in"><h2 id="modes-duel-in">${i18n.t('modes.duels.incoming')}</h2><ul class="duels">${incoming.map((d) => this.duelItem(d)).join('')}</ul></section>` : ''}
        <section class="card eco-card" aria-labelledby="modes-duel-list"><h2 id="modes-duel-list">${i18n.t('modes.duels.list')}</h2>
          ${others.length ? `<ul class="duels">${others.map((d) => this.duelItem(d)).join('')}</ul>` : `<p class="hint">${i18n.t('modes.duels.none')}</p>`}</section>`;
    });
  }

  render(root: HTMLElement) {
    this.root = root;
    const { i18n } = this.deps;
    const tabs: [ModesTab, MessageKey][] = [
      ['daily', 'modes.tab.daily'],
      ['category', 'modes.tab.category'],
      ['duels', 'modes.tab.duels'],
    ];
    const body = this.tab === 'daily' ? this.dailyHtml() : this.tab === 'category' ? this.categoryHtml() : this.duelsHtml();
    root.innerHTML = `${headerHtml(i18n, this.deps.mode)}
      <main class="economy modes">
        <button type="button" class="link" id="modes-back">${i18n.t('modes.back')}</button>
        <div class="eco-tabs" role="tablist">${tabs
          .map(([k, label]) => `<button type="button" role="tab" data-tab="${k}" aria-selected="${k === this.tab}" class="${k === this.tab ? 'primary' : 'secondary'}">${i18n.t(label)}</button>`)
          .join('')}</div>
        ${
          this.active
            ? `<p class="notice" role="status">${i18n.t('modes.active')} <button type="button" class="secondary" id="modes-resume-active">${i18n.t('modes.resume')}</button></p>`
            : ''
        }
        ${this.notice ? `<p class="${this.notice.ok ? 'notice' : 'form-error'}" role="${this.notice.ok ? 'status' : 'alert'}">${i18n.t(this.notice.key)}</p>` : ''}
        ${body}
      </main>`;
    bindHeader(root, this.deps.onLocaleChange);
    root.querySelector('#modes-back')?.addEventListener('click', () => this.deps.onBack());
    root.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((b) => b.addEventListener('click', () => this.setTab(b.dataset.tab as ModesTab)));
    root.querySelector('#modes-resume-active')?.addEventListener('click', () => this.active && this.deps.onResume(this.active.id));
    root.querySelectorAll<HTMLButtonElement>('[data-resume]').forEach((b) => b.addEventListener('click', () => this.deps.onResume(b.dataset.resume!)));
    root.querySelector('#modes-play-daily')?.addEventListener('click', () => void this.playDaily());
    root.querySelectorAll<HTMLSelectElement>('[data-level]').forEach((s) => s.addEventListener('change', () => this.levels.set(s.dataset.level!, s.value)));
    root.querySelectorAll<HTMLButtonElement>('[data-play-category]').forEach((b) => b.addEventListener('click', () => void this.playCategory(b.dataset.playCategory!)));
    root.querySelectorAll<HTMLButtonElement>('[data-accept]').forEach((b) => b.addEventListener('click', () => void this.acceptDuel(b.dataset.accept!)));
    root.querySelectorAll<HTMLButtonElement>('[data-decline]').forEach((b) => b.addEventListener('click', () => void this.declineDuel(b.dataset.decline!)));
    root.querySelectorAll<HTMLButtonElement>('[data-tiebreak]').forEach((b) => b.addEventListener('click', () => void this.playTiebreak(b.dataset.tiebreak!)));
    const form = root.querySelector<HTMLFormElement>('#modes-duel-form');
    if (form) {
      const opp = form.elements.namedItem('opponent') as HTMLInputElement;
      const cat = form.elements.namedItem('category') as HTMLSelectElement;
      opp.addEventListener('input', () => {
        this.opponent = opp.value;
        void this.searchOpponent(opp.value);
      });
      cat.addEventListener('change', () => (this.duelCategory = cat.value));
      form.querySelectorAll<HTMLInputElement>('input[name="format"]').forEach((r) =>
        r.addEventListener('change', () => {
          this.duelFormat = r.value as DuelFormat;
          this.deps.rerender();
        }),
      );
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        void this.createDuel(opp.value, cat.value);
      });
    }
  }
}
