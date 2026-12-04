import type { Locale } from '@jcc/shared';
import { errorCode, errorMessageKey } from '../account/errors';
import type { AccountAdapter, PlayerProfile, StarterCharacter } from '../account/types';
import type { I18n, MessageKey } from '../i18n';
import { bindCharacterPicker, characterPickerHtml } from './characterPicker';
import { bindHeader, headerHtml } from './chrome';

/** État conservé entre deux rendus (langue, erreur, rechargement de la liste). */
export interface ChooseCharacterState {
  /** null = chargement en cours. */
  characters: StarterCharacter[] | null;
  loadFailed: boolean;
  selected: string;
  error: MessageKey | null;
  busy: boolean;
}

export const initialChooseCharacterState = (currentKey: string): ChooseCharacterState => ({
  characters: null,
  loadFailed: false,
  selected: currentKey,
  error: null,
  busy: false,
});

export interface ChooseCharacterContext {
  i18n: I18n;
  account: AccountAdapter;
  state: ChooseCharacterState;
  profile: PlayerProfile;
  onLocaleChange: (l: Locale) => void;
  onSaved: (profile: PlayerProfile) => void;
  onBack: () => void;
  rerender: () => void;
}

/** Charge (ou recharge) les personnages actifs ; en cas d'échec, l'écran propose de réessayer. */
export async function loadCharacters(ctx: ChooseCharacterContext) {
  const { state } = ctx;
  state.loadFailed = false;
  state.characters = null;
  ctx.rerender();
  try {
    state.characters = await ctx.account.listStarterAvatars();
  } catch {
    state.loadFailed = true;
  }
  ctx.rerender();
}

/**
 * Changement de personnage (§19.4). Seuls les personnages actifs sont proposés ; le serveur
 * refuse tout autre choix. Si le personnage actuel n'est plus proposé, le profil reste intact
 * et le joueur est invité à en choisir un autre.
 */
export function renderChooseCharacter(root: HTMLElement, ctx: ChooseCharacterContext) {
  const { i18n, state, profile } = ctx;
  const list = state.characters ?? [];
  const currentAvailable = list.some((c) => c.key === profile.avatarKey);
  const changed = state.selected !== profile.avatarKey && list.some((c) => c.key === state.selected);

  let body: string;
  if (state.loadFailed) {
    body = `<p class="form-error" role="alert">${i18n.t('character.loadError')}</p>
      <button type="button" class="secondary" id="retry">${i18n.t('character.retry')}</button>`;
  } else if (state.characters === null) {
    body = `<p class="hint" role="status">${i18n.t('common.loading')}</p>`;
  } else if (list.length === 0) {
    body = `<p class="form-error">${i18n.t('profile.avatar.none')}</p>`;
  } else {
    body = `${!currentAvailable ? `<p class="notice" role="status">${i18n.t('character.unavailable')}</p>` : ''}
      <fieldset class="field">
        <legend>${i18n.t('profile.avatar.label')}</legend>
        ${characterPickerHtml(i18n, list, state.selected)}
      </fieldset>`;
  }

  root.innerHTML = `
    ${headerHtml(i18n, ctx.account.mode)}
    <main class="form-page">
      <form class="card" id="character-form" novalidate aria-labelledby="character-title">
        <h1 id="character-title">${i18n.t('character.title')}</h1>
        ${body}
        <p class="form-error" role="alert">${state.error ? i18n.t(state.error) : ''}</p>
        <button type="submit" class="primary" ${state.busy || !changed ? 'disabled' : ''}>
          ${i18n.t(state.busy ? 'common.loading' : 'character.confirm')}
        </button>
        <button type="button" class="link" id="back">${i18n.t('common.back')}</button>
      </form>
    </main>`;

  bindHeader(root, ctx.onLocaleChange);
  const form = root.querySelector<HTMLFormElement>('#character-form')!;
  const submit = form.querySelector<HTMLButtonElement>('button[type="submit"]')!;
  bindCharacterPicker(form, (key) => {
    state.selected = key;
    state.error = null;
    // Mise à jour ciblée : pas de nouveau rendu complet pendant la sélection.
    submit.disabled = state.busy || key === profile.avatarKey;
  });
  root.querySelector('#retry')?.addEventListener('click', () => void loadCharacters(ctx));
  root.querySelector('#back')!.addEventListener('click', ctx.onBack);

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (state.busy || state.selected === profile.avatarKey) return;
    state.busy = true;
    state.error = null;
    ctx.rerender();
    ctx.account
      .changeMyAvatar(state.selected)
      .then((saved) => {
        state.busy = false;
        ctx.onSaved(saved);
      })
      .catch((err: unknown) => {
        state.busy = false;
        state.error = errorMessageKey(err);
        // Personnage désactivé entre-temps : la liste est rechargée, le choix conservé s'il existe encore.
        if (errorCode(err) === 'invalid_avatar') void loadCharacters(ctx);
        else ctx.rerender();
      });
  });
}
