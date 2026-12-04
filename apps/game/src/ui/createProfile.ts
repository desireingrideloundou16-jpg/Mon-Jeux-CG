import { LOCALES, REGION_CODES, isLocale, type Locale } from '@jcc/shared';
import { errorCode, errorMessageKey } from '../account/errors';
import {
  createAvailabilityChecker,
  validateProfileForm,
  type Availability,
  type ProfileFormValues,
} from '../account/profileForm';
import type { AccountAdapter, PlayerProfile } from '../account/types';
import type { I18n, MessageKey } from '../i18n';
import { bindHeader, escapeHtml, headerHtml, regionKey } from './chrome';

export interface ProfileState {
  values: ProfileFormValues;
  /** null = catalogue en cours de chargement. */
  avatars: string[] | null;
  availability: Availability;
  /** Les erreurs de champ ne s'affichent qu'après une première tentative d'envoi. */
  submitted: boolean;
  formError: MessageKey | null;
  busy: boolean;
}

export const initialProfileState = (locale: Locale): ProfileState => ({
  values: { pseudonym: '', regionCode: '', locale, avatarKey: '' },
  avatars: null,
  availability: 'unknown',
  submitted: false,
  formError: null,
  busy: false,
});

export interface ProfileContext {
  i18n: I18n;
  account: AccountAdapter;
  state: ProfileState;
  onLocaleChange: (l: Locale) => void;
  onCreated: (profile: PlayerProfile) => void;
  onSignOut: () => void;
  rerender: () => void;
}

const AVAILABILITY_MESSAGE: Partial<Record<Availability, MessageKey>> = {
  checking: 'profile.pseudonym.checking',
  available: 'profile.pseudonym.available',
  error: 'profile.pseudonym.checkError',
};

/**
 * Création du profil joueur (§19.3) : pseudonyme unique, région représentée,
 * langue et personnage de départ. Branché sur la fonction SQL `create_my_profile`.
 */
export function renderCreateProfile(root: HTMLElement, ctx: ProfileContext) {
  const { i18n, state } = ctx;
  const avatars = state.avatars ?? [];
  const { errors } = validateProfileForm(state.values, avatars, state.availability);
  const fieldError = (field: keyof ProfileFormValues) =>
    state.submitted && errors[field] ? i18n.t(errors[field]!) : '';

  // Erreur de pseudonyme visible dès la saisie (retour immédiat), les autres après envoi.
  const pseudoError = state.values.pseudonym.trim() !== '' || state.submitted ? (errors.pseudonym ? i18n.t(errors.pseudonym) : '') : '';
  const pseudoStatus = !errors.pseudonym && AVAILABILITY_MESSAGE[state.availability];

  const avatarPicker =
    state.avatars === null
      ? `<p class="hint">${i18n.t('common.loading')}</p>`
      : avatars.length === 0
        ? `<p class="form-error">${i18n.t('profile.avatar.none')}</p>`
        : `<div class="avatar-grid">
            ${avatars
              .map(
                (key, i) => `
              <label class="avatar-option">
                <input type="radio" name="avatar" value="${escapeHtml(key)}" ${state.values.avatarKey === key ? 'checked' : ''} />
                <span class="avatar-face" aria-hidden="true">${i + 1}</span>
                <span>${i18n.t('profile.avatar.option', { n: i + 1 })}</span>
              </label>`,
              )
              .join('')}
          </div>
          ${ctx.account.mode === 'mock' ? `<p class="hint">${i18n.t('profile.avatar.mockNote')}</p>` : ''}`;

  root.innerHTML = `
    ${headerHtml(i18n, ctx.account.mode)}
    <main class="form-page">
      <form class="card" id="profile-form" novalidate aria-labelledby="profile-title">
        <h1 id="profile-title">${i18n.t('profile.title')}</h1>
        <p class="hint">${i18n.t('profile.intro')}</p>

        <label class="field">
          <span>${i18n.t('profile.pseudonym.label')}</span>
          <input id="pseudonym" name="pseudonym" autocomplete="nickname" maxlength="40" spellcheck="false"
            value="${escapeHtml(state.values.pseudonym)}" aria-describedby="pseudo-help pseudo-msg"
            ${pseudoError ? 'aria-invalid="true"' : ''} />
          <small id="pseudo-help">${i18n.t('profile.pseudonym.help')}</small>
          <small id="pseudo-msg" class="${pseudoError ? 'field-error' : 'field-ok'}" aria-live="polite">${pseudoError || (pseudoStatus ? i18n.t(pseudoStatus) : '')}</small>
        </label>

        <label class="field">
          <span>${i18n.t('profile.region.label')}</span>
          <select id="region" name="region" aria-describedby="region-help region-msg" ${fieldError('regionCode') ? 'aria-invalid="true"' : ''}>
            <option value="">${i18n.t('profile.region.placeholder')}</option>
            ${REGION_CODES.map((c) => `<option value="${c}" ${state.values.regionCode === c ? 'selected' : ''}>${i18n.t(regionKey(c))}</option>`).join('')}
          </select>
          <small id="region-help">${i18n.t('profile.region.help')}</small>
          <small id="region-msg" class="field-error">${fieldError('regionCode')}</small>
        </label>

        <label class="field">
          <span>${i18n.t('profile.locale.label')}</span>
          <select id="locale" name="locale">
            ${LOCALES.map((l) => `<option value="${l}" ${state.values.locale === l ? 'selected' : ''}>${i18n.t(`locale.${l}` as const)}</option>`).join('')}
          </select>
        </label>

        <fieldset class="field">
          <legend>${i18n.t('profile.avatar.label')}</legend>
          ${avatarPicker}
          <small class="field-error">${fieldError('avatarKey')}</small>
        </fieldset>

        <p class="form-error" role="alert">${state.formError ? i18n.t(state.formError) : ''}</p>
        <button type="submit" class="primary" ${state.busy || avatars.length === 0 ? 'disabled' : ''}>
          ${i18n.t(state.busy ? 'profile.submitting' : 'profile.submit')}
        </button>
        <button type="button" class="link" id="sign-out">${i18n.t('home.signOut')}</button>
      </form>
    </main>`;

  bindHeader(root, ctx.onLocaleChange);
  const form = root.querySelector<HTMLFormElement>('#profile-form')!;
  const pseudonym = form.querySelector<HTMLInputElement>('#pseudonym')!;
  const msg = form.querySelector<HTMLElement>('#pseudo-msg')!;
  // Valeurs restaurées par propriété DOM (en plus de l'attribut `selected`) pour ne dépendre
  // d'aucune interprétation du HTML lors d'un nouveau rendu.
  form.querySelector<HTMLSelectElement>('#region')!.value = state.values.regionCode;
  form.querySelector<HTMLSelectElement>('#locale')!.value = state.values.locale;

  // Mise à jour ciblée du message (sans reconstruire le formulaire, pour ne pas perdre le curseur).
  const showPseudoMessage = () => {
    const { errors: e } = validateProfileForm(state.values, avatars, state.availability);
    const err = state.values.pseudonym.trim() !== '' && e.pseudonym ? i18n.t(e.pseudonym) : '';
    const status = !e.pseudonym ? AVAILABILITY_MESSAGE[state.availability] : undefined;
    msg.textContent = err || (status ? i18n.t(status) : '');
    msg.className = err ? 'field-error' : 'field-ok';
    if (err) pseudonym.setAttribute('aria-invalid', 'true');
    else pseudonym.removeAttribute('aria-invalid');
  };

  const checker = createAvailabilityChecker(
    (p) => ctx.account.isPseudonymAvailable(p),
    (p, availability) => {
      if (p !== state.values.pseudonym.trim()) return;
      state.availability = availability;
      if (document.body.contains(msg)) showPseudoMessage();
    },
  );

  pseudonym.addEventListener('input', () => {
    state.values.pseudonym = pseudonym.value;
    checker.request(pseudonym.value);
  });
  form.querySelector<HTMLSelectElement>('#region')!.addEventListener('change', (e) => {
    state.values.regionCode = (e.target as HTMLSelectElement).value;
  });
  form.querySelector<HTMLSelectElement>('#locale')!.addEventListener('change', (e) => {
    const value = (e.target as HTMLSelectElement).value;
    state.values.locale = value;
    // La langue choisie s'applique tout de suite à l'interface.
    if (isLocale(value)) ctx.onLocaleChange(value);
  });
  form.querySelectorAll<HTMLInputElement>('input[name="avatar"]').forEach((input) =>
    input.addEventListener('change', () => (state.values.avatarKey = input.value)),
  );
  root.querySelector('#sign-out')!.addEventListener('click', ctx.onSignOut);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    state.submitted = true;
    state.formError = null;
    const { profile } = validateProfileForm(state.values, avatars, state.availability);
    if (!profile) {
      ctx.rerender();
      root.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
      return;
    }
    checker.cancel();
    state.busy = true;
    ctx.rerender();
    try {
      const created = await ctx.account.createMyProfile(profile);
      state.busy = false;
      ctx.onCreated(created);
    } catch (err) {
      state.busy = false;
      const code = errorCode(err);
      if (code === 'pseudonym_taken' || code === 'pseudonym_reserved' || code === 'pseudonym_invalid') {
        state.availability = 'unavailable';
      }
      state.formError = errorMessageKey(err);
      ctx.rerender();
    }
  });
}
