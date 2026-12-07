import {
  bilingual,
  quizErrorCode,
  type AttemptSummary,
  type BackendMode,
  type CategoryCatalog,
  type DailyChallengeStatus,
  type DuelList,
  type DuelView,
  type Locale,
  type QuizError,
  type StartResult,
} from '@jcc/shared';
import type { I18n, MessageKey } from '../i18n';
import { withNetworkRetry, type QuizApi } from '../quiz/quizApi';
import { bindHeader, escapeHtml, headerHtml } from './chrome';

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
}

type Loaded<T> = T | 'loading' | { error: QuizError };

/**
 * Défi du jour, quiz par catégorie et duels (migration 0013). Toutes les règles viennent du
 * serveur : un mode dont les valeurs §21 ne sont pas définies s'affiche « pas encore ouvert »,
 * jamais avec une valeur inventée. Démarrer une partie se fait ici (les erreurs restent sur
 * cet écran), puis l'écran de quiz affiche la partie créée.
 */
export class ModesScreen {
  tab: ModesTab;
  private daily: Loaded<DailyChallengeStatus> = 'loading';
  private catalog: Loaded<CategoryCatalog> = 'loading';
  private duels: Loaded<DuelList> = 'loading';
  private active: AttemptSummary | null = null;
  private busy = false;
  private notice: { ok: boolean; key: MessageKey } | null = null;
  /** Saisie du formulaire de duel, conservée entre deux rendus. */
  private opponent = '';
  private duelCategory = '';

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
    if (this.tab === 'daily') this.daily = await this.get(() => q.dailyChallenge());
    else if (this.tab === 'category') this.catalog = await this.get(() => q.categories());
    else [this.duels, this.catalog] = await Promise.all([this.get(() => q.duels()), this.get(() => q.categories())]);
    this.active = await active;
    this.deps.rerender();
  }

  setTab(tab: ModesTab) {
    if (tab === this.tab) return;
    this.tab = tab;
    this.notice = null;
    this.deps.rerender();
    void this.load();
  }

  /**
   * Démarrage côté serveur. Un identifiant de demande par clic : une répétition réseau du même
   * clic reprend la même partie au lieu d'en créer une seconde.
   */
  private async begin(fn: (requestId: string) => Promise<ModeStart>) {
    if (this.busy) return;
    this.busy = true;
    this.notice = null;
    this.deps.rerender();
    const requestId = (this.deps.newRequestId ?? (() => crypto.randomUUID()))();
    try {
      const res = await withNetworkRetry(() => fn(requestId));
      this.busy = false;
      this.deps.onPlay(res);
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
    return this.begin((id) => this.deps.quiz.startCategory(key, id));
  }
  createDuel(opponent: string, categoryKey: string) {
    return this.begin((id) => this.deps.quiz.createDuel(opponent.trim() || null, categoryKey || null, id));
  }
  acceptDuel(duelId: string) {
    return this.begin((id) => this.deps.quiz.acceptDuel(duelId, id));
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

  // --- Rendu ----------------------------------------------------------------------------------
  private when(iso: string) {
    return new Date(iso).toLocaleString(this.deps.i18n.locale, { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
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

  private disabled() {
    return this.busy || this.active ? 'disabled' : '';
  }

  private dailyHtml() {
    const { i18n } = this.deps;
    return `<section class="card eco-card" aria-labelledby="modes-daily"><h2 id="modes-daily">${i18n.t('modes.tab.daily')}</h2>
      ${this.state(this.daily, (d) => {
        if (!d.enabled) return `<p class="hint">${i18n.t('modes.daily.disabled')}</p>`;
        const parts: string[] = [];
        if (d.reward.coins) parts.push(i18n.t('eco.reward.coins', { n: d.reward.coins }));
        if (d.reward.xp) parts.push(i18n.t('eco.reward.xp', { n: d.reward.xp }));
        const head = `<p>${i18n.t('modes.daily.info', { count: d.question_count })}</p>
          <p>${i18n.t('modes.daily.reward', { reward: parts.length ? parts.join(', ') : i18n.t('eco.reward.none') })}</p>
          <p class="hint">${i18n.t('modes.noLifeCost')}</p>`;
        const a = d.attempt;
        if (a && a.status === 'in_progress')
          return `${head}<button type="button" class="primary" data-resume="${escapeHtml(a.id)}">${i18n.t('modes.resume')}</button>`;
        if (a)
          return `${head}<p class="success">${i18n.t('modes.daily.done', { correct: a.correct_count, total: a.question_count, score: a.score })}</p>
            <p class="hint">${i18n.t('modes.daily.next', { time: this.when(d.resets_at) })}</p>`;
        return `${head}<button type="button" class="primary" id="modes-play-daily" ${this.disabled()}>${i18n.t('modes.daily.play')}</button>`;
      })}</section>`;
  }

  private categoryHtml() {
    const { i18n } = this.deps;
    return `<section class="card eco-card" aria-labelledby="modes-cat"><h2 id="modes-cat">${i18n.t('modes.tab.category')}</h2>
      ${this.state(this.catalog, (c) => {
        if (!c.enabled) return `<p class="hint">${i18n.t('modes.category.disabled')}</p>`;
        if (!c.categories.length) return `<p class="hint">${i18n.t('modes.category.none')}</p>`;
        return `<p>${i18n.t('modes.category.info', { count: c.question_count })}</p>
          <p class="hint">${i18n.t('modes.noLifeCost')}</p>
          <ul class="categories">${c.categories
            .map((x) => {
              const name = escapeHtml(bilingual(x.name, i18n.locale) ?? x.key);
              return `<li class="${x.parent_key ? 'sub' : ''}" data-category="${escapeHtml(x.key)}"><span><strong>${name}</strong>
                <span class="hint">${x.playable ? i18n.t('modes.category.available', { n: x.available }) : i18n.t('modes.category.notPlayable')}</span></span>
                <button type="button" class="secondary" data-play-category="${escapeHtml(x.key)}" aria-label="${i18n.t('modes.category.playFor', { name })}"
                  ${x.playable ? this.disabled() : 'disabled'}>${i18n.t('modes.category.play')}</button></li>`;
            })
            .join('')}</ul>`;
      })}</section>`;
  }

  private duelItem(d: DuelView) {
    const { i18n } = this.deps;
    const name = escapeHtml(d.opponent);
    const meta = `<p><strong>${d.role === 'opponent' && d.status === 'pending' ? i18n.t('modes.duels.from', { name }) : i18n.t('modes.duels.vs', { name })}</strong>
      <span class="pill">${i18n.t(`modes.duels.status.${d.status}`)}</span>
      ${d.outcome ? `<span class="pill ${d.outcome === 'won' ? 'success' : d.outcome === 'lost' ? 'failure' : ''}">${i18n.t(`modes.duels.outcome.${d.outcome}`)}</span>` : ''}</p>
      <p class="hint">${this.categoryName(d.category_key)} · ${d.question_count} questions${
        d.status === 'pending' || d.status === 'active' ? ` · ${i18n.t('modes.duels.expires', { time: this.when(d.expires_at) })}` : ''
      }</p>`;
    let actions = '';
    if (d.role === 'opponent' && d.status === 'pending') {
      actions = `<button type="button" class="primary" data-accept="${escapeHtml(d.id)}" aria-label="${i18n.t('modes.duels.acceptFrom', { name })}" ${this.disabled()}>${i18n.t('modes.duels.accept')}</button>
        <button type="button" class="secondary" data-decline="${escapeHtml(d.id)}" aria-label="${i18n.t('modes.duels.declineFrom', { name })}" ${this.busy ? 'disabled' : ''}>${i18n.t('modes.duels.decline')}</button>`;
    } else if (d.mine?.status === 'in_progress') {
      actions = `<button type="button" class="primary" data-resume="${escapeHtml(d.mine.attempt_id)}">${i18n.t('modes.duels.resume')}</button>`;
    }
    const scores = [
      d.mine && d.mine.status !== 'in_progress' ? `<p>${i18n.t('modes.duels.mine', { score: d.mine.score, correct: d.mine.correct_count })}</p>` : '',
      d.theirs ? `<p>${i18n.t('modes.duels.theirs', { score: d.theirs.score, correct: d.theirs.correct_count })}</p>` : '',
      (d.status === 'active' || d.status === 'pending') && d.mine && d.mine.status !== 'in_progress' ? `<p class="hint">${i18n.t('modes.duels.waitOpponent')}</p>` : '',
    ].join('');
    return `<li class="duel" data-duel="${escapeHtml(d.id)}" data-status="${d.status}">${meta}${scores}${actions}</li>`;
  }

  private duelsHtml() {
    const { i18n } = this.deps;
    return this.state(this.duels, (list) => {
      if (!list.enabled) return `<section class="card eco-card"><h2>${i18n.t('modes.tab.duels')}</h2><p class="hint">${i18n.t('modes.duels.disabled')}</p></section>`;
      const cats = typeof this.catalog === 'object' && 'categories' in this.catalog ? this.catalog.categories.filter((c) => c.playable) : [];
      const incoming = list.duels.filter((d) => d.role === 'opponent' && d.status === 'pending');
      const others = list.duels.filter((d) => !incoming.includes(d));
      return `<section class="card eco-card" aria-labelledby="modes-duel-new"><h2 id="modes-duel-new">${i18n.t('modes.duels.new')}</h2>
          <p class="hint">${i18n.t('modes.duels.info')} ${i18n.t('modes.noLifeCost')}</p>
          <form id="modes-duel-form" class="duel-form">
            <label>${i18n.t('modes.duels.opponent')}
              <input name="opponent" autocomplete="off" maxlength="40" value="${escapeHtml(this.opponent)}" aria-describedby="modes-opp-hint" /></label>
            <p id="modes-opp-hint" class="hint">${i18n.t('modes.duels.opponentHint')}</p>
            <label>${i18n.t('modes.duels.category')}
              <select name="category"><option value="">${i18n.t('modes.duels.anyCategory')}</option>${cats
                .map((c) => `<option value="${escapeHtml(c.key)}" ${c.key === this.duelCategory ? 'selected' : ''}>${escapeHtml(bilingual(c.name, i18n.locale) ?? c.key)}</option>`)
                .join('')}</select></label>
            <button type="submit" class="primary" ${this.disabled()}>${i18n.t('modes.duels.create')}</button>
          </form></section>
        ${incoming.length ? `<section class="card eco-card" aria-labelledby="modes-duel-in"><h2 id="modes-duel-in">${i18n.t('modes.duels.incoming')}</h2><ul class="duels">${incoming.map((d) => this.duelItem(d)).join('')}</ul></section>` : ''}
        <section class="card eco-card" aria-labelledby="modes-duel-list"><h2 id="modes-duel-list">${i18n.t('modes.duels.list')}</h2>
          ${others.length ? `<ul class="duels">${others.map((d) => this.duelItem(d)).join('')}</ul>` : `<p class="hint">${i18n.t('modes.duels.none')}</p>`}</section>`;
    });
  }

  render(root: HTMLElement) {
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
    root.querySelectorAll<HTMLButtonElement>('[data-play-category]').forEach((b) => b.addEventListener('click', () => void this.playCategory(b.dataset.playCategory!)));
    root.querySelectorAll<HTMLButtonElement>('[data-accept]').forEach((b) => b.addEventListener('click', () => void this.acceptDuel(b.dataset.accept!)));
    root.querySelectorAll<HTMLButtonElement>('[data-decline]').forEach((b) => b.addEventListener('click', () => void this.declineDuel(b.dataset.decline!)));
    const form = root.querySelector<HTMLFormElement>('#modes-duel-form');
    if (form) {
      const opp = form.elements.namedItem('opponent') as HTMLInputElement;
      const cat = form.elements.namedItem('category') as HTMLSelectElement;
      opp.addEventListener('input', () => (this.opponent = opp.value));
      cat.addEventListener('change', () => (this.duelCategory = cat.value));
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        void this.createDuel(opp.value, cat.value);
      });
    }
  }
}
