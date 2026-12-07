import {
  LEADERBOARD_PERIODS,
  LEADERBOARD_SCOPES,
  REGION_CODES,
  bilingual,
  quizErrorCode,
  type BackendMode,
  type CategoryCatalog,
  type HallOfFame,
  type HonoraryTitle,
  type Leaderboard,
  type LeaderboardPeriod,
  type LeaderboardScope,
  type Locale,
  type QuizError,
  type RegionCode,
  type RegionLeaderboard,
  type SeasonArchive,
  type SeasonArchiveList,
  type SeasonStatus,
  type SeasonTheme,
  type TournamentList,
  type TournamentMatch,
  type TournamentReward,
  type TournamentStandings,
  type TournamentView,
} from '@jcc/shared';
import type { CompetitionApi } from '../game/competition';
import type { I18n, MessageKey } from '../i18n';
import { withNetworkRetry, type QuizApi } from '../quiz/quizApi';
import { bindHeader, escapeHtml, headerHtml, regionKey } from './chrome';
import type { ModeStart } from './modes';

export type CompetitionTab = 'leaderboards' | 'regions' | 'season' | 'tournaments' | 'hall';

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
 * Classements (national, régional, ligue, par catégorie ; semaine, saison, permanent),
 * classement collectif des régions, saison et ligues (montée, maintien, relégation, archives),
 * tournois (élimination directe, championnats régionaux, Coupe, interrégional), Hall of Fame et
 * titres honorifiques. Tout est calculé par le serveur ; une règle non définie (§21) s'affiche
 * « pas encore ouverte » ou « à définir ».
 */
export class CompetitionScreen {
  tab: CompetitionTab;
  private board: Loaded<Leaderboard> = 'loading';
  private regionsBoard: Loaded<RegionLeaderboard> = 'loading';
  private season: Loaded<SeasonStatus> = 'loading';
  private archive: SeasonArchiveList | null = null;
  private archiveOpen = new Map<number, Loaded<SeasonArchive>>();
  private list: Loaded<TournamentList> = 'loading';
  private hall: Loaded<HallOfFame> = 'loading';
  private titles: HonoraryTitle[] = [];
  private categories: CatalogLite | null = null;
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
    if (this.tab === 'leaderboards' || this.tab === 'regions') {
      if (!this.categories) this.categories = await this.deps.quiz.categories().catch(() => null);
    }
    if (this.tab === 'leaderboards') {
      this.board = await this.get(() => c.leaderboard(this.period, this.scope, this.scope === 'regional' ? this.region : null, this.category || null));
    } else if (this.tab === 'regions') {
      this.regionsBoard = await this.get(() => c.regions(this.period, this.category || null));
    } else if (this.tab === 'season') {
      [this.season, this.archive] = await Promise.all([this.get(() => c.season()), c.seasonArchive().catch(() => null)]);
    } else if (this.tab === 'tournaments') {
      this.list = await this.get(() => c.tournaments());
      for (const id of this.standings.keys()) this.standings.set(id, await this.get(() => c.standings(id)));
    } else {
      [this.hall, this.titles] = await Promise.all([this.get(() => c.hallOfFame()), c.titles().catch(() => [])]);
    }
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
    this.regionsBoard = 'loading';
    this.deps.rerender();
    void this.load();
  }

  async join(id: string) {
    await this.act(async () => {
      await this.deps.competition.join(id);
      this.notice = { ok: true, key: 'compet.joined' };
    });
  }

  private async start(fn: (requestId: string) => Promise<{ attempt: ModeStart['attempt'] | null; resumed: boolean }>) {
    if (this.busy) return;
    this.busy = true;
    this.notice = null;
    this.deps.rerender();
    const requestId = (this.deps.newRequestId ?? (() => crypto.randomUUID()))();
    try {
      const res = await withNetworkRetry(() => fn(requestId));
      this.busy = false;
      if (res.attempt) this.deps.onPlay({ attempt: res.attempt, resumed: res.resumed });
      else await this.load();
    } catch (e) {
      this.busy = false;
      this.notice = { ok: false, key: `quiz.error.${quizErrorCode(e)}` as MessageKey };
      await this.load();
    }
  }

  play(id: string) {
    return this.start((r) => this.deps.competition.startTournament(id, r));
  }
  playMatch(matchId: string) {
    return this.start((r) => this.deps.competition.playMatch(matchId, r));
  }
  playTiebreak(duelId: string) {
    return this.start((r) => this.deps.quiz.startTiebreak(duelId, r));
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

  async toggleArchive(n: number) {
    if (this.archiveOpen.has(n)) {
      this.archiveOpen.delete(n);
      this.deps.rerender();
      return;
    }
    this.archiveOpen.set(n, 'loading');
    this.deps.rerender();
    this.archiveOpen.set(n, await this.get(() => this.deps.competition.seasonStandings(n)));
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
  private t(key: string, vars?: Record<string, string | number>) {
    return this.deps.i18n.t(key as MessageKey, vars);
  }

  private when(iso: string) {
    return new Date(iso).toLocaleString(this.deps.i18n.locale, { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
  }
  private date(iso: string) {
    return new Date(iso).toLocaleDateString(this.deps.i18n.locale, { day: 'numeric', month: 'long', year: 'numeric' });
  }

  private state<T>(v: Loaded<T>, body: (v: T) => string) {
    if (v === 'loading') return `<p role="status">${this.t('common.loading')}</p>`;
    if (typeof v === 'object' && v !== null && 'error' in v && Object.keys(v).length === 1) {
      const code = (v as { error: QuizError }).error;
      const key = code === 'calendar_undefined' ? 'compet.calendarPending' : code === 'seasons_disabled' ? 'compet.season.disabled' : `quiz.error.${code}`;
      return `<p class="hint" role="status">${this.t(key)}</p>`;
    }
    return body(v as T);
  }

  private region_(code: string | null) {
    return code ? i18n_region(this.deps.i18n, code) : '—';
  }

  private name(b: { fr?: string | null; en?: string | null } | null | undefined) {
    return escapeHtml((b && bilingual(b as never, this.deps.i18n.locale)) ?? '');
  }

  private rewardText(r: { xp?: number; coins?: number; items?: Record<string, number> } | null | undefined) {
    const parts: string[] = [];
    if (r?.coins) parts.push(this.t('eco.reward.coins', { n: r.coins }));
    if (r?.xp) parts.push(this.t('eco.reward.xp', { n: r.xp }));
    for (const [k, n] of Object.entries(r?.items ?? {}))
      if (n > 0) parts.push(this.t('eco.reward.item', { n, name: k === 'fifty_fifty' || k === 'hint' ? this.t(`item.${k}`) : escapeHtml(k) }));
    return parts.length ? parts.join(', ') : this.t('eco.reward.none');
  }

  private opt(v: string, cur: string, label: string) {
    return `<option value="${escapeHtml(v)}" ${v === cur ? 'selected' : ''}>${label}</option>`;
  }

  private filtersHtml(withScope: boolean) {
    const cats = this.categories?.enabled ? this.categories.categories : [];
    return `<form class="compet-filters" id="compet-filters">
      <label>${this.t('compet.period')}<select name="period">${LEADERBOARD_PERIODS.map((p) => this.opt(p, this.period, this.t(`compet.period.${p}`))).join('')}</select></label>
      ${withScope ? `<label>${this.t('compet.scope')}<select name="scope">${LEADERBOARD_SCOPES.map((p) => this.opt(p, this.scope, this.t(`compet.scope.${p}`))).join('')}</select></label>` : ''}
      ${withScope && this.scope === 'regional' ? `<label>${this.t('compet.region')}<select name="region">${REGION_CODES.map((r) => this.opt(r, this.region, this.t(regionKey(r)))).join('')}</select></label>` : ''}
      <label>${this.t('compet.category')}<select name="category">${this.opt('', this.category, this.t('compet.allCategories'))}${cats
        .map((c) => this.opt(c.key, this.category, escapeHtml(bilingual(c.name, this.deps.i18n.locale) ?? c.key)))
        .join('')}</select></label></form>`;
  }

  private progressText(me: NonNullable<Leaderboard['me']>, period: LeaderboardPeriod) {
    if (period === 'all_time' || me.previous_rank === undefined) return '';
    if (me.previous_rank === null) return ` · <span class="trend" data-trend="new">${this.t('compet.trend.new')}</span>`;
    const d = me.previous_rank - me.rank;
    if (d > 0) return ` · <span class="trend up" data-trend="up">${this.t('compet.trend.up', { n: d })}</span>`;
    if (d < 0) return ` · <span class="trend down" data-trend="down">${this.t('compet.trend.down', { n: -d })}</span>`;
    return ` · <span class="trend" data-trend="same">${this.t('compet.trend.same')}</span>`;
  }

  private leaderboardsHtml() {
    return `<section class="card eco-card" aria-labelledby="compet-lb"><h2 id="compet-lb">${this.t('compet.tab.leaderboards')}</h2>${this.filtersHtml(true)}
      ${this.state(this.board, (b) => {
        const range = b.ends_at ? `<p class="hint">${this.t('compet.until', { time: this.when(b.ends_at) })}</p>` : '';
        const league = b.scope === 'league' && b.league ? `<p class="hint">${this.t('compet.leagueBoard', { league: this.t(`compet.league.${b.league}`) })}</p>` : '';
        const me = b.me
          ? `<p><strong>${this.t('compet.myRank', { rank: b.me.rank, points: b.me.points })}</strong>${b.total ? ` · ${this.t('compet.ofTotal', { n: b.total })}` : ''}${this.progressText(b.me, b.period)}</p>`
          : `<p class="hint">${this.t('compet.notRanked')}</p>`;
        if (!b.entries.length) return `${range}${league}${me}<p class="hint">${this.t('compet.empty')}</p>`;
        return `${range}${league}${me}<div class="table-wrap"><table class="levels leaderboard"><thead><tr><th>${this.t('compet.col.rank')}</th><th>${this.t('compet.col.player')}</th><th>${this.t('compet.col.region')}</th><th>${this.t('compet.col.points')}</th></tr></thead>
          <tbody>${b.entries
            .map((e) => `<tr class="${e.me ? 'current' : ''}"><td>${e.rank}</td><td>${escapeHtml(e.pseudonym)}</td><td>${this.region_(e.region_code)}</td><td>${e.points}</td></tr>`)
            .join('')}</tbody></table></div>`;
      })}</section>`;
  }

  private regionsHtml() {
    return `<section class="card eco-card" aria-labelledby="compet-reg"><h2 id="compet-reg">${this.t('compet.tab.regions')}</h2>${this.filtersHtml(false)}
      ${this.state(this.regionsBoard, (r) => {
        if (!r.enabled) return `<p class="hint">${this.t('compet.regions.disabled')}</p>`;
        const rows = r.regions
          .map(
            (x) => `<tr class="${x.region_code === r.my_region ? 'current' : ''}" data-region="${x.region_code}"><td>${x.rank ?? '—'}</td><td>${this.region_(x.region_code)}</td><td>${x.score}</td><td>${x.counted}/${x.players}</td><td>${
              x.best ? escapeHtml(x.best) : '—'
            }</td></tr>`,
          )
          .join('');
        return `<p class="hint" id="compet-reg-rule">${this.t('compet.regions.rule', { n: r.top_n, min: r.min_players })}</p>
          ${r.ends_at ? `<p class="hint">${this.t('compet.until', { time: this.when(r.ends_at) })}</p>` : ''}
          <div class="table-wrap"><table class="levels"><thead><tr><th>${this.t('compet.col.rank')}</th><th>${this.t('compet.col.region')}</th><th>${this.t('compet.col.average')}</th><th>${this.t('compet.col.counted')}</th><th>${this.t('compet.col.best')}</th></tr></thead><tbody>${rows}</tbody></table></div>`;
      })}</section>`;
  }

  private themeHtml(th: SeasonTheme | null | undefined) {
    if (!th) return '';
    const desc = bilingual(th.description, this.deps.i18n.locale);
    return `<p class="season-theme" id="compet-theme"><span class="pill">${this.t(`compet.theme.${th.theme}`)}</span> <strong>${this.name(th.name)}</strong>${
      desc ? ` — ${escapeHtml(desc)}` : ''
    }${th.category_key ? ` <span class="hint">${this.t('compet.theme.category')}</span>` : ''}</p>`;
  }

  private seasonHtml() {
    const main = `<section class="card eco-card" aria-labelledby="compet-season"><h2 id="compet-season">${this.t('compet.tab.season')}</h2>
      ${this.state(this.season, (s) => {
        if (!s.enabled)
          return `<p class="hint">${s.starts_at ? this.t('compet.season.startsAt', { time: this.when(s.starts_at) }) : this.t('compet.season.disabled')}</p>
            ${s.league ? `<p>${this.t('compet.league.current', { league: this.t(`compet.league.${s.league}`) })}</p>` : ''}`;
        const league = s.league ? this.t(`compet.league.${s.league}`) : null;
        const prev = s.previous
          ? `<p class="hint">${this.t('compet.season.previous', { n: s.previous.number, rank: s.previous.national_rank, points: s.previous.points })}${
              s.previous.movement ? ` · ${this.t(`compet.move.${s.previous.movement}`)}` : ''
            }</p>`
          : '';
        const promo = s.promotion_points ?? null;
        const pct = promo ? Math.min(100, Math.round((100 * s.points) / promo)) : null;
        const conditions = [
          promo !== null
            ? `<p>${this.t('compet.league.promotion', { points: promo, next: this.t(`compet.league.${nextLeague(s.league)}`) })}</p>
               <div class="xp-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}" aria-label="${this.t('compet.league.progress')}"><span style="width:${pct}%"></span></div>`
            : s.league === 'legend'
              ? `<p class="hint">${this.t('compet.league.top')}</p>`
              : `<p class="hint">${this.t('compet.league.promotionPending')}</p>`,
          s.maintenance_points !== null && s.maintenance_points !== undefined
            ? `<p>${this.t('compet.league.maintenance', { points: s.maintenance_points })}</p>`
            : s.league !== 'bronze'
              ? `<p class="hint">${this.t('compet.league.maintenancePending')}</p>`
              : `<p class="hint">${this.t('compet.league.bronzeSafe')}</p>`,
          s.projection ? `<p id="compet-projection"><strong>${this.t(`compet.projection.${s.projection}`)}</strong></p>` : '',
        ].join('');
        const history = s.history?.length
          ? `<h3>${this.t('compet.league.history')}</h3><ul class="history-list">${s.history
              .map((h) => `<li>${this.t('compet.season.title', { n: h.season })} · ${this.t(`compet.league.${h.from}`)} → ${this.t(`compet.league.${h.to}`)} (${this.t(`compet.move.${h.movement}`)}, ${h.points} pts)</li>`)
              .join('')}</ul>`
          : '';
        const events = s.events?.length
          ? `<h3>${this.t('compet.season.events')}</h3><ul class="history-list">${s.events
              .map((e) => `<li>${this.name(e.name)} · ${this.t(`compet.kind.${e.kind}`)} · ${this.t(`compet.state.${e.state}`)}</li>`)
              .join('')}</ul>`
          : '';
        return `<p><strong>${this.t('compet.season.title', { n: s.number })}</strong> · ${this.t('compet.season.dates', { from: this.when(s.starts_at), to: this.when(s.ends_at) })}</p>
          ${this.themeHtml(s.theme)}
          <p>${this.t('compet.season.mine', { points: s.points })}${s.rank ? ` · ${this.t('compet.season.rank', { rank: s.rank })}` : ''}${league ? ` · <span class="pill" id="compet-league">${league}</span>` : ''}</p>
          <p class="hint">${this.t('compet.season.how')}</p>
          ${conditions}${prev}
          <div class="table-wrap"><table class="levels"><thead><tr><th>${this.t('compet.col.league')}</th><th>${this.t('compet.col.min')}</th><th>${this.t('compet.col.keep')}</th><th>${this.t('player.col.reward')}</th></tr></thead><tbody>${s.leagues
            .map(
              (l) => `<tr class="${l.key === s.league ? 'current' : ''}" data-league="${l.key}"><td>${this.t(`compet.league.${l.key}`)}</td><td>${l.min_points ?? this.t('compet.tbd')}</td><td>${
                l.key === 'bronze' ? '—' : (l.maintenance ?? this.t('compet.tbd'))
              }</td><td>${this.rewardText(l.reward)}</td></tr>`,
            )
            .join('')}</tbody></table></div>
          ${history}${events}`;
      })}</section>`;
    return main + this.archiveHtml();
  }

  private archiveHtml() {
    const a = this.archive;
    if (!a) return '';
    const items = a.seasons
      .map((s) => {
        const open = this.archiveOpen.get(s.number);
        const table = open
          ? this.state(open, (x) =>
              x.entries.length
                ? `<div class="table-wrap"><table class="levels"><tbody>${x.entries
                    .map((e) => `<tr class="${e.me ? 'current' : ''}"><td>${e.rank}</td><td>${escapeHtml(e.pseudonym)}</td><td>${this.region_(e.region_code)}</td><td>${e.points}</td><td>${e.league ? this.t(`compet.league.${e.league}`) : ''}</td></tr>`)
                    .join('')}</tbody></table></div>`
                : `<p class="hint">${this.t('compet.empty')}</p>`,
            )
          : '';
        return `<li class="duel" data-archive="${s.number}"><p><strong>${this.t('compet.season.title', { n: s.number })}</strong> · ${this.date(s.starts_at)} → ${this.date(s.ends_at)}${
          s.theme ? ` · ${this.name(s.theme.name)}` : ''
        }</p>
          <p class="hint">${s.champion ? this.t('compet.archive.champion', { name: escapeHtml(s.champion.pseudonym), points: s.champion.points }) : this.t('compet.archive.noChampion')} · ${this.t('compet.players', { n: s.players })}</p>
          ${s.mine ? `<p>${this.t('compet.archive.mine', { rank: s.mine.national_rank, points: s.mine.points })}${s.mine.movement ? ` · ${this.t(`compet.move.${s.mine.movement}`)}` : ''}</p>` : ''}
          <p><button type="button" class="link" data-archive-toggle="${s.number}">${this.t(open ? 'compet.hideStandings' : 'compet.showStandings')}</button></p>${table}</li>`;
      })
      .join('');
    return `<section class="card eco-card" aria-labelledby="compet-arch"><h2 id="compet-arch">${this.t('compet.archive.title')}</h2>
      ${items ? `<ul class="duels">${items}</ul>` : `<p class="hint">${this.t('compet.archive.empty')}</p>`}</section>`;
  }

  private rewardsList(r: TournamentReward[]) {
    if (!r.length) return this.t('eco.reward.none');
    return r
      .map((x) => `${x.rank_from === x.rank_to ? this.t('compet.rankOne', { n: x.rank_from }) : this.t('compet.rankRange', { from: x.rank_from, to: x.rank_to })} : ${this.rewardText(x)}`)
      .join(' · ');
  }

  private roundName(round: number, rounds: number | null | undefined) {
    const left = (rounds ?? round) - round;
    return left === 0 ? this.t('compet.round.final') : left === 1 ? this.t('compet.round.semi') : left === 2 ? this.t('compet.round.quarter') : this.t('compet.round.n', { n: round });
  }

  private matchHtml(m: TournamentMatch) {
    const side = (p: string | null, seed: number | null, score: number | null) =>
      `<span class="${p && p === m.winner ? 'winner' : ''}">${p ? escapeHtml(p) : '—'}${seed ? ` <small>(${seed})</small>` : ''}${score !== null && score !== undefined ? ` · ${score}` : ''}</span>`;
    const decided = m.decided_by && m.decided_by !== 'score' ? ` <small>${this.t(`modes.duels.decided.${m.decided_by}`)}</small>` : '';
    return `<li class="${m.me ? 'current' : ''}" data-match="${escapeHtml(m.id)}">${side(m.a, m.seed_a, m.score_a)} <span aria-hidden="true">–</span> ${side(m.b, m.seed_b, m.score_b)}${
      m.winner ? decided : ` <small class="hint">${this.t('compet.match.until', { time: this.when(m.deadline) })}</small>`
    }</li>`;
  }

  private bracketHtml(s: TournamentStandings) {
    if (!s.matches?.length) return '';
    const rounds = [...new Set(s.matches.map((m) => m.round))].sort((a, b) => a - b);
    return `<h4>${this.t('compet.bracket')}</h4><div class="bracket">${rounds
      .map((r) => `<div class="bracket-round"><h5>${this.roundName(r, s.rounds)}</h5><ul>${s.matches!.filter((m) => m.round === r).map((m) => this.matchHtml(m)).join('')}</ul></div>`)
      .join('')}</div>`;
  }

  private myMatchHtml(t: TournamentView) {
    const m = t.my_match;
    if (!m) return t.eliminated ? `<p class="hint">${this.t('compet.match.eliminated')}</p>` : '';
    const who = m.opponent ? escapeHtml(m.opponent) : '—';
    let action = '';
    if (m.duel_status === 'tiebreak' && m.duel_id)
      action = `<button type="button" class="primary" data-tiebreak="${escapeHtml(m.duel_id)}" ${this.busy ? 'disabled' : ''}>${this.t('modes.duels.playTiebreak')}</button>`;
    else if (m.attempt?.status === 'in_progress') action = `<button type="button" class="primary" data-resume="${escapeHtml(m.attempt.id)}">${this.t('modes.resume')}</button>`;
    else if (!m.attempt && m.duel_status === 'active')
      action = `<button type="button" class="primary" data-match-play="${escapeHtml(m.id)}" ${this.busy ? 'disabled' : ''}>${this.t('compet.match.play')}</button>`;
    else if (m.attempt) action = `<span class="hint">${this.t('compet.match.waiting')}</span>`;
    return `<div class="my-match" data-my-match="${escapeHtml(m.id)}"><p><strong>${this.t('compet.match.mine', { round: this.roundName(m.round, null), name: who })}</strong></p>
      <p class="hint">${this.t('compet.match.until', { time: this.when(m.deadline) })} · ${this.t('compet.match.rule')}</p><p>${action}</p></div>`;
  }

  private tournamentHtml(t: TournamentView) {
    const name = this.name(t.name);
    const desc = bilingual(t.description, this.deps.i18n.locale);
    const a = t.attempt;
    let action = '';
    if (a?.status === 'in_progress') action = `<button type="button" class="primary" data-resume="${escapeHtml(a.id)}">${this.t('modes.resume')}</button>`;
    else if (!a && t.state === 'open' && t.eligible)
      action = `<button type="button" class="primary" data-play="${escapeHtml(t.id)}" aria-label="${this.t('compet.playFor', { name })}" ${this.busy ? 'disabled' : ''}>${this.t(t.format === 'knockout' ? 'compet.playQualif' : 'compet.play')}</button>`;
    else if (!t.joined && t.state === 'upcoming' && t.eligible)
      action = `<button type="button" class="secondary" data-join="${escapeHtml(t.id)}" aria-label="${this.t('compet.joinFor', { name })}" ${this.busy ? 'disabled' : ''}>${this.t('compet.join')}</button>`;
    const st = this.standings.get(t.id);
    const table = st
      ? this.state(st, (s) => {
          const rows = s.entries.length
            ? `<div class="table-wrap"><table class="levels"><thead><tr><th>${this.t('compet.col.rank')}</th><th>${this.t('compet.col.player')}</th><th>${this.t('compet.col.region')}</th><th>${this.t(t.format === 'knockout' ? 'compet.col.qualif' : 'compet.col.score')}</th></tr></thead><tbody>${s.entries
                .map(
                  (e) => `<tr class="${e.me ? 'current' : ''}"><td>${e.rank ?? this.t('compet.alive')}</td><td>${escapeHtml(e.pseudonym)}</td><td>${this.region_(e.region_code)}</td><td>${e.score} (${e.correct}/${t.question_count})</td></tr>`,
                )
                .join('')}</tbody></table></div>`
            : `<p class="hint">${this.t('compet.empty')}</p>`;
          const regions = s.regions?.length
            ? `<h4>${this.t('compet.regions')}</h4><div class="table-wrap"><table class="levels"><tbody>${s.regions
                .map((r) => `<tr><td>${r.rank}</td><td>${this.region_(r.region_code)}</td><td>${r.points}</td><td>${this.t('compet.players', { n: r.players })}</td></tr>`)
                .join('')}</tbody></table></div>`
            : '';
          return this.bracketHtml(s) + rows + regions;
        })
      : '';
    const format =
      t.format === 'knockout'
        ? `<p class="hint">${this.t('compet.knockoutRule', { n: t.bracket_size ?? 0, h: t.round_hours ?? 0 })}</p>`
        : `<p class="hint">${this.t('compet.singleRule')}</p>`;
    return `<li class="duel tournament" data-tournament="${escapeHtml(t.id)}" data-state="${t.state}">
      <p><strong>${name}</strong>${t.edition ? ` <span class="pill">${this.t('compet.edition', { n: t.edition })}</span>` : ''} <span class="pill">${this.t(`compet.kind.${t.kind}`)}</span>${
        t.format === 'knockout' ? ` <span class="pill">${this.t('compet.format.knockout')}</span>` : ''
      } <span class="pill">${this.t(`compet.state.${t.state}`)}</span></p>
      ${desc ? `<p class="hint">${escapeHtml(desc)}</p>` : ''}
      <p class="hint">${this.t('compet.dates', { from: this.when(t.starts_at), to: this.when(t.ends_at) })} · ${t.question_count} questions · ${this.t('compet.participants', { n: t.participants })}${
        t.max_participants ? ` / ${t.max_participants}` : ''
      }${t.region_code ? ` · ${this.region_(t.region_code)}` : ''}</p>
      ${format}
      ${t.kind === 'cup' ? `<p class="hint">${this.t('compet.cupRule', { n: t.qualifiers_per_tournament ?? 0 })}</p>` : ''}
      ${t.kind === 'interregional' ? `<p class="hint">${this.t('compet.interRule', { n: t.region_top_n ?? 0 })}</p>` : ''}
      <p class="hint">${this.t('compet.rewards', { list: this.rewardsList(t.rewards) })}${t.champion_badge ? ` · ${this.t('compet.trophy', { name: this.name(t.champion_badge.name) })}` : ''}${
        t.kind === 'cup' ? ` · ${this.t('compet.cupTitle')}` : ''
      }</p>
      ${!t.eligible && t.state !== 'closed' ? `<p class="hint">${this.t('compet.notEligible')}</p>` : ''}
      ${a && a.status !== 'in_progress' ? `<p>${this.t('compet.myScore', { score: a.score, correct: a.correct_count, total: a.question_count })}${t.my_rank ? ` · ${this.t('compet.season.rank', { rank: t.my_rank })}` : ''}</p>` : ''}
      ${t.joined && !a ? `<p class="success">${this.t('compet.registered')}</p>` : ''}
      ${this.myMatchHtml(t)}
      <p>${action} <button type="button" class="link" data-standings="${escapeHtml(t.id)}">${this.t(st ? 'compet.hideStandings' : 'compet.showStandings')}</button></p>
      ${table}</li>`;
  }

  private tournamentsHtml() {
    return `<section class="card eco-card" aria-labelledby="compet-t"><h2 id="compet-t">${this.t('compet.tab.tournaments')}</h2>
      <p class="hint">${this.t('modes.noLifeCost')}</p>
      ${this.state(this.list, (l) =>
        l.tournaments.length ? `<ul class="duels">${l.tournaments.map((t) => this.tournamentHtml(t)).join('')}</ul>` : `<p class="hint">${this.t('compet.noTournament')}</p>`,
      )}</section>`;
  }

  private titleCriteria(h: HonoraryTitle) {
    if (h.criterion === 'cup_champion') return this.t('compet.title.cup');
    if (!h.enabled) return this.t('compet.title.pending');
    if (h.criterion === 'titles') return this.t('compet.title.titles', { n: h.min_titles ?? 0 });
    return h.min_accuracy !== null
      ? this.t('compet.title.categoryAcc', { n: h.min_correct ?? 0, pct: h.min_accuracy })
      : this.t('compet.title.category', { n: h.min_correct ?? 0 });
  }

  private titlesHtml() {
    if (!this.titles.length) return '';
    const items = this.titles
      .map((h) => {
        const mine = h.mine;
        const prog = mine.progress;
        const progress = mine.awarded_at
          ? `<p class="success">${this.t('compet.title.held', { date: this.date(mine.awarded_at) })}</p>`
          : prog && h.criterion === 'category'
            ? `<p class="hint">${this.t('compet.title.progress', { correct: prog.correct ?? 0, answered: prog.answered ?? 0 })}</p>`
            : prog && h.criterion === 'titles'
              ? `<p class="hint">${this.t('compet.title.progressTitles', { n: prog.titles ?? 0 })}</p>`
              : '';
        const holders = h.holders.length
          ? `<p class="hint">${this.t('compet.title.holders', { n: h.holders_count })} : ${h.holders
              .slice(0, 5)
              .map((x) => `${escapeHtml(x.pseudonym)} (${this.region_(x.region_code)}, ${this.date(x.awarded_at)})`)
              .join(' · ')}</p>`
          : `<p class="hint">${this.t('compet.title.noHolder')}</p>`;
        return `<li class="duel" data-title="${h.key}"><p><strong>${this.name(h.name)}</strong>${mine.awarded_at ? ' <span class="pill success">✓</span>' : ''}</p>
          <p class="hint">${this.name(h.description)} ${this.titleCriteria(h)}</p>${progress}${holders}</li>`;
      })
      .join('');
    return `<h3>${this.t('compet.hall.titles')}</h3><p class="hint">${this.t('compet.title.auto')}</p><ul class="duels" id="compet-titles">${items}</ul>`;
  }

  private hallHtml() {
    return `<section class="card eco-card" aria-labelledby="compet-hall"><h2 id="compet-hall">${this.t('compet.tab.hall')}</h2>
      ${this.state(this.hall, (h) => {
        const seasons = h.seasons
          .map(
            (s) => `<li class="duel"><p><strong>${this.t('compet.season.title', { n: s.number })}</strong>${s.theme ? ` · ${this.name(s.theme.name)}` : ''}</p>
              ${(s.national ?? []).map((c) => `<p>${c.rank}. ${escapeHtml(c.pseudonym)} · ${this.region_(c.region_code)} · ${c.points}</p>`).join('')}
              ${s.regional?.length ? `<p class="hint">${this.t('compet.hall.regional')} : ${s.regional.map((c) => `${this.region_(c.region_code)} — ${escapeHtml(c.pseudonym)}`).join(' · ')}</p>` : ''}</li>`,
          )
          .join('');
        const tourItem = (t: HallOfFame['tournaments'][number]) =>
          `<li class="duel"><p><strong>${this.name(t.name)}</strong>${t.edition ? ` <span class="pill">${this.t('compet.edition', { n: t.edition })}</span>` : ''} <span class="pill">${this.t(`compet.kind.${t.kind}`)}</span>${
            t.region_code ? ` · ${this.region_(t.region_code)}` : ''
          }</p>
            ${(t.champions ?? []).map((c) => `<p>${c.rank}. ${escapeHtml(c.pseudonym)} · ${this.region_(c.region_code)} · ${c.score}</p>`).join('')}</li>`;
        const cups = h.tournaments.filter((t) => t.kind === 'cup').map(tourItem).join('');
        const champs = h.tournaments.filter((t) => t.kind === 'regional_championship').map(tourItem).join('');
        const others = h.tournaments.filter((t) => t.kind !== 'cup' && t.kind !== 'regional_championship').map(tourItem).join('');
        const empty = !seasons && !cups && !champs && !others ? `<p class="hint">${this.t('compet.hall.empty')}</p>` : '';
        return `${empty}${cups ? `<h3>${this.t('compet.hall.cup')}</h3><ul class="duels">${cups}</ul>` : ''}${
          seasons ? `<h3>${this.t('compet.hall.seasons')}</h3><ul class="duels">${seasons}</ul>` : ''
        }${champs ? `<h3>${this.t('compet.hall.championships')}</h3><ul class="duels">${champs}</ul>` : ''}${
          others ? `<h3>${this.t('compet.hall.tournaments')}</h3><ul class="duels">${others}</ul>` : ''
        }${this.titlesHtml()}`;
      })}</section>`;
  }

  render(root: HTMLElement) {
    const tabs: [CompetitionTab, string][] = [
      ['leaderboards', 'compet.tab.leaderboards'],
      ['regions', 'compet.tab.regions'],
      ['season', 'compet.tab.season'],
      ['tournaments', 'compet.tab.tournaments'],
      ['hall', 'compet.tab.hall'],
    ];
    const body =
      this.tab === 'leaderboards'
        ? this.leaderboardsHtml()
        : this.tab === 'regions'
          ? this.regionsHtml()
          : this.tab === 'season'
            ? this.seasonHtml()
            : this.tab === 'tournaments'
              ? this.tournamentsHtml()
              : this.hallHtml();
    root.innerHTML = `${headerHtml(this.deps.i18n, this.deps.mode)}
      <main class="economy modes competition">
        <button type="button" class="link" id="compet-back">${this.t('modes.back')}</button>
        <div class="eco-tabs" role="tablist">${tabs
          .map(([k, label]) => `<button type="button" role="tab" data-tab="${k}" aria-selected="${k === this.tab}" class="${k === this.tab ? 'primary' : 'secondary'}">${this.t(label)}</button>`)
          .join('')}</div>
        ${this.notice ? `<p class="${this.notice.ok ? 'notice' : 'form-error'}" role="${this.notice.ok ? 'status' : 'alert'}">${this.t(this.notice.key)}</p>` : ''}
        ${body}
      </main>`;
    bindHeader(root, this.deps.onLocaleChange);
    root.querySelector('#compet-back')?.addEventListener('click', () => this.deps.onBack());
    root.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((b) => b.addEventListener('click', () => this.setTab(b.dataset.tab as CompetitionTab)));
    root.querySelectorAll<HTMLButtonElement>('[data-join]').forEach((b) => b.addEventListener('click', () => void this.join(b.dataset.join!)));
    root.querySelectorAll<HTMLButtonElement>('[data-play]').forEach((b) => b.addEventListener('click', () => void this.play(b.dataset.play!)));
    root.querySelectorAll<HTMLButtonElement>('[data-match-play]').forEach((b) => b.addEventListener('click', () => void this.playMatch(b.dataset.matchPlay!)));
    root.querySelectorAll<HTMLButtonElement>('[data-tiebreak]').forEach((b) => b.addEventListener('click', () => void this.playTiebreak(b.dataset.tiebreak!)));
    root.querySelectorAll<HTMLButtonElement>('[data-resume]').forEach((b) => b.addEventListener('click', () => this.deps.onResume(b.dataset.resume!)));
    root.querySelectorAll<HTMLButtonElement>('[data-standings]').forEach((b) => b.addEventListener('click', () => void this.toggleStandings(b.dataset.standings!)));
    root.querySelectorAll<HTMLButtonElement>('[data-archive-toggle]').forEach((b) => b.addEventListener('click', () => void this.toggleArchive(Number(b.dataset.archiveToggle))));
    const form = root.querySelector<HTMLFormElement>('#compet-filters');
    form?.querySelectorAll('select').forEach((s) =>
      s.addEventListener('change', () => {
        const v = (n: string) => form.querySelector<HTMLSelectElement>(`select[name="${n}"]`)?.value;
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

type CatalogLite = CategoryCatalog;

function nextLeague(l: string | null) {
  const order = ['bronze', 'silver', 'gold', 'platinum', 'diamond', 'legend'];
  return order[Math.min(order.indexOf(l ?? 'bronze') + 1, order.length - 1)]!;
}

function i18n_region(i18n: I18n, code: string) {
  return (REGION_CODES as readonly string[]).includes(code) ? i18n.t(regionKey(code as RegionCode)) : escapeHtml(code);
}
