import type { BackendMode, LivesState, Locale, PlayerProgression } from '@jcc/shared';
import type { PlayerProfile } from '../account/types';
import type { I18n, MessageKey } from '../i18n';
import { bindHeader, escapeHtml, headerHtml, regionKey } from './chrome';

export interface HomeContext {
  i18n: I18n;
  mode: BackendMode;
  profile: PlayerProfile | null;
  notice: MessageKey | null;
  onLocaleChange: (l: Locale) => void;
  onSignIn: () => void;
  onSignOut: () => void;
  /**
   * Personnage du joueur : nom affiché, ou indisponible (désactivé depuis le back-office).
   * null = inconnu (catalogue non chargé) : rien n'est affiché.
   */
  character: { name: string | null; unavailable: boolean } | null;
  onChangeCharacter: () => void;
  /**
   * Mode aventure : disponible quand un moteur de quiz est branché (Supabase ou backend local).
   * resume : une partie est en cours (reprise). lives : vies réelles lues sur le serveur.
   * progression : niveau, XP et Quiz Coins calculés par le serveur (get_my_progress).
   */
  adventure: { available: boolean; resume: boolean; lives: LivesState | null; progression?: PlayerProgression | null };
  onContinue: () => void;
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
  const p = ctx.adventure.progression ?? null;
  const value = (key: MessageKey): string | null => {
    if (key === 'home.lives' && ctx.adventure.lives) return i18n.t('home.livesValue', { current: ctx.adventure.lives.current, max: ctx.adventure.lives.max });
    if (!p) return null;
    if (key === 'home.xp') return String(p.xp);
    if (key === 'home.coins') return String(p.coins);
    if (key === 'home.level') return p.level === null ? i18n.t('home.levelPending') : String(p.level);
    return null;
  };
  const stat = (key: MessageKey) => {
    const v = value(key);
    const title = key === 'home.xp' && p?.next_level_xp != null ? ` title="${i18n.t('home.nextLevel', { xp: p.next_level_xp })}"` : '';
    return v === null
      ? `<div class="stat"><dt>${i18n.t(key)}</dt><dd aria-label="${i18n.t('home.soon')}">—</dd></div>`
      : `<div class="stat" data-stat="${key.slice(5)}"><dt>${i18n.t(key)}</dt><dd${title}>${escapeHtml(v)}</dd></div>`;
  };
  const adv = ctx.adventure;
  const continueHint = !adv.available ? 'home.continueNeedsBackend' : !profile ? 'home.continueSignIn' : null;

  const account = profile
    ? `<p class="account">${i18n.t('home.signedInAs', { pseudonym: `<strong>${escapeHtml(profile.pseudonym)}</strong>` })}
         · ${i18n.t(regionKey(profile.regionCode))}</p>
       ${ctx.character?.name ? `<p class="account">${i18n.t('home.character', { name: `<strong>${escapeHtml(ctx.character.name)}</strong>` })}</p>` : ''}
       ${ctx.character?.unavailable ? `<p class="notice" role="status">${i18n.t('character.unavailable')}</p>` : ''}
       <button type="button" class="secondary" id="change-character">${i18n.t('character.change')}</button>
       <button type="button" class="secondary" id="sign-out">${i18n.t('home.signOut')}</button>`
    : `<button type="button" class="secondary" id="sign-in">${i18n.t('home.signIn')}</button>
       <p class="hint">${i18n.t('home.notConnected')}</p>`;

  root.innerHTML = `
    ${headerHtml(i18n, ctx.mode)}
    <main class="home">
      <section class="hero" aria-labelledby="title">
        <div class="photo-slot" role="img" aria-label="${i18n.t('home.photoSlot')}">
          <span>${i18n.t('home.photoSlot')}</span>
        </div>
        <h1 id="title">${i18n.t('app.title')}</h1>
        <p class="subtitle">${i18n.t('app.subtitle')}</p>
        ${ctx.notice ? `<p class="notice" role="status">${i18n.t(ctx.notice)}</p>` : ''}
        <button type="button" class="primary" id="continue" ${continueHint ? 'disabled aria-describedby="continue-hint"' : ''}>${i18n.t(adv.resume ? 'home.resume' : 'home.continue')}</button>
        ${continueHint ? `<p id="continue-hint" class="hint">${i18n.t(continueHint)}</p>` : ''}
      </section>
      <section class="panel">
        <div class="account-box">${account}</div>
        <dl class="stats">${(['home.level', 'home.xp', 'home.lives', 'home.coins'] as const).map(stat).join('')}</dl>
        <div class="tiles">
          ${(['home.daily', 'home.events', 'home.duels', 'home.shop', 'home.friends', 'home.profile'] as const).map(shortcut).join('')}
        </div>
        <p id="soon" class="hint">${i18n.t('home.soon')}</p>
      </section>
    </main>
    <p class="quality" aria-live="polite" id="quality"></p>
  `;

  bindHeader(root, ctx.onLocaleChange);
  root.querySelector('#sign-in')?.addEventListener('click', ctx.onSignIn);
  root.querySelector('#sign-out')?.addEventListener('click', ctx.onSignOut);
  root.querySelector('#change-character')?.addEventListener('click', ctx.onChangeCharacter);
  root.querySelector('#continue')?.addEventListener('click', ctx.onContinue);
}
