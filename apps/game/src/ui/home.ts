import { bilingual, type BackendMode, type Bilingual, type ComebackStatus, type GameNotification, type LivesState, type Locale, type PlayerProgression } from '@jcc/shared';
import type { PlayerProfile } from '../account/types';
import type { I18n, MessageKey } from '../i18n';
import { bindHeader, escapeHtml, headerHtml, regionKey } from './chrome';
import { featuredPhotoHtml } from './photo';
import type { FeaturedPhoto } from '../game/content';
import { rewardText } from './extras';
import { icon } from './icons';

export interface HomeContext {
  i18n: I18n;
  mode: BackendMode;
  profile: PlayerProfile | null;
  notice: MessageKey | null;
  /** Photo réelle de l'emplacement « home » (droits vérifiés) ; absente : emplacement réservé. */
  heroPhoto?: FeaturedPhoto | null;
  onLocaleChange: (l: Locale) => void;
  onSignIn: () => void;
  onSignOut: () => void;
  /**
   * Mode aventure : disponible quand un moteur de quiz est branché (Supabase ou backend local).
   * resume : une partie est en cours (reprise). lives : vies réelles lues sur le serveur.
   * progression : niveau, XP et Quiz Coins calculés par le serveur (get_my_progress).
   */
  adventure: { available: boolean; resume: boolean; lives: LivesState | null; progression?: PlayerProgression | null };
  /** Nouveau joueur (aucune destination réussie) : rappel court des règles, masquable en un clic. */
  firstSteps?: { show: boolean; onDismiss: () => void };
  onContinue: () => void;
  /**
   * Récompenses, missions, boutique et inventaire (serveur). Absent : tuiles « Bientôt ».
   * Ouvert seulement pour un joueur connecté avec un profil.
   */
  economy?: { available: boolean; onOpen: (tab: 'rewards' | 'shop') => void };
  /** Défi du jour, quiz par catégorie et duels (serveur). Absent : tuiles « Bientôt ». */
  modes?: { available: boolean; onOpen: (tab: 'daily' | 'category' | 'duels') => void };
  /** Profil du joueur : niveaux, titre, XP (serveur). Absent : tuile « Bientôt ». */
  player?: { available: boolean; onOpen: () => void };
  /** Classements, saisons, tournois (serveur). Absent : tuiles « Bientôt ». */
  competition?: { available: boolean; onOpen: (tab: 'leaderboards' | 'tournaments') => void };
  /** Joueurs et notifications (serveur). unread : notifications non lues. */
  social?: { available: boolean; unread: number; onOpen: () => void };
  /** Collections de cartes, défis collectifs, mini-jeux (serveur). */
  extras?: { available: boolean; onOpen: (tab: 'collections' | 'collective' | 'minigames') => void };
  /**
   * Récompense de retour : offre détectée par le serveur après une absence (règles serveur).
   * done : texte de confirmation après réclamation ; error : message d'erreur.
   */
  comeback?: { status: ComebackStatus | null; busy: boolean; done: string | null; error: MessageKey | null; onClaim: () => void };
  /**
   * Notifications de progression non lues (montée de niveau, badge ou trophée, palier de série),
   * produites par le serveur. onDismiss : marquées lues.
   */
  progress?: { notices: GameNotification[]; onDismiss: () => void };
}

type RewardLike = { xp?: number; coins?: number; items?: Record<string, number>; badge?: { kind: string; name: Bilingual } | null } | null | undefined;

/** Texte d'une notification de progression (montée de niveau, badge, palier de série). */
export function progressNoticeText(i18n: I18n, n: GameNotification): string {
  const d = n.data as Record<string, unknown>;
  const reward = d.reward as RewardLike;
  const rewardPart = reward && (reward.xp || reward.coins || Object.keys(reward.items ?? {}).length) ? ` ${i18n.t('home.progress.reward', { reward: rewardText(i18n, reward) })}` : '';
  if (n.kind === 'level_up') {
    const title = d.title ? bilingual(d.title as Bilingual, i18n.locale) : null;
    return i18n.t('home.progress.levelUp', { level: Number(d.level) }) + (title ? ` ${i18n.t('home.progress.title', { title: escapeHtml(title) })}` : '') + rewardPart;
  }
  if (n.kind === 'badge_earned') {
    const name = escapeHtml(bilingual(d.name as Bilingual, i18n.locale) ?? String(d.badge ?? ''));
    return i18n.t(d.kind === 'trophy' ? 'home.progress.trophy' : 'home.progress.badge', { name });
  }
  return i18n.t('home.progress.streak', { n: Number(d.day) }) + rewardPart;
}

/** Identification visuelle simple : initiales du pseudonyme (aucun avatar). */
export function initials(pseudonym: string): string {
  const parts = pseudonym.split(/[_.\s-]+/).filter(Boolean);
  const letters = parts.length > 1 ? parts[0]![0]! + parts[1]![0]! : pseudonym.slice(0, 2);
  return letters.toUpperCase();
}

/**
 * Écran d'accueil PROVISOIRE (§4.2). Vies, niveau, XP et Quiz Coins sont lus sur le serveur ;
 * sans valeur serveur, « — » est affiché (aucune donnée simulée présentée comme réelle). Tant
 * que les seuils de niveaux ne sont pas définis, le niveau affiche « À définir ».
 */
export function renderHome(root: HTMLElement, ctx: HomeContext) {
  const { i18n, profile } = ctx;
  const shortcut = (key: MessageKey) =>
    `<button type="button" class="tile" disabled aria-describedby="soon">${i18n.t(key)}</button>`;
  const eco = ctx.economy?.available && profile ? ctx.economy : null;
  const ecoTile = (key: MessageKey, tab: 'rewards' | 'shop') =>
    eco ? `<button type="button" class="tile active" data-eco="${tab}">${i18n.t(key)}</button>` : shortcut(key);
  const modes = ctx.modes?.available && profile ? ctx.modes : null;
  const modeTile = (key: MessageKey, tab: 'daily' | 'category' | 'duels') =>
    modes ? `<button type="button" class="tile active" data-modes="${tab}">${i18n.t(key)}</button>` : shortcut(key);
  const comp = ctx.competition?.available && profile ? ctx.competition : null;
  const compTile = (key: MessageKey, tab: 'leaderboards' | 'tournaments') =>
    comp ? `<button type="button" class="tile active" data-compet="${tab}">${i18n.t(key)}</button>` : shortcut(key);
  const ext = ctx.extras?.available && profile ? ctx.extras : null;
  const extTile = (key: MessageKey, tab: 'collections' | 'collective' | 'minigames') =>
    ext ? `<button type="button" class="tile active" data-extras="${tab}">${i18n.t(key)}</button>` : shortcut(key);
  const cb = profile ? ctx.comeback : undefined;
  const offer = cb?.status?.enabled ? cb.status.offer : null;
  const comebackHtml = cb?.done
    ? `<section class="card comeback" role="status"><p class="success">${i18n.t('home.comeback.done', { reward: cb.done })}</p></section>`
    : offer
      ? `<section class="card comeback" aria-labelledby="comeback-title"><h2 id="comeback-title">${i18n.t('home.comeback.title')}</h2>
          <p>${i18n.t('home.comeback.text', { days: offer.days_away, reward: rewardText(i18n, cb!.status!.reward) })}</p>
          <p class="hint">${i18n.t('home.comeback.expires', { date: new Date(offer.expires_at).toLocaleDateString(i18n.locale, { day: 'numeric', month: 'long' }) })}</p>
          ${cb!.error ? `<p class="form-error" role="alert">${i18n.t(cb!.error)}</p>` : ''}
          <button type="button" class="primary" id="comeback-claim" ${cb!.busy ? 'disabled' : ''}>${i18n.t('home.comeback.claim')}</button></section>`
      : '';
  const notices = profile && ctx.progress?.notices.length ? ctx.progress.notices : [];
  const progressHtml = notices.length
    ? `<section class="card progress-notices" aria-labelledby="progress-title" role="status"><h2 id="progress-title">${i18n.t('home.progress.heading')}</h2>
        <ul>${notices.map((n) => `<li data-notice="${n.kind}">${progressNoticeText(i18n, n)}</li>`).join('')}</ul>
        <button type="button" class="secondary" id="progress-dismiss">${i18n.t('home.progress.dismiss')}</button></section>`
    : '';
  const p = ctx.adventure.progression ?? null;
  const value = (key: MessageKey): string | null => {
    if (key === 'home.lives' && ctx.adventure.lives) return i18n.t('home.livesValue', { current: ctx.adventure.lives.current, max: ctx.adventure.lives.max });
    if (!p) return null;
    if (key === 'home.xp') return String(p.xp);
    if (key === 'home.coins') return String(p.coins);
    if (key === 'home.level') {
      if (p.level === null) return i18n.t('home.levelPending');
      const title = p.title ? bilingual(p.title, i18n.locale) : null;
      return title ? `${p.level} · ${title}` : String(p.level);
    }
    return null;
  };
  const STAT_ICON: Record<string, string> = { 'home.level': 'niveau', 'home.xp': 'xp', 'home.lives': 'vie', 'home.coins': 'piece' };
  const stat = (key: MessageKey) => {
    const v = value(key);
    const label = `${icon(STAT_ICON[key] ?? '')}${i18n.t(key)}`;
    const title = key === 'home.xp' && p?.next_level_xp != null ? ` title="${i18n.t('home.nextLevel', { xp: p.next_level_xp })}"` : '';
    return v === null
      ? `<div class="stat"><dt>${label}</dt><dd aria-label="${i18n.t('home.soon')}">—</dd></div>`
      : `<div class="stat" data-stat="${key.slice(5)}"><dt>${label}</dt><dd${title}>${escapeHtml(v)}</dd></div>`;
  };
  const adv = ctx.adventure;
  const continueHint = !adv.available ? 'home.continueNeedsBackend' : !profile ? 'home.continueSignIn' : null;
  const isNewPlayer = !!profile && adv.progression?.completed_destinations === 0;
  const firstStepsHtml =
    isNewPlayer && ctx.firstSteps?.show
      ? `<section class="first-steps" aria-labelledby="first-steps-title">
          <h2 id="first-steps-title">${i18n.t('onboarding.title')}</h2>
          <ol>
            <li>${i18n.t('onboarding.map')}</li>
            <li>${i18n.t('onboarding.pass')}</li>
            <li>${adv.lives ? i18n.t('onboarding.lives', { max: adv.lives.max }) : i18n.t('onboarding.livesNoMax')}</li>
            <li>${i18n.t('onboarding.progress')}</li>
          </ol>
          <button type="button" class="secondary" id="first-steps-ok">${i18n.t('onboarding.dismiss')}</button>
        </section>`
      : '';

  const account = profile
    ? `<p class="account"><span class="initials" aria-hidden="true">${escapeHtml(initials(profile.pseudonym))}</span>
         ${i18n.t('home.signedInAs', { pseudonym: `<strong>${escapeHtml(profile.pseudonym)}</strong>` })}
         · ${i18n.t(regionKey(profile.regionCode))}</p>
       <button type="button" class="secondary" id="sign-out">${i18n.t('home.signOut')}</button>`
    : `<button type="button" class="secondary" id="sign-in">${i18n.t('home.signIn')}</button>
       <p class="hint">${i18n.t('home.notConnected')}</p>`;

  root.innerHTML = `
    ${headerHtml(i18n, ctx.mode)}
    <main class="home">
      <section class="hero" aria-labelledby="title">
${
          ctx.heroPhoto
            ? featuredPhotoHtml(i18n, ctx.heroPhoto, 'featured-photo hero-photo')
            : `<div class="photo-slot" role="img" aria-label="${i18n.t('home.photoSlot')}">
          <span>${i18n.t('home.photoSlot')}</span>
        </div>`
        }
        <h1 id="title">${i18n.t('app.title')}</h1>
        <p class="slogan">${i18n.t('app.slogan')}</p>
        <p class="subtitle">${i18n.t('app.subtitle')}</p>
        ${ctx.notice ? `<p class="notice" role="status">${i18n.t(ctx.notice)}</p>` : ''}
        <button type="button" class="primary" id="continue" ${continueHint ? 'disabled aria-describedby="continue-hint"' : ''}>${i18n.t(adv.resume ? 'home.resume' : isNewPlayer ? 'home.start' : 'home.continue')}</button>
        ${continueHint ? `<p id="continue-hint" class="hint">${i18n.t(continueHint)}</p>` : ''}
        ${firstStepsHtml}
      </section>
      <section class="panel">
        ${progressHtml}
        ${comebackHtml}
        <div class="account-box">${account}</div>
        <dl class="stats">${(['home.level', 'home.xp', 'home.lives', 'home.coins'] as const).map(stat).join('')}</dl>
        <div class="tiles">
          ${ecoTile('home.rewards', 'rewards')}
          ${ecoTile('home.shop', 'shop')}
          ${modeTile('home.daily', 'daily')}
          ${modeTile('home.category', 'category')}
          ${modeTile('home.duels', 'duels')}
          ${ctx.player?.available && profile ? `<button type="button" class="tile active" id="open-player">${i18n.t('home.profile')}</button>` : shortcut('home.profile')}
          ${compTile('home.leaderboards', 'leaderboards')}
          ${compTile('home.events', 'tournaments')}
          ${ctx.social?.available && profile
            ? `<button type="button" class="tile active" id="open-social">${i18n.t('home.players')}${ctx.social.unread ? ` <span class="pill badge-unread" aria-label="${i18n.t('home.unread', { n: ctx.social.unread })}">${ctx.social.unread}</span>` : ''}</button>`
            : shortcut('home.players')}
          ${extTile('home.collections', 'collections')}
          ${extTile('home.collective', 'collective')}
          ${extTile('home.minigames', 'minigames')}
        </div>
        <p id="soon" class="hint">${i18n.t('home.soon')}</p>
      </section>
    </main>
    <p class="quality" aria-live="polite" id="quality"></p>
  `;

  bindHeader(root, ctx.onLocaleChange);
  root.querySelector('#sign-in')?.addEventListener('click', ctx.onSignIn);
  root.querySelector('#sign-out')?.addEventListener('click', ctx.onSignOut);
  root.querySelector('#continue')?.addEventListener('click', ctx.onContinue);
  root.querySelector('#first-steps-ok')?.addEventListener('click', () => ctx.firstSteps?.onDismiss());
  root.querySelectorAll<HTMLButtonElement>('[data-compet]').forEach((b) =>
    b.addEventListener('click', () => comp?.onOpen(b.dataset.compet as 'leaderboards' | 'tournaments')),
  );
  root.querySelector('#comeback-claim')?.addEventListener('click', () => ctx.comeback?.onClaim());
  root.querySelector('#progress-dismiss')?.addEventListener('click', () => ctx.progress?.onDismiss());
  root.querySelectorAll<HTMLButtonElement>('[data-extras]').forEach((b) =>
    b.addEventListener('click', () => ext?.onOpen(b.dataset.extras as 'collections' | 'collective' | 'minigames')),
  );
  root.querySelector('#open-player')?.addEventListener('click', () => ctx.player?.onOpen());
  root.querySelector('#open-social')?.addEventListener('click', () => ctx.social?.onOpen());
  root.querySelectorAll<HTMLButtonElement>('[data-modes]').forEach((b) =>
    b.addEventListener('click', () => modes?.onOpen(b.dataset.modes as 'daily' | 'category' | 'duels')),
  );
  root.querySelectorAll<HTMLButtonElement>('[data-eco]').forEach((b) => b.addEventListener('click', () => eco?.onOpen(b.dataset.eco as 'rewards' | 'shop')));
}
