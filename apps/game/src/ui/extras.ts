import {
  CARD_RARITIES,
  CARD_TYPES,
  bilingual,
  economyErrorCode,
  quizErrorCode,
  type AttemptSummary,
  type BackendMode,
  type CardRarity,
  type CardType,
  type CollectionCard,
  type CollectionView,
  type CollectiveChallenge,
  type CollectiveRanking,
  type EconomyError,
  type Locale,
  type MinigameEntry,
  type MinigameKey,
  type QuizError,
  type RegionCode,
  type StartResult,
} from '@jcc/shared';
import type { ExtrasApi } from '../game/extras';
import type { I18n, MessageKey } from '../i18n';
import { withNetworkRetry, type QuizApi } from '../quiz/quizApi';
import { bindHeader, escapeHtml, headerHtml, regionKey } from './chrome';
import { cardIcon } from './icons';

export type ExtrasTab = 'collections' | 'collective' | 'minigames';

export interface ExtrasDeps {
  i18n: I18n;
  mode: BackendMode;
  extras: ExtrasApi;
  quiz: QuizApi;
  onLocaleChange: (l: Locale) => void;
  onBack: () => void;
  /** Partie de mini-jeu créée (ou reprise) par le serveur : l'écran de quiz prend le relais. */
  onPlay: (start: Pick<StartResult, 'attempt' | 'resumed'>) => void;
  onResume: (attemptId: string) => void;
  /** Récompense obtenue : l'accueil relira XP, Quiz Coins et objets. */
  onChanged: () => void;
  rerender: () => void;
  /** Injectable pour les tests. */
  newRequestId?: () => string;
}

type Loaded<T> = T | 'loading' | { error: string };
type CardFilter = 'all' | 'owned' | 'unknown';

/** Récompense lisible (XP, Quiz Coins, aides) ; « aucune » si vide. */
export function rewardText(i18n: I18n, r: { xp?: number; coins?: number; items?: Record<string, number> } | null | undefined) {
  const parts: string[] = [];
  if (r?.xp) parts.push(i18n.t('eco.reward.xp', { n: r.xp }));
  if (r?.coins) parts.push(i18n.t('eco.reward.coins', { n: r.coins }));
  for (const [k, n] of Object.entries(r?.items ?? {}))
    if (n > 0) parts.push(i18n.t('eco.reward.item', { n, name: k === 'fifty_fifty' || k === 'hint' ? i18n.t(`item.${k}`) : escapeHtml(k) }));
  return parts.length ? parts.join(', ') : i18n.t('eco.reward.none');
}

const isError = (v: unknown): v is { error: string } => typeof v === 'object' && v !== null && 'error' in v && Object.keys(v).length === 1;

/**
 * Collections de cartes, défis collectifs et mini-jeux (migrations 0018 et 0019). Le serveur
 * calcule tout : cartes débloquées, progression, contributions, classements et récompenses
 * (chacune une seule fois). L'écran n'envoie que des intentions (réclamer, jouer).
 */
export class ExtrasScreen {
  tab: ExtrasTab;
  private collections: Loaded<CollectionView[]> = 'loading';
  private collective: Loaded<CollectiveChallenge[]> = 'loading';
  private minigames: Loaded<MinigameEntry[]> = 'loading';
  private rankings = new Map<string, Loaded<CollectiveRanking>>();
  private active: AttemptSummary | null = null;
  private busy = false;
  private notice: { ok: boolean; text: string } | null = null;
  private filter: CardFilter = 'all';
  private rarity: CardRarity | '' = '';
  private type: CardType | '' = '';

  constructor(
    private readonly deps: ExtrasDeps,
    tab: ExtrasTab = 'collections',
  ) {
    this.tab = tab;
  }

  private async get<T>(fn: () => Promise<T>, quiz = false): Promise<Loaded<T>> {
    try {
      return await fn();
    } catch (e) {
      return { error: quiz ? `quiz.error.${quizErrorCode(e)}` : `eco.error.${economyErrorCode(e)}` };
    }
  }

  async load() {
    const x = this.deps.extras;
    if (this.tab === 'collections') {
      this.collections = await this.get(() => x.collections());
      // Visuels des cartes débloquées : liens temporaires (compartiment privé, migration 0027).
      if (Array.isArray(this.collections)) {
        const paths = this.collections.flatMap((c) => c.cards.flatMap((k) => (k.unlocked && k.image_path ? [k.image_path] : [])));
        await x.prepareAssets(paths).catch(() => undefined);
      }
    }
    else if (this.tab === 'collective') this.collective = await this.get(() => x.collective());
    else {
      const [m, a] = await Promise.all([this.get(() => x.minigames(), true), this.deps.quiz.activeAttempt().catch(() => null)]);
      this.minigames = m;
      this.active = a;
    }
    this.deps.rerender();
  }

  setTab(tab: ExtrasTab) {
    if (tab === this.tab) return;
    this.tab = tab;
    this.notice = null;
    this.deps.rerender();
    void this.load();
  }

  private async act(fn: () => Promise<void>, ok: MessageKey, errPrefix: 'eco' | 'quiz' = 'eco') {
    if (this.busy) return;
    this.busy = true;
    this.notice = null;
    this.deps.rerender();
    try {
      await fn();
      this.notice = { ok: true, text: this.deps.i18n.t(ok) };
      this.deps.onChanged();
    } catch (e) {
      const code = errPrefix === 'eco' ? `eco.error.${economyErrorCode(e) as EconomyError}` : `quiz.error.${quizErrorCode(e) as QuizError}`;
      this.notice = { ok: false, text: this.deps.i18n.t(code as MessageKey) };
    }
    this.busy = false;
    await this.load();
  }

  claimCollection(key: string) {
    return this.act(() => this.deps.extras.claimCollection(key).then(() => undefined), 'col.claimedNow');
  }

  claimCollective(id: string) {
    return this.act(async () => {
      await this.deps.extras.claimCollective(id);
      if (this.rankings.has(id)) this.rankings.set(id, await this.get(() => this.deps.extras.ranking(id)));
    }, 'coll.claimedNow');
  }

  async toggleRanking(id: string) {
    if (this.rankings.has(id)) {
      this.rankings.delete(id);
      return this.deps.rerender();
    }
    this.rankings.set(id, 'loading');
    this.deps.rerender();
    this.rankings.set(id, await this.get(() => this.deps.extras.ranking(id)));
    this.deps.rerender();
  }

  /** Un identifiant de demande par clic : une répétition réseau reprend la même partie. */
  async playMinigame(key: MinigameKey) {
    if (this.busy) return;
    this.busy = true;
    this.notice = null;
    this.deps.rerender();
    const requestId = (this.deps.newRequestId ?? (() => crypto.randomUUID()))();
    try {
      const res = await withNetworkRetry(() => this.deps.extras.startMinigame(key, requestId));
      this.busy = false;
      this.deps.onPlay(res);
    } catch (e) {
      this.busy = false;
      this.notice = { ok: false, text: this.deps.i18n.t(`quiz.error.${quizErrorCode(e)}` as MessageKey) };
      await this.load();
    }
  }

  // --- Rendu ----------------------------------------------------------------------------------
  private state<T>(v: Loaded<T>, body: (v: T) => string) {
    const { i18n } = this.deps;
    if (v === 'loading') return `<p role="status">${i18n.t('common.loading')}</p>`;
    if (isError(v)) return `<p class="form-error" role="alert">${i18n.t(v.error as MessageKey)}</p>`;
    return body(v as T);
  }

  private reward(r: { xp: number; coins: number; items?: Record<string, number> }) {
    return rewardText(this.deps.i18n, r);
  }

  private date(iso: string) {
    return new Date(iso).toLocaleDateString(this.deps.i18n.locale, { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
  }

  private bar(n: number, total: number, label: string) {
    const pct = total > 0 ? Math.min(100, Math.round((100 * n) / total)) : 0;
    return `<div class="progress" role="progressbar" aria-label="${escapeHtml(label)}" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${Math.min(n, total)}">
      <div style="width:${pct}%"></div></div>`;
  }

  private unlockText(c: CollectionCard) {
    const { i18n } = this.deps;
    const name = escapeHtml(c.unlock_label ? (bilingual(c.unlock_label, i18n.locale) ?? c.unlock_ref ?? '') : (c.unlock_ref ?? ''));
    return i18n.t(`col.unlock.${c.unlock_kind}` as MessageKey, { n: c.unlock_count, name });
  }

  private cardHtml(c: CollectionCard) {
    const { i18n } = this.deps;
    const l = i18n.locale;
    const name = escapeHtml(bilingual(c.name, l) ?? c.key);
    const badges = `<span class="pill rarity rarity-${c.rarity}">${i18n.t(`col.rarity.${c.rarity}`)}</span>
      <span class="pill">${i18n.t(c.card_type ? (`col.type.${c.card_type}` as MessageKey) : 'col.type.none')}</span>`;
    const src = c.unlocked && c.image_path ? this.deps.extras.assetUrl(c.image_path) : null;
    const image = src
      ? `<img src="${escapeHtml(src)}" alt="${name}" loading="lazy" />`
      : `<div class="card-art ${c.unlocked ? '' : 'locked'}" aria-hidden="true">${cardIcon(c.rarity, c.unlocked)}</div>`;
    const meta = [
      c.category ? i18n.t('col.category', { name: escapeHtml(bilingual(c.category, l) ?? c.category.key) }) : '',
      c.region_code ? i18n.t('col.region', { name: i18n.t(regionKey(c.region_code as RegionCode)) }) : '',
    ].filter(Boolean);
    const info = c.unlocked
      ? c.description && bilingual(c.description, l)
        ? `<p>${escapeHtml(bilingual(c.description, l)!)}</p>`
        : ''
      : `<p class="hint">${i18n.t('col.noInfo')}</p>`;
    return `<li class="game-card ${c.unlocked ? 'owned' : 'unknown'}" data-card="${escapeHtml(c.key)}" data-rarity="${c.rarity}">
      ${image}
      <h4>${name}</h4>
      <p class="badges">${badges}<span class="pill ${c.unlocked ? 'success' : ''}">${i18n.t(c.unlocked ? 'col.unlocked' : 'col.locked')}</span></p>
      <details><summary>${i18n.t('col.details')}</summary>
        ${meta.length ? `<p class="hint">${meta.join(' · ')}</p>` : ''}
        ${info}
        <p class="hint">${i18n.t('col.howTo', { how: this.unlockText(c) })}</p>
        ${c.unlocked ? '' : `<p class="hint">${i18n.t('col.cardProgress', { n: c.progress, total: c.unlock_count })}</p>`}
      </details></li>`;
  }

  private collectionsHtml() {
    const { i18n } = this.deps;
    return this.state(this.collections, (list) => {
      if (!list.length) return `<section class="card eco-card"><p class="hint">${i18n.t('col.none')}</p></section>`;
      const filters = `<form class="card-filters" id="col-filters">
          <label>${i18n.t('col.filter.label')}<select name="filter">${(['all', 'owned', 'unknown'] as const)
            .map((f) => `<option value="${f}" ${f === this.filter ? 'selected' : ''}>${i18n.t(`col.filter.${f}`)}</option>`)
            .join('')}</select></label>
          <label>${i18n.t('col.filter.rarity')}<select name="rarity"><option value="">${i18n.t('col.filter.anyRarity')}</option>${CARD_RARITIES.map(
            (r) => `<option value="${r}" ${r === this.rarity ? 'selected' : ''}>${i18n.t(`col.rarity.${r}`)}</option>`,
          ).join('')}</select></label>
          <label>${i18n.t('col.filter.type')}<select name="type"><option value="">${i18n.t('col.filter.anyType')}</option>${CARD_TYPES.map(
            (r) => `<option value="${r}" ${r === this.type ? 'selected' : ''}>${i18n.t(`col.type.${r}`)}</option>`,
          ).join('')}</select></label>
        </form>`;
      const show = (c: CollectionCard) =>
        (this.filter === 'all' || (this.filter === 'owned') === c.unlocked) && (!this.rarity || c.rarity === this.rarity) && (!this.type || c.card_type === this.type);
      return `<p class="hint">${i18n.t('col.rules')}</p>${filters}${list
        .map((col) => {
          const title = escapeHtml(bilingual(col.title, i18n.locale) ?? col.key);
          const desc = bilingual(col.description, i18n.locale);
          const cards = col.cards.filter(show);
          const complete = col.total > 0 && col.unlocked >= col.total;
          return `<section class="card eco-card collection" data-collection="${escapeHtml(col.key)}" aria-labelledby="col-${escapeHtml(col.key)}">
            <h2 id="col-${escapeHtml(col.key)}">${title}</h2>
            ${desc ? `<p>${escapeHtml(desc)}</p>` : ''}
            <p><strong>${i18n.t('col.progress', { n: col.unlocked, total: col.total })}</strong></p>
            ${this.bar(col.unlocked, col.total, i18n.t('col.progressAria'))}
            <p>${i18n.t('col.reward', { reward: this.reward(col.reward) })}</p>
            ${
              col.claimed
                ? `<p class="success">${i18n.t('col.claimed')}</p>`
                : `<button type="button" class="primary" data-claim-collection="${escapeHtml(col.key)}" ${complete && !this.busy ? '' : 'disabled'}>${i18n.t('col.claim')}</button>`
            }
            ${cards.length ? `<ul class="card-grid">${cards.map((c) => this.cardHtml(c)).join('')}</ul>` : `<p class="hint">${i18n.t('col.emptyFilter')}</p>`}
          </section>`;
        })
        .join('')}`;
    });
  }

  private rankingHtml(id: string) {
    const { i18n } = this.deps;
    const r = this.rankings.get(id);
    if (!r) return '';
    return `<div class="ranking" data-ranking="${escapeHtml(id)}">${this.state(r, (v) => {
      const rows = v.entries
        .map(
          (e) => `<tr class="${e.me ? 'me' : ''}"><td>${e.rank}</td><td>${escapeHtml(e.pseudonym)}</td><td>${i18n.t(regionKey(e.region_code as RegionCode))}</td><td>${e.contribution}</td></tr>`,
        )
        .join('');
      const regions = v.regions?.length
        ? `<h4>${i18n.t('coll.regions')}</h4><ul class="regions">${v.regions
            .map((g) => `<li>${i18n.t(regionKey(g.region_code as RegionCode))} : <strong>${g.contribution}</strong></li>`)
            .join('')}</ul>`
        : '';
      return `<p class="hint">${i18n.t('coll.participants', { n: v.participants })}${v.me ? ` · ${i18n.t('coll.myRank', { rank: v.me.rank, n: v.me.contribution })}` : ''}</p>
        ${
          rows
            ? `<table class="leaderboard"><thead><tr><th scope="col">${i18n.t('coll.col.rank')}</th><th scope="col">${i18n.t('coll.col.player')}</th><th scope="col">${i18n.t('coll.col.region')}</th><th scope="col">${i18n.t('coll.col.contribution')}</th></tr></thead><tbody>${rows}</tbody></table>`
            : `<p class="hint">${i18n.t('coll.noContrib')}</p>`
        }${regions}`;
    })}</div>`;
  }

  private collectiveHtml() {
    const { i18n } = this.deps;
    return this.state(this.collective, (list) => {
      if (!list.length) return `<section class="card eco-card"><p class="hint">${i18n.t('coll.none')}</p></section>`;
      return list
        .map((c) => {
          const title = escapeHtml(bilingual(c.title, i18n.locale) ?? '');
          const desc = bilingual(c.description, i18n.locale);
          const scope = c.region_code ? i18n.t('coll.scope.region', { name: i18n.t(regionKey(c.region_code as RegionCode)) }) : i18n.t('coll.scope.national');
          const id = escapeHtml(c.id);
          const shown = this.rankings.has(c.id);
          return `<section class="card eco-card collective" data-challenge="${id}" aria-labelledby="coll-${id}">
            <h2 id="coll-${id}">${title} <span class="pill">${i18n.t(`coll.state.${c.state}`)}</span>${c.reached ? ` <span class="pill success">${i18n.t('coll.reached')}</span>` : ''}</h2>
            ${desc ? `<p>${escapeHtml(desc)}</p>` : ''}
            <p class="hint">${scope} · ${i18n.t('coll.dates', { from: this.date(c.starts_at), to: this.date(c.ends_at) })}</p>
            <p><strong>${i18n.t(`coll.metric.${c.metric}`, { total: c.total, target: c.target })}</strong></p>
            ${this.bar(c.total, c.target, title)}
            ${c.eligible_region ? `<p>${i18n.t('coll.mine', { n: c.my_contribution, min: c.min_contribution })}</p>` : `<p class="hint">${i18n.t('coll.notEligible')}</p>`}
            <p>${i18n.t('coll.reward', { reward: this.reward(c.reward) })}</p>
            ${
              c.claimed
                ? `<p class="success">${i18n.t('coll.claimed')}</p>`
                : c.eligible_region
                  ? `<button type="button" class="primary" data-claim-challenge="${id}" ${c.claimable && !this.busy ? '' : 'disabled'}>${i18n.t('coll.claim')}</button>
                     <p class="hint">${i18n.t('coll.claimWindow')}</p>`
                  : ''
            }
            <button type="button" class="secondary" data-ranking-toggle="${id}" aria-expanded="${shown}">${i18n.t(shown ? 'coll.hideRanking' : 'coll.ranking')}</button>
            ${this.rankingHtml(c.id)}
          </section>`;
        })
        .join('');
    });
  }

  private minigamesHtml() {
    const { i18n } = this.deps;
    return this.state(this.minigames, (list) => {
      const blocked = this.busy || !!this.active;
      return `<p class="hint">${i18n.t('mg.intro')}</p><ul class="minigames">${list
        .map((m) => {
          const name = i18n.t(`mg.name.${m.key}`);
          const status = m.question_count === null ? i18n.t('mg.closed') : !m.enabled ? i18n.t('mg.notEnough', { n: m.available, count: m.question_count }) : i18n.t('mg.count', { n: m.question_count });
          const hasReward = m.reward.xp > 0 || m.reward.coins > 0;
          return `<li class="card eco-card minigame" data-minigame="${m.key}">
            <h2>${name}</h2>
            <p>${i18n.t(`mg.desc.${m.key}`)}</p>
            <p class="hint">${status}</p>
            <p class="hint">${hasReward ? i18n.t('mg.reward', { reward: this.reward(m.reward) }) : i18n.t('mg.rewardNone')}</p>
            ${m.rewarded_today ? `<p class="hint">${i18n.t('mg.rewardedToday')}</p>` : ''}
            <button type="button" class="primary" data-play-minigame="${m.key}" aria-label="${i18n.t('mg.playFor', { name })}"
              ${m.enabled && !blocked ? '' : 'disabled'}>${i18n.t('mg.play')}</button></li>`;
        })
        .join('')}</ul>`;
    });
  }

  render(root: HTMLElement) {
    const { i18n } = this.deps;
    const tabs: [ExtrasTab, MessageKey][] = [
      ['collections', 'extras.tab.collections'],
      ['collective', 'extras.tab.collective'],
      ['minigames', 'extras.tab.minigames'],
    ];
    const body = this.tab === 'collections' ? this.collectionsHtml() : this.tab === 'collective' ? this.collectiveHtml() : this.minigamesHtml();
    root.innerHTML = `${headerHtml(i18n, this.deps.mode)}
      <main class="economy extras">
        <button type="button" class="link" id="extras-back">${i18n.t('extras.back')}</button>
        <div class="eco-tabs" role="tablist">${tabs
          .map(([k, label]) => `<button type="button" role="tab" data-tab="${k}" aria-selected="${k === this.tab}" class="${k === this.tab ? 'primary' : 'secondary'}">${i18n.t(label)}</button>`)
          .join('')}</div>
        ${
          this.tab === 'minigames' && this.active
            ? `<p class="notice" role="status">${i18n.t('modes.active')} <button type="button" class="secondary" id="extras-resume">${i18n.t('modes.resume')}</button></p>`
            : ''
        }
        ${this.notice ? `<p class="${this.notice.ok ? 'notice' : 'form-error'}" role="${this.notice.ok ? 'status' : 'alert'}">${escapeHtml(this.notice.text)}</p>` : ''}
        ${body}
      </main>`;
    bindHeader(root, this.deps.onLocaleChange);
    root.querySelector('#extras-back')?.addEventListener('click', () => this.deps.onBack());
    root.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((b) => b.addEventListener('click', () => this.setTab(b.dataset.tab as ExtrasTab)));
    root.querySelector('#extras-resume')?.addEventListener('click', () => this.active && this.deps.onResume(this.active.id));
    root.querySelectorAll<HTMLButtonElement>('[data-claim-collection]').forEach((b) => b.addEventListener('click', () => void this.claimCollection(b.dataset.claimCollection!)));
    root.querySelectorAll<HTMLButtonElement>('[data-claim-challenge]').forEach((b) => b.addEventListener('click', () => void this.claimCollective(b.dataset.claimChallenge!)));
    root.querySelectorAll<HTMLButtonElement>('[data-ranking-toggle]').forEach((b) => b.addEventListener('click', () => void this.toggleRanking(b.dataset.rankingToggle!)));
    root.querySelectorAll<HTMLButtonElement>('[data-play-minigame]').forEach((b) => b.addEventListener('click', () => void this.playMinigame(b.dataset.playMinigame as MinigameKey)));
    const form = root.querySelector<HTMLFormElement>('#col-filters');
    form?.addEventListener('change', () => {
      const v = (n: string) => (form.elements.namedItem(n) as HTMLSelectElement).value;
      this.filter = v('filter') as CardFilter;
      this.rarity = v('rarity') as CardRarity | '';
      this.type = v('type') as CardType | '';
      this.deps.rerender();
    });
  }
}
