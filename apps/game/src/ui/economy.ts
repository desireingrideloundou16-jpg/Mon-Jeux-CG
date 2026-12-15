import {
  AGE_BANDS,
  TRANSACTION_REASONS,
  bilingual,
  economyErrorCode,
  type AdPlatformStatus,
  type AgeBand,
  type BackendMode,
  type DailyStatus,
  type EconomyError,
  type HistoryKind,
  type InventoryItem,
  type MissionHistoryEntry,
  type PublicReward,
  type Locale,
  type MissionsStatus,
  type Reward,
  type RewardedPlacement,
  type ShopCatalog,
  type Transaction,
} from '@jcc/shared';
import type { EconomyApi } from '../game/economy';
import type { AdService } from '../ads';
import { feedback } from '../feedback';
import type { I18n, MessageKey } from '../i18n';
import { bindHeader, escapeHtml, headerHtml } from './chrome';
import { icon } from './icons';

export type EconomyTab = 'rewards' | 'shop' | 'history';

export interface EconomyDeps {
  i18n: I18n;
  mode: BackendMode;
  economy: EconomyApi;
  /**
   * Vidéos récompensées (vie, Quiz Coins, aides) : service publicitaire de l'appareil, null
   * tant qu'il n'est pas prêt (section « indisponible »). Absent : section masquée.
   */
  ads?: AdService | null;
  onLocaleChange: (l: Locale) => void;
  onBack: () => void;
  /** Solde, vies ou XP modifiés : l'accueil relira les valeurs serveur. */
  onChanged: () => void;
  rerender: () => void;
  /** Injectable pour les tests. */
  newRequestId?: () => string;
}

type Loaded<T> = T | 'loading' | { error: EconomyError };
const PAGE = 20;

/**
 * Récompenses quotidiennes, missions, boutique, inventaire et historique (migration 0012).
 * Tout vient du serveur : l'écran n'affiche aucune valeur par défaut. Un barème non défini
 * (§21) s'affiche comme « à définir », jamais comme une valeur inventée.
 */
export class EconomyScreen {
  tab: EconomyTab;
  private daily: Loaded<DailyStatus> = 'loading';
  private missions: Loaded<MissionsStatus> = 'loading';
  private shop: Loaded<ShopCatalog> = 'loading';
  private inventory: Loaded<InventoryItem[]> = 'loading';
  private history: Loaded<Transaction[]> = 'loading';
  private historyKind: HistoryKind | null = null;
  private missionsDone: Loaded<MissionHistoryEntry[]> = 'loading';
  private ads: Loaded<AdPlatformStatus | null> = 'loading';
  private historyDone = false;
  private busy = false;
  private notice: { ok: boolean; key: MessageKey } | null = null;

  constructor(
    private readonly deps: EconomyDeps,
    tab: EconomyTab = 'rewards',
  ) {
    this.tab = tab;
  }

  private async get<T>(fn: () => Promise<T>): Promise<Loaded<T>> {
    try {
      return await fn();
    } catch (e) {
      return { error: economyErrorCode(e) };
    }
  }

  async load() {
    const e = this.deps.economy;
    if (this.tab === 'rewards') {
      [this.daily, this.missions, this.inventory, this.missionsDone] = await Promise.all([
        this.get(() => e.daily()),
        this.get(() => e.missions()),
        this.get(() => e.inventory()),
        this.get(() => e.missionsHistory(10)),
      ]);
    } else if (this.tab === 'shop') {
      const ads = this.deps.ads;
      [this.shop, this.inventory, this.ads] = await Promise.all([
        this.get(() => e.shop()),
        this.get(() => e.inventory()),
        this.get(async () => (ads ? ads.status(true) : null)),
      ]);
    } else {
      [this.history, this.inventory] = await Promise.all([this.get(() => e.history(this.historyKind, PAGE, 0)), this.get(() => e.inventory())]);
      this.historyDone = Array.isArray(this.history) && this.history.length < PAGE;
    }
    this.deps.rerender();
  }

  /** Filtre de l'historique : XP, Quiz Coins, objets ou tout. */
  setHistoryKind(kind: HistoryKind | null) {
    if (kind === this.historyKind) return;
    this.historyKind = kind;
    this.history = 'loading';
    this.deps.rerender();
    void this.load();
  }

  setTab(tab: EconomyTab) {
    if (tab === this.tab) return;
    this.tab = tab;
    this.notice = null;
    this.deps.rerender();
    void this.load();
  }

  /** Action serveur : bouton désactivé pendant l'appel, message de résultat, rechargement. */
  private async act(fn: () => Promise<unknown>, okKey: MessageKey) {
    if (this.busy) return;
    this.busy = true;
    this.notice = null;
    this.deps.rerender();
    try {
      await fn();
      this.notice = { ok: true, key: okKey };
      if (okKey === 'eco.claimed') feedback.event('reward');
      this.deps.onChanged();
    } catch (e) {
      this.notice = { ok: false, key: `eco.error.${economyErrorCode(e)}` as MessageKey };
    }
    this.busy = false;
    await this.load();
  }

  claimDaily() {
    return this.act(() => this.deps.economy.claimDaily(), 'eco.claimed');
  }
  claimMission(id: string) {
    return this.act(() => this.deps.economy.claimMission(id), 'eco.claimed');
  }
  buy(item: string) {
    // Un identifiant par clic : une nouvelle tentative réseau du même clic ne débite pas deux fois.
    const requestId = (this.deps.newRequestId ?? (() => crypto.randomUUID()))();
    return this.act(() => this.deps.economy.buy(item, requestId), 'eco.shop.bought');
  }
  /**
   * Vidéo récompensée choisie par le joueur, récompense annoncée sur le bouton. Le crédit vient
   * UNIQUEMENT du serveur, après le rappel signé de la régie (AdService) ; une vidéo non
   * terminée ne déclenche aucune demande de récompense.
   */
  async watchAd(placement: RewardedPlacement, item: string | null = null) {
    const ads = this.deps.ads;
    if (!ads || this.busy) return;
    this.busy = true;
    this.notice = null;
    this.deps.rerender();
    const r = await ads.watchRewarded(placement, item);
    this.busy = false;
    if (r.kind === 'rewarded') {
      this.notice = { ok: true, key: 'ads.done' };
      feedback.event('reward');
      this.deps.onChanged();
    } else if (r.kind === 'not_completed') this.notice = { ok: false, key: 'ads.notCompleted' };
    else if (r.kind === 'not_verified') this.notice = { ok: false, key: 'eco.error.ad_not_verified' };
    else if (r.kind === 'unavailable') this.notice = { ok: false, key: 'ads.unavailable' };
    else this.notice = { ok: false, key: `eco.error.${r.code}` as MessageKey };
    await this.load();
  }

  /** Écran d'âge neutre (audience mixte) : aucune tranche présélectionnée ni suggérée. */
  async declareAge(band: AgeBand) {
    const ads = this.deps.ads;
    if (!ads || this.busy || !(AGE_BANDS as readonly string[]).includes(band)) return;
    this.busy = true;
    this.notice = null;
    this.deps.rerender();
    try {
      await ads.declareAge(band);
    } catch (e) {
      this.notice = { ok: false, key: `eco.error.${economyErrorCode(e)}` as MessageKey };
    }
    this.busy = false;
    await this.load();
  }

  private adButton(id: string, label: string, used: number, cap: number | null, extra = '', disabled = false) {
    const { i18n } = this.deps;
    const off = this.busy || disabled || cap === null || used >= cap;
    return `<li class="ad-offer"><button type="button" class="secondary" ${id} ${extra} ${off ? 'disabled' : ''}>${label}</button>
      <span class="hint">${i18n.t('ads.used', { used, cap: cap ?? 0 })}</span></li>`;
  }

  private adsHtml() {
    const { i18n } = this.deps;
    const ads = this.deps.ads;
    if (ads === undefined) return '';
    return `<section class="card eco-card" aria-labelledby="eco-ads"><h2 id="eco-ads">${i18n.t('ads.title')}</h2>
      ${this.state(this.ads, (a) => {
        if (!ads || !a || !a.enabled) return `<p class="hint">${i18n.t('ads.disabled')}</p>`;
        if (a.treatment.age_gate_required) {
          return `<form id="eco-age" class="ad-age">
            <label for="eco-age-band">${i18n.t('ads.age.question')}</label>
            <select id="eco-age-band" required><option value="" selected>${i18n.t('ads.age.choose')}</option>
              ${AGE_BANDS.map((b) => `<option value="${b}">${i18n.t(`ads.age.${b}` as MessageKey)}</option>`).join('')}</select>
            <p class="hint">${i18n.t('ads.age.why')}</p>
            <button type="submit" class="secondary" ${this.busy ? 'disabled' : ''}>${i18n.t('ads.age.submit')}</button></form>`;
        }
        if (!ads.provider.id || ads.provider.id !== a.provider) return `<p class="hint">${i18n.t('ads.noProvider')}</p>`;
        const offers: string[] = [];
        const life = a.placements.rewarded_life;
        if (life?.enabled) {
          const full = a.lives.current >= a.lives.max;
          offers.push(this.adButton('data-ad-watch="rewarded_life"', i18n.t('ads.offer.life'), life.used_today, life.daily_cap, '', full));
          if (full) offers.push(`<li class="hint">${i18n.t('eco.error.lives_full')}</li>`);
        }
        const coins = a.placements.rewarded_coins;
        if (coins?.enabled && coins.reward && 'coins' in coins.reward) {
          offers.push(this.adButton('data-ad-watch="rewarded_coins"', i18n.t('ads.offer.coins', { n: coins.reward.coins }), coins.used_today, coins.daily_cap));
        }
        const aid = a.placements.rewarded_aid;
        if (aid?.enabled && aid.reward && 'items' in aid.reward) {
          for (const k of aid.reward.items) {
            offers.push(this.adButton('data-ad-watch="rewarded_aid"', i18n.t('ads.offer.item', { name: this.itemName(k) }), aid.used_today, aid.daily_cap, `data-ad-item="${escapeHtml(k)}"`));
          }
        }
        if (!offers.length) return `<p class="hint">${i18n.t('ads.noOffer')}</p>`;
        return `<p>${i18n.t('ads.info')}</p><ul class="ad-offers">${offers.join('')}</ul>`;
      })}</section>`;
  }

  async more() {
    if (!Array.isArray(this.history) || this.busy) return;
    const next = await this.get(() => this.deps.economy.history(this.historyKind, PAGE, (this.history as Transaction[]).length));
    if (Array.isArray(next)) {
      this.history = [...this.history, ...next];
      this.historyDone = next.length < PAGE;
    }
    this.deps.rerender();
  }

  // --- Rendu ----------------------------------------------------------------------------------
  private itemName(key: string) {
    const { i18n } = this.deps;
    const inv = Array.isArray(this.inventory) ? this.inventory.find((i) => i.item_key === key) : undefined;
    const name = inv ? bilingual(inv.name, i18n.locale) : null;
    if (name) return escapeHtml(name);
    return key === 'fifty_fifty' || key === 'hint' ? i18n.t(`item.${key}`) : escapeHtml(key);
  }

  rewardText(r: Reward | null | undefined) {
    const { i18n } = this.deps;
    const parts: string[] = [];
    if (r?.coins) parts.push(i18n.t('eco.reward.coins', { n: r.coins }));
    if (r?.xp) parts.push(i18n.t('eco.reward.xp', { n: r.xp }));
    for (const [k, n] of Object.entries(r?.items ?? {})) if (n > 0) parts.push(i18n.t('eco.reward.item', { n, name: this.itemName(k) }));
    return parts.length ? parts.join(', ') : i18n.t('eco.reward.none');
  }

  /** Récompense du calendrier ou d'un palier : XP, Quiz Coins, aides, cartes, badge ou trophée. */
  publicRewardText(r: PublicReward | null | undefined) {
    const { i18n } = this.deps;
    if (!r) return i18n.t('eco.reward.none');
    const parts: string[] = [];
    const base = this.rewardText(r);
    if (base !== i18n.t('eco.reward.none')) parts.push(base);
    for (const c of r.cards) parts.push(i18n.t('eco.reward.card', { name: escapeHtml(bilingual(c.name, i18n.locale) ?? c.key) }));
    if (r.badge) parts.push(i18n.t(r.badge.kind === 'trophy' ? 'eco.reward.trophy' : 'eco.reward.badge', { name: escapeHtml(bilingual(r.badge.name, i18n.locale) ?? r.badge.key) }));
    return parts.length ? parts.join(', ') : i18n.t('eco.reward.none');
  }

  private when(iso: string, withDay = false) {
    const d = new Date(iso);
    const l = this.deps.i18n.locale;
    return withDay
      ? d.toLocaleString(l, { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })
      : d.toLocaleString(l, { hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'short' });
  }

  private state<T>(v: Loaded<T>, body: (v: T) => string) {
    const { i18n } = this.deps;
    if (v === 'loading') return `<p role="status">${i18n.t('common.loading')}</p>`;
    if (typeof v === 'object' && v !== null && 'error' in (v as object) && !Array.isArray(v)) {
      const err = (v as { error: EconomyError }).error;
      return `<p class="form-error" role="alert">${i18n.t(`eco.error.${err}` as MessageKey)}</p>`;
    }
    return body(v as T);
  }

  private dailyHtml() {
    const { i18n } = this.deps;
    return `<section class="card eco-card" aria-labelledby="eco-daily"><h2 id="eco-daily">${i18n.t('eco.daily.title')}</h2>
      ${this.state(this.daily, (d) => {
        if (!d.enabled) return `<p class="hint">${i18n.t('eco.daily.disabled')}</p>`;
        const days = d.calendar
          .map(
            (c) => `<li class="cal-day ${c.state}" data-day="${c.day}" ${c.state === 'today' ? 'aria-current="date"' : ''}>
              <span class="cal-num">${i18n.t('eco.daily.dayN', { n: c.day })}</span>
              <span class="cal-reward">${this.publicRewardText(c.reward)}</span>
              <span class="cal-state">${i18n.t(`eco.daily.state.${c.state}` as MessageKey)}</span></li>`,
          )
          .join('');
        const miles = d.milestones.length
          ? `<h3>${i18n.t('eco.streak.title')}</h3><ul class="milestones">${d.milestones
              .map(
                (m) => `<li class="${m.reached ? 'reached' : ''}" data-milestone="${m.day}"><strong>${i18n.t('eco.streak.day', { n: m.day })}</strong> · ${this.publicRewardText(m.reward)}
                  ${m.reached ? ` <span class="success">✓ ${i18n.t('eco.streak.reached')}</span>` : ''}</li>`,
              )
              .join('')}</ul>`
          : `<p class="hint">${i18n.t('eco.streak.pending')}</p>`;
        return `<p><strong>${icon('serie', 'ico-lg')}${i18n.t('eco.daily.streak', { n: d.streak })}</strong> · ${i18n.t('eco.daily.best', { n: Math.max(d.best_streak, d.streak) })}</p>
          <p class="hint">${i18n.t(d.after_last === 'restart' ? 'eco.daily.cycleRestart' : 'eco.daily.cycleRepeat', { n: d.cycle_length })}</p>
          <ol class="calendar">${days}</ol>
          <p>${i18n.t('eco.daily.today', { reward: this.publicRewardText(d.calendar.find((c) => c.day === d.cycle_day)?.reward ?? null) })}</p>
          ${
            d.claimed_today
              ? `<p class="success">${i18n.t('eco.daily.claimed', { time: this.when(d.next_reset_at) })}</p>`
              : `<button type="button" class="primary" id="eco-claim-daily" ${this.busy ? 'disabled' : ''}>${i18n.t('eco.daily.claim')}</button>`
          }
          ${miles}`;
      })}</section>`;
  }

  private missionsHtml() {
    const { i18n } = this.deps;
    const l = i18n.locale;
    return `<section class="card eco-card" aria-labelledby="eco-missions"><h2 id="eco-missions">${i18n.t('eco.missions.title')}</h2>
      ${this.state(this.missions, (m) => {
        if (!m.enabled) return `<p class="hint">${i18n.t('eco.missions.disabled')}</p>`;
        if (!m.missions.length) return `<p class="hint">${i18n.t('eco.missions.none')}</p>`;
        return `<ul class="missions">${m.missions
          .map((x) => {
            const title = escapeHtml(bilingual(x.title, l) ?? '');
            const done = x.progress >= x.target;
            const action = x.claimed
              ? `<span class="success">${i18n.t('eco.missions.claimed')}</span>`
              : done
                ? `<button type="button" class="primary" data-mission="${escapeHtml(x.id)}" aria-label="${i18n.t('eco.missions.claimFor', { title })}" ${this.busy ? 'disabled' : ''}>${i18n.t('eco.missions.claim')}</button>`
                : '';
            return `<li class="mission" data-period="${x.period}">
              <p><span class="pill">${i18n.t(x.period === 'daily' ? 'eco.missions.daily' : 'eco.missions.weekly')}</span> <strong>${title}</strong></p>
              <progress max="${x.target}" value="${x.progress}" aria-label="${i18n.t('eco.missions.progress', { progress: x.progress, target: x.target })}"></progress>
              <p class="hint">${i18n.t('eco.missions.progress', { progress: x.progress, target: x.target })} · ${i18n.t('eco.missions.reward', { reward: this.rewardText(x.reward) })}</p>
              <p class="hint">${i18n.t('eco.missions.resets', { date: this.when(x.resets_at, true) })}</p>
              ${action}</li>`;
          })
          .join('')}</ul>`;
      })}</section>`;
  }

  private missionsDoneHtml() {
    const { i18n } = this.deps;
    return `<section class="card eco-card" aria-labelledby="eco-missions-done"><h2 id="eco-missions-done">${i18n.t('eco.missions.history')}</h2>
      ${this.state(this.missionsDone, (h) =>
        h.length
          ? `<ul class="missions-done">${h
              .map(
                (x) => `<li><span class="pill">${i18n.t(x.period === 'daily' ? 'eco.missions.daily' : 'eco.missions.weekly')}</span>
                  <strong>${escapeHtml(bilingual(x.title, i18n.locale) ?? '')}</strong>
                  <span class="hint">${escapeHtml(this.when(x.claimed_at))} · ${this.rewardText(x.reward)}</span></li>`,
              )
              .join('')}</ul>`
          : `<p class="hint">${i18n.t('eco.missions.historyEmpty')}</p>`,
      )}</section>`;
  }

  private inventoryHtml() {
    const { i18n } = this.deps;
    return `<section class="card eco-card" aria-labelledby="eco-inv"><h2 id="eco-inv">${i18n.t('eco.shop.inventory')}</h2>
      ${this.state(this.inventory, (inv) => `<dl class="stats inventory">${inv
        .map((i) => `<div class="stat" data-item="${escapeHtml(i.item_key)}"><dt>${this.itemName(i.item_key)}</dt><dd>${i.quantity}</dd></div>`)
        .join('')}</dl>`)}</section>`;
  }

  private shopHtml() {
    const { i18n } = this.deps;
    return `<section class="card eco-card" aria-labelledby="eco-shop"><h2 id="eco-shop">${i18n.t('eco.shop.catalog')}</h2>
      ${this.state(this.shop, (s) => {
        const rows: { key: string; name: string; price: number }[] = s.items.map((i) => ({ key: i.item_key, name: this.itemName(i.item_key), price: i.price_coins }));
        if (s.life_price_coins) rows.unshift({ key: 'life', name: i18n.t('eco.shop.life'), price: s.life_price_coins });
        const balance = `<p><strong>${icon('pieces-tas', 'ico-lg')}${i18n.t('eco.shop.balance', { coins: s.coins })}</strong></p>`;
        if (!rows.length) return `${balance}<p class="hint">${i18n.t('eco.shop.nothing')}</p>`;
        return `${balance}<ul class="shop">${rows
          .map(
            (r) => `<li><span>${r.key === 'life' ? icon('vie') : ''}${r.name}</span> <span class="pill">${icon('piece')}${i18n.t('eco.shop.price', { price: r.price })}</span>
              <button type="button" class="secondary" data-buy="${escapeHtml(r.key)}" aria-label="${i18n.t('eco.shop.buyItem', { name: r.name })}"
                ${this.busy || s.coins < r.price ? 'disabled' : ''}>${i18n.t('eco.shop.buy')}</button></li>`,
          )
          .join('')}</ul>`;
      })}</section>`;
  }

  private historyHtml() {
    const { i18n } = this.deps;
    const filters: [HistoryKind | null, MessageKey][] = [
      [null, 'eco.history.all'],
      ['xp', 'eco.history.xp'],
      ['coins', 'eco.history.coins'],
      ['item', 'eco.history.items'],
    ];
    return `<section class="card eco-card" aria-labelledby="eco-hist"><h2 id="eco-hist">${i18n.t('eco.tab.history')}</h2>
      <div class="history-filters" role="group" aria-label="${i18n.t('eco.history.filter')}">${filters
        .map(([k, l]) => `<button type="button" class="${k === this.historyKind ? 'primary' : 'secondary'}" data-history-kind="${k ?? ''}" aria-pressed="${k === this.historyKind}">${i18n.t(l)}</button>`)
        .join('')}</div>
      ${this.state(this.history, (h) => {
        if (!h.length) return `<p class="hint">${i18n.t('eco.history.empty')}</p>`;
        const reason = (r: string) =>
          (TRANSACTION_REASONS as readonly string[]).includes(r) ? i18n.t(`eco.reason.${r}` as MessageKey) : i18n.t('eco.reason.other');
        const amount = (x: Transaction) => {
          const sign = x.amount > 0 ? '+' : '−';
          const n = Math.abs(x.amount);
          if (x.kind === 'item') return `${sign}${i18n.t('eco.reward.item', { n, name: this.itemName(x.item_key ?? '') })}`;
          return `${sign}${i18n.t(x.kind === 'xp' ? 'eco.reward.xp' : 'eco.reward.coins', { n })}`;
        };
        return `<table class="history"><tbody>${h
          .map(
            (x) => `<tr><td>${escapeHtml(this.when(x.created_at))}</td><td>${reason(x.reason)}</td>
              <td class="${x.amount > 0 ? 'success' : 'failure'}">${amount(x)}</td></tr>`,
          )
          .join('')}</tbody></table>
          ${this.historyDone ? '' : `<button type="button" class="secondary" id="eco-more">${i18n.t('eco.history.more')}</button>`}`;
      })}</section>`;
  }

  render(root: HTMLElement) {
    const { i18n } = this.deps;
    const tabs: [EconomyTab, MessageKey][] = [
      ['rewards', 'eco.tab.rewards'],
      ['shop', 'eco.tab.shop'],
      ['history', 'eco.tab.history'],
    ];
    const body =
      this.tab === 'rewards'
        ? this.dailyHtml() + this.missionsHtml() + this.missionsDoneHtml()
        : this.tab === 'shop'
          ? this.shopHtml() + this.adsHtml() + this.inventoryHtml()
          : this.historyHtml();
    root.innerHTML = `${headerHtml(i18n, this.deps.mode)}
      <main class="economy">
        <button type="button" class="link" id="eco-back">${i18n.t('eco.back')}</button>
        <div class="eco-tabs" role="tablist">${tabs
          .map(([k, label]) => `<button type="button" role="tab" data-tab="${k}" aria-selected="${k === this.tab}" class="${k === this.tab ? 'primary' : 'secondary'}">${i18n.t(label)}</button>`)
          .join('')}</div>
        ${this.notice ? `<p class="${this.notice.ok ? 'notice' : 'form-error'}" role="${this.notice.ok ? 'status' : 'alert'}">${i18n.t(this.notice.key)}</p>` : ''}
        ${body}
      </main>`;
    bindHeader(root, this.deps.onLocaleChange);
    root.querySelector('#eco-back')?.addEventListener('click', () => this.deps.onBack());
    root.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((b) => b.addEventListener('click', () => this.setTab(b.dataset.tab as EconomyTab)));
    root.querySelector('#eco-claim-daily')?.addEventListener('click', () => void this.claimDaily());
    root.querySelectorAll<HTMLButtonElement>('[data-mission]').forEach((b) => b.addEventListener('click', () => void this.claimMission(b.dataset.mission!)));
    root.querySelectorAll<HTMLButtonElement>('[data-buy]').forEach((b) => b.addEventListener('click', () => void this.buy(b.dataset.buy!)));
    root.querySelector('#eco-more')?.addEventListener('click', () => void this.more());
    root.querySelectorAll<HTMLButtonElement>('[data-history-kind]').forEach((b) =>
      b.addEventListener('click', () => this.setHistoryKind((b.dataset.historyKind || null) as HistoryKind | null)),
    );
    root.querySelectorAll<HTMLButtonElement>('[data-ad-watch]').forEach((b) =>
      b.addEventListener('click', () => void this.watchAd(b.dataset.adWatch as RewardedPlacement, b.dataset.adItem ?? null)),
    );
    root.querySelector<HTMLFormElement>('#eco-age')?.addEventListener('submit', (ev) => {
      ev.preventDefault();
      const band = root.querySelector<HTMLSelectElement>('#eco-age-band')?.value;
      if (band) void this.declareAge(band as AgeBand);
    });
  }
}
