import {
  LEADERBOARD_SCOPES,
  REGION_CODES,
  bilingual,
  quizErrorCode,
  type BackendMode,
  type CategoryCatalog,
  type HallOfFame,
  type Leaderboard,
  type LeaderboardPeriod,
  type LeaderboardScope,
  type Locale,
  type QuizError,
  type RegionCode,
  type SeasonStatus,
  type TournamentList,
  type TournamentReward,
  type TournamentStandings,
  type TournamentView,
} from '@jcc/shared';
import type { CompetitionApi } from '../game/competition';
import type { I18n, MessageKey } from '../i18n';
import { withNetworkRetry, type QuizApi } from '../quiz/quizApi';
import { bindHeader, escapeHtml, headerHtml, regionKey } from './chrome';
import type { ModeStart } from './modes';

export type CompetitionTab = 'leaderboards' | 'season' | 'tournaments' | 'hall';

export interface CompetitionDeps {
  i18n: I18n;
  mode: BackendMode;
  competition: CompetitionApi;
  quiz: QuizApi;
  /** Région du joueur (classement régional par défaut). */
  region: RegionCode;
  onLocaleChange: (l: Locale) => void;
  onBack: () => void;
  onPlay: (start: ModeStart) => void;
  onResume: (attemptId: string) => void;
  rerender: () => void;
  newRequestId?: () => string;
}

type Loaded<T> = T | 'loading' | { error: QuizError };

/**
 * Classements (national, régional, par catégorie ; semaine, saison, permanent), saison et
 * ligues, tournois (championnats régionaux, Coupe, interrégional) et Hall of Fame. Tout est
 * calculé par le serveur ; une règle non définie (§21) s'affiche « pas encore ouverte ».
 */
export class CompetitionScreen {
  tab: CompetitionTab;
  private board: Loaded<Leaderboard> = 'loading';
  private season: Loaded<SeasonStatus> = 'loading';
  private list: Loaded<TournamentList> = 'loading';
  private hall: Loaded<HallOfFame> = 'loading';
  private categories: CategoryCatalog | null = null;
  private standings = new Map<string, Loaded<TournamentStandings>>();
  private busy = false;
  private notice: { ok: boolean; key: MessageKey } | null = null;
  period: LeaderboardPeriod = 'weekly';
  scope: LeaderboardScope = 'national';
  region: RegionCode;
  category = '';

  constructor(
    private readonly deps: CompetitionDeps,
    tab: CompetitionTab = 'leaderboards',
  ) {
    this.tab = tab;
    this.region = deps.region;
  }

  private async get<T>(fn: () => Promise<T>): Promise<Loaded<T>> {
    try {
      return await fn();
    } catch (e) {
      return { error: quizErrorCode(e) };
    }
  }

  async load() {
    const c = this.deps.competition;
    if (this.tab === 'leaderboards') {
      if (!this.categories) this.categories = await this.deps.quiz.categories().catch(() => null);
      this.board = await this.get(() => c.leaderboard(this.period, this.scope, this.scope === 'regional' ? this.region : null, this.category || null));
    } else if (this.tab === 'season') this.season = await this.get(() => c.season());
    else if (this.tab === 'tournaments') {
      this.list = await this.get(() => c.tournaments());
      for (const id of this.standings.keys()) this.standings.set(id, await this.get(() => c.standings(id)));
    } else this.hall = await this.get(() => c.hallOfFame());
    this.deps.rerender();
  }

  setTab(tab: CompetitionTab) {
    if (tab === this.tab) return;
    this.tab = tab;
    this.notice = null;
    this.deps.rerender();
    void this.load();
  }

  setFilters(f: Partial<{ period: LeaderboardPeriod; scope: LeaderboardScope; region: RegionCode; category: string }>) {
    Object.assign(this, f);
    this.board = 'loading';
    this.deps.rerender();
    void this.load();
  }

  async join(id: string) {
    await this.act(async () => {
      await this.deps.competition.join(id);
      this.notice = { ok: true, key: 'compet.joined' };
    });
  }

  async play(id: string) {
    if (this.busy) return;
    this.busy = true;
    this.notice = null;
    this.deps.rerender();
    const requestId = (this.deps.newRequestId ?? (() => crypto.randomUUID()))();
    try {
      const res = await withNetworkRetry(() => this.deps.competition.startTournament(id, requestId));
      this.busy = false;
      this.deps.onPlay(res);
    } catch (e) {
      this.busy = false;
      this.notice = { ok: false, key: `quiz.error.${quizErrorCode(e)}` as MessageKey };
      await this.load();
    }
  }

  async toggleStandings(id: string) {
    if (this.standings.has(id)) {
      this.standings.delete(id);
      this.deps.rerender();
      return;
    }
    this.standings.set(id, 'loading');
    this.deps.rerender();
    this.standings.set(id, await this.get(() => this.deps.competition.standings(id)));
    this.deps.rerender();
  }

  private async act(fn: () => Promise<void>) {
    if (this.busy) return;
    this.busy = true;
    this.notice = null;
    this.deps.rerender();
    try {
      await fn();
    } catch (e) {
      this.notice = { ok: false, key: `quiz.error.${quizErrorCode(e)}` as MessageKey };
    }
    this.busy = false;
    await this.load();
  }

  // --- Rendu ----------------------------------------------------------------------------------
  private when(iso: string) {
    return new Date(iso).toLocaleString(this.deps.i18n.locale, { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
  }

  private state<T>(v: Loaded<T>, body: (v: T) => string) {
    const { i18n } = this.deps;
    if (v === 'loading') return `<p role="status">${i18n.t('common.loading')}</p>`;
    if (typeof v === 'object' && v !== null && 'error' in v && Object.keys(v).length === 1) {
      const code = (v as { error: QuizError }).error;
      const key = code === 'calendar_undefined' ? 'compet.calendarPending' : code === 'seasons_disabled' ? 'compet.season.disabled' : `quiz.error.${code}`;
      return `<p class="hint" role="status">${i18n.t(key as MessageKey)}</p>`;
    }
    return body(v as T);
  }

  private region_(code: string | null) {
    return code ? i18n_region(this.deps.i18n, code) : '—';
  }

  private rewardText(r: { xp?: number; coins?: number; items?: Record<string, number> } | null | undefined) {
    const { i18n } = this.deps;
    const parts: string[] = [];
    if (r?.coins) parts.push(i18n.t('eco.reward.coins', { n: r.coins }));
    if (r?.xp) parts.push(i18n.t('eco.reward.xp', { n: r.xp }));
    for (const [k, n] of Object.entries(r?.items ?? {}))
      if (n > 0) parts.push(i18n.t('eco.reward.item', { n, name: k === 'fifty_fifty' || k === 'hint' ? i18n.t(`item.${k}`) : escapeHtml(k) }));
    return parts.length ? parts.join(', ') : i18n.t('eco.reward.none');
  }

  private leaderboardsHtml() {
    const { i18n } = this.deps;
    const opt = (v: string, cur: string, label: string) => `<option value="${escapeHtml(v)}" ${v === cur ? 'selected' : ''}>${label}</option>`;
    const cats = this.categories?.enabled ? this.categories.categories : [];
    const filters = `<form class="compet-filters" id="compet-filters">
      <label>${i18n.t('compet.period')}<select name="period">${(['weekly', 'season', 'all_time'] as const).map((p) => opt(p, this.period, i18n.t(`compet.period.${p}`))).join('')}</select></label>
      <label>${i18n.t('compet.scope')}<select name="scope">${LEADERBOARD_SCOPES.map((p) => opt(p, this.scope, i18n.t(`compet.scope.${p}`))).join('')}</select></label>
      ${this.scope === 'regional' ? `<label>${i18n.t('compet.region')}<select name="region">${REGION_CODES.map((r) => opt(r, this.region, i18n.t(regionKey(r)))).join('')}</select></label>` : ''}
      <label>${i18n.t('compet.category')}<select name="category">${opt('', this.category, i18n.t('compet.allCategories'))}${cats
        .map((c) => opt(c.key, this.category, escapeHtml(bilingual(c.name, i18n.locale) ?? c.key)))
        .join('')}</select></label></form>`;
    return `<section class="card eco-card" aria-labelledby="compet-lb"><h2 id="compet-lb">${i18n.t('compet.tab.leaderboards')}</h2>${filters}
      ${this.state(this.board, (b) => {
        const range = b.ends_at ? `<p class="hint">${i18n.t('compet.until', { time: this.when(b.ends_at) })}</p>` : '';
        const me = b.me ? `<p><strong>${i18n.t('compet.myRank', { rank: b.me.rank, points: b.me.points })}</strong></p>` : `<p class="hint">${i18n.t('compet.notRanked')}</p>`;
        if (!b.entries.length) return `${range}${me}<p class="hint">${i18n.t('compet.empty')}</p>`;
        return `${range}${me}<table class="levels leaderboard"><thead><tr><th>${i18n.t('compet.col.rank')}</th><th>${i18n.t('compet.col.player')}</th><th>${i18n.t('compet.col.region')}</th><th>${i18n.t('compet.col.points')}</th></tr></thead>
          <tbody>${b.entries
            .map((e) => `<tr class="${e.me ? 'current' : ''}"><td>${e.rank}</td><td>${escapeHtml(e.pseudonym)}</td><td>${this.region_(e.region_code)}</td><td>${e.points}</td></tr>`)
            .join('')}</tbody></table>`;
      })}</section>`;
  }

  private seasonHtml() {
    const { i18n } = this.deps;
    return `<section class="card eco-card" aria-labelledby="compet-season"><h2 id="compet-season">${i18n.t('compet.tab.season')}</h2>
      ${this.state(this.season, (s) => {
        if (!s.enabled)
          return `<p class="hint">${s.starts_at ? i18n.t('compet.season.startsAt', { time: this.when(s.starts_at) }) : i18n.t('compet.season.disabled')}</p>`;
        const league = s.league ? i18n.t(`compet.league.${s.league}`) : null;
        const prev = s.previous
          ? `<p class="hint">${i18n.t('compet.season.previous', { n: s.previous.number, rank: s.previous.national_rank, points: s.previous.points })}${
              s.previous.league ? ` · ${i18n.t(`compet.league.${s.previous.league}`)}` : ''
            }</p>`
          : '';
        return `<p><strong>${i18n.t('compet.season.title', { n: s.number })}</strong> · ${i18n.t('compet.season.dates', { from: this.when(s.starts_at), to: this.when(s.ends_at) })}</p>
          <p>${i18n.t('compet.season.mine', { points: s.points })}${s.rank ? ` · ${i18n.t('compet.season.rank', { rank: s.rank })}` : ''}${league ? ` · <span class="pill">${league}</span>` : ''}</p>
          ${prev}
          ${
            s.leagues.length
              ? `<table class="levels"><thead><tr><th>${i18n.t('compet.col.league')}</th><th>${i18n.t('compet.col.min')}</th><th>${i18n.t('player.col.reward')}</th></tr></thead><tbody>${s.leagues
                  .map((l) => `<tr class="${l.key === s.league ? 'current' : ''}" data-league="${l.key}"><td>${i18n.t(`compet.league.${l.key}`)}</td><td>${l.min_points}</td><td>${this.rewardText(l.reward)}</td></tr>`)
                  .join('')}</tbody></table>`
              : `<p class="hint">${i18n.t('compet.leagues.pending')}</p>`
          }`;
      })}</section>`;
  }

  private rewardsList(r: TournamentReward[]) {
    const { i18n } = this.deps;
    if (!r.length) return i18n.t('eco.reward.none');
    return r
      .map((x) => `${x.rank_from === x.rank_to ? i18n.t('compet.rankOne', { n: x.rank_from }) : i18n.t('compet.rankRange', { from: x.rank_from, to: x.rank_to })} : ${this.rewardText(x)}`)
      .join(' · ');
  }

  private tournamentHtml(t: TournamentView) {
    const { i18n } = this.deps;
    const name = escapeHtml(bilingual(t.name, i18n.locale) ?? '');
    const desc = bilingual(t.description, i18n.locale);
    const a = t.attempt;
    let action = '';
    if (a?.status === 'in_progress') action = `<button type="button" class="primary" data-resume="${escapeHtml(a.id)}">${i18n.t('modes.resume')}</button>`;
    else if (!a && t.state === 'open' && t.eligible)
      action = `<button type="button" class="primary" data-play="${escapeHtml(t.id)}" aria-label="${i18n.t('compet.playFor', { name })}" ${this.busy ? 'disabled' : ''}>${i18n.t('compet.play')}</button>`;
    else if (!t.joined && t.state === 'upcoming' && t.eligible)
      action = `<button type="button" class="secondary" data-join="${escapeHtml(t.id)}" aria-label="${i18n.t('compet.joinFor', { name })}" ${this.busy ? 'disabled' : ''}>${i18n.t('compet.join')}</button>`;
    const st = this.standings.get(t.id);
    const table = st
      ? this.state(st, (s) => {
          const rows = s.entries.length
            ? `<table class="levels"><thead><tr><th>${i18n.t('compet.col.rank')}</th><th>${i18n.t('compet.col.player')}</th><th>${i18n.t('compet.col.region')}</th><th>${i18n.t('compet.col.score')}</th></tr></thead><tbody>${s.entries
                .map((e) => `<tr class="${e.me ? 'current' : ''}"><td>${e.rank}</td><td>${escapeHtml(e.pseudonym)}</td><td>${this.region_(e.region_code)}</td><td>${e.score} (${e.correct}/${t.question_count})</td></tr>`)
                .join('')}</tbody></table>`
            : `<p class="hint">${i18n.t('compet.empty')}</p>`;
          const regions = s.regions?.length
            ? `<h4>${i18n.t('compet.regions')}</h4><table class="levels"><tbody>${s.regions
                .map((r) => `<tr><td>${r.rank}</td><td>${this.region_(r.region_code)}</td><td>${r.points}</td><td>${i18n.t('compet.players', { n: r.players })}</td></tr>`)
                .join('')}</tbody></table>`
            : '';
          return rows + regions;
        })
      : '';
    return `<li class="duel tournament" data-tournament="${escapeHtml(t.id)}" data-state="${t.state}">
      <p><strong>${name}</strong> <span class="pill">${i18n.t(`compet.kind.${t.kind}`)}</span> <span class="pill">${i18n.t(`compet.state.${t.state}`)}</span></p>
      ${desc ? `<p class="hint">${escapeHtml(desc)}</p>` : ''}
      <p class="hint">${i18n.t('compet.dates', { from: this.when(t.starts_at), to: this.when(t.ends_at) })} · ${t.question_count} questions · ${i18n.t('compet.participants', { n: t.participants })}${
        t.max_participants ? ` / ${t.max_participants}` : ''
      }${t.region_code ? ` · ${this.region_(t.region_code)}` : ''}</p>
      ${t.kind === 'cup' ? `<p class="hint">${i18n.t('compet.cupRule', { n: t.qualifiers_per_tournament ?? 0 })}</p>` : ''}
      ${t.kind === 'interregional' ? `<p class="hint">${i18n.t('compet.interRule', { n: t.region_top_n ?? 0 })}</p>` : ''}
      <p class="hint">${i18n.t('compet.rewards', { list: this.rewardsList(t.rewards) })}</p>
      ${!t.eligible && t.state !== 'closed' ? `<p class="hint">${i18n.t('compet.notEligible')}</p>` : ''}
      ${a && a.status !== 'in_progress' ? `<p>${i18n.t('compet.myScore', { score: a.score, correct: a.correct_count, total: a.question_count })}${t.my_rank ? ` · ${i18n.t('compet.season.rank', { rank: t.my_rank })}` : ''}</p>` : ''}
      ${t.joined && !a ? `<p class="success">${i18n.t('compet.registered')}</p>` : ''}
      <p>${action} <button type="button" class="link" data-standings="${escapeHtml(t.id)}">${i18n.t(st ? 'compet.hideStandings' : 'compet.showStandings')}</button></p>
      ${table}</li>`;
  }

  private tournamentsHtml() {
    const { i18n } = this.deps;
    return `<section class="card eco-card" aria-labelledby="compet-t"><h2 id="compet-t">${i18n.t('compet.tab.tournaments')}</h2>
      <p class="hint">${i18n.t('modes.noLifeCost')}</p>
      ${this.state(this.list, (l) =>
        l.tournaments.length ? `<ul class="duels">${l.tournaments.map((t) => this.tournamentHtml(t)).join('')}</ul>` : `<p class="hint">${i18n.t('compet.noTournament')}</p>`,
      )}</section>`;
  }

  private hallHtml() {
    const { i18n } = this.deps;
    return `<section class="card eco-card" aria-labelledby="compet-hall"><h2 id="compet-hall">${i18n.t('compet.tab.hall')}</h2>
      ${this.state(this.hall, (h) => {
        if (!h.seasons.length && !h.tournaments.length) return `<p class="hint">${i18n.t('compet.hall.empty')}</p>`;
        const seasons = h.seasons
          .map(
            (s) => `<li class="duel"><p><strong>${i18n.t('compet.season.title', { n: s.number })}</strong></p>
              ${(s.national ?? []).map((c) => `<p>${c.rank}. ${escapeHtml(c.pseudonym)} · ${this.region_(c.region_code)} · ${c.points}</p>`).join('')}
              ${s.regional?.length ? `<p class="hint">${i18n.t('compet.hall.regional')} : ${s.regional.map((c) => `${this.region_(c.region_code)} — ${escapeHtml(c.pseudonym)}`).join(' · ')}</p>` : ''}</li>`,
          )
          .join('');
        const tours = h.tournaments
          .map(
            (t) => `<li class="duel"><p><strong>${escapeHtml(bilingual(t.name, i18n.locale) ?? '')}</strong> <span class="pill">${i18n.t(`compet.kind.${t.kind}`)}</span></p>
              ${(t.champions ?? []).map((c) => `<p>${c.rank}. ${escapeHtml(c.pseudonym)} · ${this.region_(c.region_code)} · ${c.score}</p>`).join('')}</li>`,
          )
          .join('');
        return `${seasons ? `<h3>${i18n.t('compet.hall.seasons')}</h3><ul class="duels">${seasons}</ul>` : ''}${tours ? `<h3>${i18n.t('compet.hall.tournaments')}</h3><ul class="duels">${tours}</ul>` : ''}`;
      })}</section>`;
  }

  render(root: HTMLElement) {
    const { i18n } = this.deps;
    const tabs: [CompetitionTab, MessageKey][] = [
      ['leaderboards', 'compet.tab.leaderboards'],
      ['season', 'compet.tab.season'],
      ['tournaments', 'compet.tab.tournaments'],
      ['hall', 'compet.tab.hall'],
    ];
    const body =
      this.tab === 'leaderboards' ? this.leaderboardsHtml() : this.tab === 'season' ? this.seasonHtml() : this.tab === 'tournaments' ? this.tournamentsHtml() : this.hallHtml();
    root.innerHTML = `${headerHtml(i18n, this.deps.mode)}
      <main class="economy modes competition">
        <button type="button" class="link" id="compet-back">${i18n.t('modes.back')}</button>
        <div class="eco-tabs" role="tablist">${tabs
          .map(([k, label]) => `<button type="button" role="tab" data-tab="${k}" aria-selected="${k === this.tab}" class="${k === this.tab ? 'primary' : 'secondary'}">${i18n.t(label)}</button>`)
          .join('')}</div>
        ${this.notice ? `<p class="${this.notice.ok ? 'notice' : 'form-error'}" role="${this.notice.ok ? 'status' : 'alert'}">${i18n.t(this.notice.key)}</p>` : ''}
        ${body}
      </main>`;
    bindHeader(root, this.deps.onLocaleChange);
    root.querySelector('#compet-back')?.addEventListener('click', () => this.deps.onBack());
    root.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((b) => b.addEventListener('click', () => this.setTab(b.dataset.tab as CompetitionTab)));
    root.querySelectorAll<HTMLButtonElement>('[data-join]').forEach((b) => b.addEventListener('click', () => void this.join(b.dataset.join!)));
    root.querySelectorAll<HTMLButtonElement>('[data-play]').forEach((b) => b.addEventListener('click', () => void this.play(b.dataset.play!)));
    root.querySelectorAll<HTMLButtonElement>('[data-resume]').forEach((b) => b.addEventListener('click', () => this.deps.onResume(b.dataset.resume!)));
    root.querySelectorAll<HTMLButtonElement>('[data-standings]').forEach((b) => b.addEventListener('click', () => void this.toggleStandings(b.dataset.standings!)));
    const form = root.querySelector<HTMLFormElement>('#compet-filters');
    form?.querySelectorAll('select').forEach((s) =>
      s.addEventListener('change', () => {
        const v = (n: string) => form.querySelector<HTMLSelectElement>(`select[name="${n}"]`)?.value || undefined;
        this.setFilters({
          period: (v('period') as LeaderboardPeriod) ?? this.period,
          scope: (v('scope') as LeaderboardScope) ?? this.scope,
          region: (v('region') as RegionCode) ?? this.region,
          category: v('category') ?? '',
        });
      }),
    );
  }
}

function i18n_region(i18n: I18n, code: string) {
  return (REGION_CODES as readonly string[]).includes(code) ? i18n.t(regionKey(code as RegionCode)) : escapeHtml(code);
}
