import {
  REGION_CODES,
  REPORT_REASONS,
  bilingual,
  quizErrorCode,
  type BackendMode,
  type GameNotification,
  type Locale,
  type MyBlocks,
  type NotificationList,
  type PlayerCard,
  type PublicProfile,
  type QuizError,
  type RegionCode,
  type ReportReason,
  type ReportTargetKind,
} from '@jcc/shared';
import type { SocialApi } from '../game/social';
import type { I18n, MessageKey } from '../i18n';
import { bindHeader, escapeHtml, headerHtml, regionKey } from './chrome';
import { progressNoticeText } from './home';

export type SocialTab = 'players' | 'notifications';

export interface SocialDeps {
  i18n: I18n;
  mode: BackendMode;
  social: SocialApi;
  onLocaleChange: (l: Locale) => void;
  onBack: () => void;
  /** Ouvre les duels avec cet adversaire déjà saisi. */
  onChallenge: (pseudonym: string) => void;
  /** Ouvre la liste des duels (notification de défi). */
  onOpenDuels: () => void;
  /** Notification de tournoi, de ligue ou de titre : écran Compétition. */
  onOpenCompetition?: (tab: 'tournaments' | 'season' | 'hall') => void;
  /** Proposer une nouvelle question, suivre ses suggestions. */
  onPropose: () => void;
  rerender: () => void;
}

type Loaded<T> = T | 'loading' | { error: QuizError };
const isErr = (v: unknown): v is { error: QuizError } => typeof v === 'object' && v !== null && 'error' in v && Object.keys(v).length === 1;

/**
 * Joueurs (recherche, profil public simple, défi en duel, blocage, signalement) et
 * notifications. Pas d'amis, de statut en ligne ni de messagerie privée. Le serveur décide
 * de tout (droits, blocages, restrictions).
 */
export class SocialScreen {
  tab: SocialTab;
  private blocks: Loaded<MyBlocks> = 'loading';
  private notifs: Loaded<NotificationList> = 'loading';
  private query = '';
  private results: PlayerCard[] | null = null;
  profile: { pseudonym: string; data: Loaded<PublicProfile> } | null = null;
  private report: { kind: ReportTargetKind; target: string; label: string } | null = null;
  private confirm: { action: 'block'; pseudonym: string } | null = null;
  private busy = false;
  private notice: { ok: boolean; key: MessageKey; params?: Record<string, string | number> } | null = null;

  constructor(
    private readonly deps: SocialDeps,
    tab: SocialTab = 'players',
  ) {
    this.tab = tab;
  }

  private async get<T>(fn: () => Promise<T>): Promise<Loaded<T>> {
    try {
      return await fn();
    } catch (e) {
      return { error: quizErrorCode(e) };
    }
  }

  async load() {
    const s = this.deps.social;
    if (this.profile) this.profile.data = await this.get(() => s.profile(this.profile!.pseudonym));
    else if (this.tab === 'players') this.blocks = await this.get(() => s.blocks());
    else this.notifs = await this.get(() => s.notifications(50));
    this.deps.rerender();
  }

  setTab(tab: SocialTab) {
    this.tab = tab;
    this.profile = null;
    this.report = null;
    this.confirm = null;
    this.notice = null;
    this.deps.rerender();
    void this.load();
  }

  openProfile(pseudonym: string) {
    this.profile = { pseudonym, data: 'loading' };
    this.report = null;
    this.confirm = null;
    this.notice = null;
    this.deps.rerender();
    void this.load();
  }

  closeDetail() {
    this.profile = null;
    this.report = null;
    this.confirm = null;
    this.notice = null;
    this.deps.rerender();
    void this.load();
  }

  private async act(fn: () => Promise<unknown>, ok?: MessageKey, params?: Record<string, string | number>) {
    if (this.busy) return;
    this.busy = true;
    this.notice = null;
    this.deps.rerender();
    try {
      await fn();
      if (ok) this.notice = { ok: true, key: ok, params };
    } catch (e) {
      this.notice = { ok: false, key: `quiz.error.${quizErrorCode(e)}` as MessageKey };
    }
    this.busy = false;
    await this.load();
  }

  async search(q: string) {
    this.query = q;
    this.results = q.trim().length < 2 ? null : await this.deps.social.search(q.trim()).catch(() => []);
    this.deps.rerender();
  }

  async confirmed(action: 'block', p: string) {
    if (this.confirm?.action !== action || this.confirm.pseudonym !== p) {
      this.confirm = { action, pseudonym: p };
      this.deps.rerender();
      return;
    }
    this.confirm = null;
    // Le profil bloqué n'est plus visible : retour à la liste (joueurs bloqués).
    await this.act(async () => {
      await this.deps.social.block(p);
      this.profile = null;
      this.tab = 'players';
    }, 'social.blockedDone', { name: p });
  }
  unblock(p: string) {
    return this.act(() => this.deps.social.unblock(p), 'social.unblocked', { name: p });
  }
  startReport(kind: ReportTargetKind, target: string, label: string) {
    this.report = { kind, target, label };
    this.notice = null;
    this.deps.rerender();
  }
  submitReport(reason: ReportReason, details: string) {
    const r = this.report;
    if (!r) return;
    this.report = null;
    return this.act(() => this.deps.social.report(r.kind, r.target, reason, details.trim() || null), 'social.reported');
  }
  async openNotification(n: GameNotification) {
    if (!n.read) await this.deps.social.markRead([n.id]).catch(() => null);
    const name = typeof n.data.pseudonym === 'string' ? n.data.pseudonym : null;
    if (n.kind === 'duel_challenge' || n.kind === 'duel_update' || n.kind === 'duel_result') this.deps.onOpenDuels();
    else if (this.deps.onOpenCompetition && (n.kind === 'tournament_match' || n.kind === 'league_changed' || n.kind === 'title_earned'))
      this.deps.onOpenCompetition(n.kind === 'tournament_match' ? 'tournaments' : n.kind === 'league_changed' ? 'season' : 'hall');
    else if (name) this.openProfile(name);
    else void this.load();
  }
  markAllRead() {
    return this.act(() => this.deps.social.markRead(null));
  }

  // --- Rendu -----------------------------------------------------------------------------

  private t(key: MessageKey, params?: Record<string, string | number>) {
    return this.deps.i18n.t(key, params);
  }
  private region(code: string) {
    return (REGION_CODES as readonly string[]).includes(code) ? this.t(regionKey(code as RegionCode)) : escapeHtml(code);
  }
  private state<T>(v: Loaded<T>, body: (v: T) => string) {
    if (v === 'loading') return `<p role="status">${this.t('common.loading')}</p>`;
    if (isErr(v)) return `<p class="form-error" role="alert">${this.t(`quiz.error.${v.error}` as MessageKey)}</p>`;
    return body(v as T);
  }
  private card(p: PlayerCard, extra = '') {
    return `<li class="duel" data-player="${escapeHtml(p.pseudonym)}">
      <p><button type="button" class="link" data-profile="${escapeHtml(p.pseudonym)}"><strong>${escapeHtml(p.pseudonym)}</strong></button>
        · ${this.region(p.region_code)}${p.level !== null ? ` · ${this.t('social.level', { level: p.level })}` : ''}</p>${extra}</li>`;
  }
  private confirmBtn(action: 'block', p: string) {
    const armed = this.confirm?.action === action && this.confirm.pseudonym === p;
    const key: MessageKey = armed ? 'social.confirmBlock' : 'social.block';
    return `<button type="button" class="${armed ? 'danger' : 'secondary'}" data-${action}="${escapeHtml(p)}">${this.t(key)}</button>`;
  }

  private playersHtml() {
    const results =
      this.results === null
        ? ''
        : this.results.length
          ? `<ul class="duels">${this.results.map((p) => this.card(p, `<p><button type="button" class="secondary" data-challenge="${escapeHtml(p.pseudonym)}">${this.t('social.challenge')}</button></p>`)).join('')}</ul>`
          : `<p class="hint">${this.t('social.noResult')}</p>`;
    return `<section class="card eco-card" aria-labelledby="soc-search"><h2 id="soc-search">${this.t('social.find')}</h2>
        <form id="soc-search-form" class="compet-filters"><label>${this.t('social.pseudonym')}
          <input name="q" autocomplete="off" maxlength="40" value="${escapeHtml(this.query)}" /></label>
          <button type="submit" class="secondary">${this.t('social.search')}</button></form>${results}</section>
      ${this.state(this.blocks, (o) => {
        const restricted = o.restricted_until ? `<p class="form-error" role="alert">${this.t('social.restricted', { date: new Date(o.restricted_until).toLocaleString(this.deps.i18n.locale) })}</p>` : '';
        const blocked = o.blocked.length
          ? `<section class="card eco-card"><h2>${this.t('social.blocked')}</h2><ul class="duels">${o.blocked
              .map((b) => `<li class="duel"><p>${escapeHtml(b.pseudonym)} <button type="button" class="secondary" data-unblock="${escapeHtml(b.pseudonym)}">${this.t('social.unblock')}</button></p></li>`)
              .join('')}</ul></section>`
          : '';
        return restricted + blocked;
      })}`;
  }

  private profileHtml() {
    const pr = this.profile!;
    return `<section class="card eco-card" aria-labelledby="soc-profile"><h2 id="soc-profile">${escapeHtml(pr.pseudonym)}</h2>
      ${this.state(pr.data, (p) => {
        const title = p.title ? bilingual(p.title, this.deps.i18n.locale) : null;
        return `<p class="hint">${this.region(p.region_code)}</p>
          <p class="player-level"><strong>${p.level !== null ? this.t('social.level', { level: p.level }) : this.t('player.levelsPending')}</strong>
            ${title ? `<span class="pill">${escapeHtml(title)}</span>` : ''}</p>
          <dl class="stats">
            <div class="stat"><dt>XP</dt><dd>${p.xp}</dd></div>
            <div class="stat"><dt>${this.t('player.destinations')}</dt><dd>${p.completed_destinations}</dd></div>
            <div class="stat"><dt>${this.t('social.answers')}</dt><dd>${p.stats.correct}/${p.stats.answered}</dd></div>
            <div class="stat"><dt>${this.t('social.duelsWon')}</dt><dd>${p.duels_won}</dd></div>
            <div class="stat"><dt>${this.t('social.hallOfFame')}</dt><dd>${p.hall_of_fame}</dd></div>
          </dl>
          <p class="hint">${this.t('social.memberSince', { date: new Date(p.member_since).toLocaleDateString(this.deps.i18n.locale) })}</p>
          ${p.is_me ? '' : `<p class="actions"><button type="button" class="primary" data-challenge="${escapeHtml(p.pseudonym)}">${this.t('social.challenge')}</button></p>
            <p class="actions">${this.confirmBtn('block', p.pseudonym)}
              <button type="button" class="link" data-report-player="${escapeHtml(p.pseudonym)}">${this.t('social.report')}</button></p>`}`;
      })}</section>`;
  }

  notificationText(n: GameNotification) {
    const name = escapeHtml(String(n.data.pseudonym ?? ''));
    switch (n.kind) {
      case 'social_restricted':
        return this.t('social.notif.social_restricted', { date: new Date(String(n.data.until)).toLocaleString(this.deps.i18n.locale) });
      case 'report_resolved':
        return this.t(n.data.actioned ? 'social.notif.report_actioned' : 'social.notif.report_dismissed');
      case 'level_up':
      case 'badge_earned':
      case 'streak_milestone':
        return progressNoticeText(this.deps.i18n, n);
      case 'suggestion_reviewed':
        return this.t(n.data.status === 'accepted' ? 'social.notif.suggestion_accepted' : 'social.notif.suggestion_rejected');
      case 'duel_update':
        return this.t('social.notif.duel_update', { name, state: this.t(`social.notif.duel_update.${String(n.data.state)}` as MessageKey) });
      case 'duel_result':
        return this.t('social.notif.duel_result', {
          name,
          outcome:
            this.t(`modes.duels.outcome.${String(n.data.outcome)}` as MessageKey) +
            (n.data.decided_by && n.data.decided_by !== 'score' ? ` (${this.t(`modes.duels.decided.${String(n.data.decided_by)}` as MessageKey)})` : ''),
        });
      case 'tournament_match':
        return this.t('social.notif.tournament_match', {
          name,
          tournament: escapeHtml(bilingual(n.data.name as { fr: string; en: string }, this.deps.i18n.locale) ?? ''),
        });
      case 'league_changed':
        return this.t('social.notif.league_changed', {
          n: String(n.data.season),
          movement: this.t(`compet.move.${String(n.data.movement)}` as MessageKey),
          league: this.t(`compet.league.${String(n.data.to)}` as MessageKey),
        });
      case 'title_earned':
        return this.t('social.notif.title_earned', { name: escapeHtml(bilingual(n.data.name as { fr: string; en: string }, this.deps.i18n.locale) ?? '') });
      default:
        return this.t(`social.notif.${n.kind}` as MessageKey, { name });
    }
  }

  private notificationsHtml() {
    return `<section class="card eco-card" aria-labelledby="soc-notifs"><h2 id="soc-notifs">${this.t('social.tab.notifications')}</h2>
      ${this.state(this.notifs, (l) => {
        if (!l.items.length) return `<p class="hint">${this.t('social.noNotifications')}</p>`;
        return `${l.unread ? `<p><button type="button" class="secondary" id="soc-read-all">${this.t('social.markAllRead')}</button></p>` : ''}
          <ul class="duels">${l.items
            .map(
              (n) => `<li class="duel notif ${n.read ? '' : 'unread'}"><button type="button" class="link" data-notif="${n.id}">${n.read ? '' : '● '}${this.notificationText(n)}</button>
                <p class="hint">${new Date(n.created_at).toLocaleString(this.deps.i18n.locale)}</p></li>`,
            )
            .join('')}</ul>`;
      })}</section>`;
  }

  private reportHtml() {
    const r = this.report!;
    return `<section class="card eco-card" aria-labelledby="soc-report"><h2 id="soc-report">${this.t('social.reportTitle', { name: escapeHtml(r.label) })}</h2>
      <form id="soc-report-form"><label>${this.t('social.reason')}<select name="reason">${REPORT_REASONS.map((x) => `<option value="${x}">${this.t(`social.reason.${x}`)}</option>`).join('')}</select></label>
        <label>${this.t('social.details')}<textarea name="details" maxlength="500" rows="2"></textarea></label>
        <p class="hint">${this.t('social.reportHint')}</p>
        <button type="submit" class="primary">${this.t('social.sendReport')}</button>
        <button type="button" class="secondary" id="soc-report-cancel">${this.t('social.cancel')}</button></form></section>`;
  }

  render(root: HTMLElement) {
    const tabs: [SocialTab, MessageKey][] = [
      ['players', 'social.tab.players'],
      ['notifications', 'social.tab.notifications'],
    ];
    const detail = this.report ? this.reportHtml() : this.profile ? this.profileHtml() : null;
    const body = detail ?? (this.tab === 'players' ? this.playersHtml() : this.notificationsHtml());
    root.innerHTML = `${headerHtml(this.deps.i18n, this.deps.mode)}
      <main class="economy modes social">
        <button type="button" class="link" id="soc-back">${this.t(detail && !this.report ? 'social.backToList' : 'modes.back')}</button>
        <div class="eco-tabs" role="tablist">${tabs
          .map(([k, label]) => `<button type="button" role="tab" data-tab="${k}" aria-selected="${k === this.tab}" class="${k === this.tab ? 'primary' : 'secondary'}">${this.t(label)}</button>`)
          .join('')}</div>
        ${detail ? '' : `<p><button type="button" class="link" id="soc-propose">${this.t('social.propose')}</button></p>`}
        ${this.notice ? `<p class="${this.notice.ok ? 'notice' : 'form-error'}" role="${this.notice.ok ? 'status' : 'alert'}">${this.t(this.notice.key, this.notice.params)}</p>` : ''}
        ${body}
      </main>`;
    bindHeader(root, this.deps.onLocaleChange);
    const on = (sel: string, fn: (el: HTMLElement) => void) => root.querySelectorAll<HTMLElement>(sel).forEach((b) => b.addEventListener('click', () => fn(b)));
    root.querySelector('#soc-back')?.addEventListener('click', () => (this.report ? ((this.report = null), this.deps.rerender()) : detail ? this.closeDetail() : this.deps.onBack()));
    on('[data-tab]', (b) => this.setTab(b.dataset.tab as SocialTab));
    on('[data-profile]', (b) => this.openProfile(b.dataset.profile!));
    on('[data-block]', (b) => void this.confirmed('block', b.dataset.block!));
    on('[data-unblock]', (b) => void this.unblock(b.dataset.unblock!));
    on('[data-challenge]', (b) => this.deps.onChallenge(b.dataset.challenge!));
    on('[data-report-player]', (b) => this.startReport('player', b.dataset.reportPlayer!, b.dataset.reportPlayer!));
    on('[data-notif]', (b) => {
      const l = this.notifs;
      const n = l !== 'loading' && !isErr(l) ? l.items.find((x) => x.id === b.dataset.notif) : undefined;
      if (n) void this.openNotification(n);
    });
    root.querySelector('#soc-propose')?.addEventListener('click', () => this.deps.onPropose());
    root.querySelector('#soc-read-all')?.addEventListener('click', () => void this.markAllRead());
    root.querySelector('#soc-report-cancel')?.addEventListener('click', () => ((this.report = null), this.deps.rerender()));
    root.querySelector<HTMLFormElement>('#soc-search-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      void this.search((e.target as HTMLFormElement).querySelector<HTMLInputElement>('input[name=q]')!.value);
    });
    root.querySelector<HTMLFormElement>('#soc-report-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const f = e.target as HTMLFormElement;
      void this.submitReport(f.querySelector<HTMLSelectElement>('select[name=reason]')!.value as ReportReason, f.querySelector<HTMLTextAreaElement>('textarea[name=details]')!.value);
    });
  }
}
