import {
  TRANSACTION_REASONS,
  bilingual,
  quizErrorCode,
  type BackendMode,
  type LevelsOverview,
  type Locale,
  type PlayerBadge,
  type PlayerProgression,
  type PublicProfile,
  type QuizError,
  type Transaction,
} from '@jcc/shared';
import type { EconomyApi } from '../game/economy';
import type { PlayerProfile } from '../account/types';
import type { I18n, MessageKey } from '../i18n';
import type { QuizApi } from '../quiz/quizApi';
import { bindHeader, escapeHtml, headerHtml, regionKey } from './chrome';
import { initials } from './home';
import { badgeIcon, icon } from './icons';

export interface PlayerDeps {
  i18n: I18n;
  mode: BackendMode;
  quiz: QuizApi;
  profile: PlayerProfile;
  /** Statistiques essentielles (profil public du joueur lui-même). Absent : non affichées. */
  stats?: () => Promise<PublicProfile>;
  /** Badges, trophées et historique des gains d'XP (serveur). Absent : sections masquées. */
  economy?: Pick<EconomyApi, 'history' | 'badges'>;
  onLocaleChange: (l: Locale) => void;
  onBack: () => void;
  rerender: () => void;
}

type Loaded<T> = T | 'loading' | { error: QuizError };

/**
 * Profil SIMPLE du joueur : pseudonyme (initiales), région, niveau, XP, statistiques
 * essentielles, destinations terminées. Aucun avatar ni personnalisation. Puis les niveaux (jusqu'à 50) avec leurs seuils, titres et
 * récompenses. Tout vient du serveur ; un barème non défini (§21) s'affiche « à définir ».
 */
export class PlayerScreen {
  private progress: Loaded<PlayerProgression> = 'loading';
  private levels: Loaded<LevelsOverview> = 'loading';
  private stats: Loaded<PublicProfile> | null = null;
  private badges: Loaded<PlayerBadge[]> | null = null;
  private xpHistory: Loaded<Transaction[]> | null = null;

  constructor(private readonly deps: PlayerDeps) {}

  private async get<T>(fn: () => Promise<T>): Promise<Loaded<T>> {
    try {
      return await fn();
    } catch (e) {
      return { error: quizErrorCode(e) };
    }
  }

  async load() {
    const q = this.deps.quiz;
    const stats = this.deps.stats;
    const eco = this.deps.economy;
    [this.progress, this.levels, this.stats, this.badges, this.xpHistory] = await Promise.all([
      this.get(() => q.progression()),
      this.get(() => q.levels()),
      stats ? this.get(stats) : Promise.resolve(null),
      eco ? this.get(() => eco.badges()) : Promise.resolve(null),
      eco ? this.get(() => eco.history('xp', 10, 0)) : Promise.resolve(null),
    ]);
    this.deps.rerender();
  }

  private state<T>(v: Loaded<T>, body: (v: T) => string) {
    const { i18n } = this.deps;
    if (v === 'loading') return `<p role="status">${i18n.t('common.loading')}</p>`;
    if (typeof v === 'object' && v !== null && 'error' in v && Object.keys(v).length === 1)
      return `<p class="form-error" role="alert">${i18n.t(`quiz.error.${(v as { error: QuizError }).error}` as MessageKey)}</p>`;
    return body(v as T);
  }

  private rewardText(r: { coins: number; items: Record<string, number> } | null) {
    const { i18n } = this.deps;
    if (!r) return '—';
    const parts: string[] = [];
    if (r.coins) parts.push(i18n.t('eco.reward.coins', { n: r.coins }));
    for (const [k, n] of Object.entries(r.items)) {
      const name = k === 'fifty_fifty' || k === 'hint' ? i18n.t(`item.${k}`) : escapeHtml(k);
      parts.push(i18n.t('eco.reward.item', { n, name }));
    }
    return parts.join(', ');
  }

  private summaryHtml() {
    const { i18n, profile } = this.deps;
    const st = this.stats && this.stats !== 'loading' && !('error' in this.stats && Object.keys(this.stats).length === 1) ? (this.stats as PublicProfile) : null;
    const statsHtml = st
      ? `<dl class="stats player-stats">
          <div class="stat"><dt>${i18n.t('social.answers')}</dt><dd>${st.stats.correct}/${st.stats.answered}</dd></div>
          <div class="stat"><dt>${i18n.t('social.duelsWon')}</dt><dd>${st.duels_won}</dd></div>
          <div class="stat"><dt>${i18n.t('social.hallOfFame')}</dt><dd>${st.hall_of_fame}</dd></div></dl>`
      : '';
    return `<section class="card eco-card" aria-labelledby="player-me"><h2 id="player-me"><span class="initials" aria-hidden="true">${escapeHtml(initials(profile.pseudonym))}</span>${escapeHtml(profile.pseudonym)}</h2>
      <p class="hint">${i18n.t(regionKey(profile.regionCode))}</p>
      ${this.state(this.progress, (p) => {
        const title = p.title ? bilingual(p.title, i18n.locale) : null;
        if (p.level === null)
          return `<p>${i18n.t('player.levelsPending')}</p><p>${i18n.t('player.xp', { xp: p.xp })}</p>`;
        const start = p.level_xp_start ?? 0;
        const next = p.next_level_xp;
        const bar =
          next !== null
            ? `<progress max="${next - start}" value="${p.xp - start}" aria-label="${i18n.t('player.toNext', { xp: next - p.xp, level: p.level + 1 })}"></progress>
               <p class="hint">${i18n.t('player.toNext', { xp: next - p.xp, level: p.level + 1 })}</p>`
            : `<p class="success">${i18n.t('player.maxLevel')}</p>`;
        return `<p class="player-level"><strong>${i18n.t('player.level', { level: p.level, max: p.max_level ?? p.level })}</strong>
            ${title ? `<span class="pill">${escapeHtml(title)}</span>` : `<span class="hint">${i18n.t('player.noTitle')}</span>`}</p>
          <p>${i18n.t('player.xp', { xp: p.xp })}</p>${bar}
          <dl class="stats"><div class="stat"><dt>${icon('piece')}${i18n.t('home.coins')}</dt><dd>${p.coins}</dd></div>
            <div class="stat"><dt>${i18n.t('player.destinations')}</dt><dd>${p.completed_destinations}</dd></div></dl>`;
      })}${statsHtml}</section>`;
  }

  private levelsHtml() {
    const { i18n } = this.deps;
    return `<section class="card eco-card" aria-labelledby="player-levels"><h2 id="player-levels">${i18n.t('player.levels')}</h2>
      ${this.state(this.levels, (o) => {
        if (!o.defined) return `<p class="hint">${i18n.t('player.levelsPending')}</p>`;
        return `<table class="levels"><thead><tr><th>${i18n.t('player.col.level')}</th><th>${i18n.t('player.col.xp')}</th><th>${i18n.t('player.col.title')}</th><th>${i18n.t('player.col.reward')}</th></tr></thead>
          <tbody>${o.levels
            .map(
              (l) => `<tr data-level="${l.level}" class="${l.level === o.level ? 'current' : l.reached ? 'reached' : ''}">
                <td>${l.level}${l.level === o.level ? ` <span class="pill">${i18n.t('player.current')}</span>` : ''}</td><td>${l.xp}</td>
                <td>${l.title ? escapeHtml(bilingual(l.title, i18n.locale) ?? '') : '—'}</td>
                <td>${this.rewardText(l.reward)}${l.reward && l.granted ? ` <span class="success">✓ ${i18n.t('player.granted')}</span>` : ''}</td></tr>`,
            )
            .join('')}</tbody></table>`;
      })}</section>`;
  }

  private badgesHtml() {
    const { i18n } = this.deps;
    if (!this.badges) return '';
    return `<section class="card eco-card" aria-labelledby="player-badges"><h2 id="player-badges">${i18n.t('player.badges')}</h2>
      ${this.state(this.badges, (list) =>
        list.length
          ? `<ul class="badge-grid">${list
              .map((b) => {
                const name = escapeHtml(bilingual(b.name, i18n.locale) ?? b.key);
                const desc = bilingual(b.description, i18n.locale);
                return `<li class="badge-item ${b.earned_at ? 'earned' : 'locked'}" data-badge="${escapeHtml(b.key)}" data-rarity="${escapeHtml(b.rarity)}">
                  ${badgeIcon(b.key, b.kind, b.rarity, 'ico-badge')}<span class="pill">${i18n.t(b.kind === 'trophy' ? 'player.trophy' : 'player.badge')}</span>
                  <strong>${name}</strong>${desc ? `<span class="hint">${escapeHtml(desc)}</span>` : ''}
                  <span class="hint">${b.earned_at ? i18n.t('player.earnedOn', { date: new Date(b.earned_at).toLocaleDateString(i18n.locale) }) : i18n.t('player.notEarned')}</span></li>`;
              })
              .join('')}</ul>`
          : `<p class="hint">${i18n.t('player.badgesNone')}</p>`,
      )}</section>`;
  }

  private xpHistoryHtml() {
    const { i18n } = this.deps;
    if (!this.xpHistory) return '';
    const reason = (r: string) => ((TRANSACTION_REASONS as readonly string[]).includes(r) ? i18n.t(`eco.reason.${r}` as MessageKey) : i18n.t('eco.reason.other'));
    return `<section class="card eco-card" aria-labelledby="player-xp"><h2 id="player-xp">${i18n.t('player.xpHistory')}</h2>
      ${this.state(this.xpHistory, (h) =>
        h.length
          ? `<table class="history"><tbody>${h
              .map(
                (x) => `<tr><td>${escapeHtml(new Date(x.created_at).toLocaleString(i18n.locale, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }))}</td>
                  <td>${reason(x.reason)}</td><td class="success">+${i18n.t('eco.reward.xp', { n: x.amount })}</td></tr>`,
              )
              .join('')}</tbody></table>`
          : `<p class="hint">${i18n.t('player.xpHistoryEmpty')}</p>`,
      )}</section>`;
  }

  render(root: HTMLElement) {
    const { i18n } = this.deps;
    root.innerHTML = `${headerHtml(i18n, this.deps.mode)}
      <main class="economy player">
        <button type="button" class="link" id="player-back">${i18n.t('modes.back')}</button>
        ${this.summaryHtml()}
        ${this.badgesHtml()}
        ${this.xpHistoryHtml()}
        ${this.levelsHtml()}
      </main>`;
    bindHeader(root, this.deps.onLocaleChange);
    root.querySelector('#player-back')?.addEventListener('click', () => this.deps.onBack());
  }
}
