import type { Locale } from '@jcc/shared';
import { errorCode, errorMessageKey } from '../account/errors';
import type { AccountAdapter } from '../account/types';
import type { I18n, MessageKey } from '../i18n';
import { bindHeader, headerHtml } from './chrome';

/** Même minimum qu'à l'inscription (le serveur Supabase applique sa propre règle en plus). */
export const MIN_PASSWORD_LENGTH = 8;

/**
 * État de l'écran « Nouveau mot de passe ». Les deux saisies restent EN MÉMOIRE seulement
 * (jamais dans le HTML ni dans un stockage du navigateur) et sont effacées dès la réussite.
 */
export interface ResetPasswordState {
  password: string;
  confirm: string;
  error: MessageKey | null;
  busy: boolean;
}

export const initialResetPasswordState = (): ResetPasswordState => ({ password: '', confirm: '', error: null, busy: false });

export interface ResetPasswordContext {
  i18n: I18n;
  account: AccountAdapter;
  state: ResetPasswordState;
  onLocaleChange: (l: Locale) => void;
  /** Mot de passe enregistré : le contrôleur affiche l'écran suivant. */
  onDone: () => void;
  /** Abandon : la session de réinitialisation est fermée. */
  onCancel: () => void;
  rerender: () => void;
}

/** Choix d'un nouveau mot de passe après ouverture du lien reçu par e-mail (§17.3, §19.3). */
export function renderResetPassword(root: HTMLElement, ctx: ResetPasswordContext) {
  const { i18n, state } = ctx;

  root.innerHTML = `
    ${headerHtml(i18n, ctx.account.mode)}
    <main class="form-page">
      <form class="card" id="reset-form" novalidate aria-labelledby="reset-title">
        <h1 id="reset-title">${i18n.t('reset.newTitle')}</h1>
        <label class="field">
          <span>${i18n.t('reset.newPassword')}</span>
          <input id="new-password" type="password" autocomplete="new-password" required minlength="${MIN_PASSWORD_LENGTH}" aria-describedby="new-pw-hint" />
          <small id="new-pw-hint">${i18n.t('auth.passwordHint')}</small>
        </label>
        <label class="field">
          <span>${i18n.t('reset.confirmPassword')}</span>
          <input id="confirm-password" type="password" autocomplete="new-password" required />
        </label>
        <p class="form-error" role="alert">${state.error ? i18n.t(state.error) : ''}</p>
        <button type="submit" class="primary" ${state.busy ? 'disabled' : ''}>
          ${i18n.t(state.busy ? 'common.loading' : 'reset.save')}
        </button>
        <button type="button" class="link" id="cancel" ${state.busy ? 'disabled' : ''}>${i18n.t('reset.cancel')}</button>
      </form>
    </main>`;

  bindHeader(root, ctx.onLocaleChange);
  const form = root.querySelector<HTMLFormElement>('#reset-form')!;
  const pw = form.querySelector<HTMLInputElement>('#new-password')!;
  const confirm = form.querySelector<HTMLInputElement>('#confirm-password')!;
  pw.value = state.password; // propriétés DOM, jamais écrites dans le HTML
  confirm.value = state.confirm;
  pw.addEventListener('input', () => (state.password = pw.value));
  confirm.addEventListener('input', () => (state.confirm = confirm.value));

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    state.password = pw.value;
    state.confirm = confirm.value;
    if (state.password.length < MIN_PASSWORD_LENGTH) {
      state.error = 'error.weak_password';
      ctx.rerender();
      return;
    }
    if (state.password !== state.confirm) {
      state.error = 'error.password_mismatch';
      ctx.rerender();
      return;
    }
    state.busy = true;
    state.error = null;
    ctx.rerender();
    ctx.account
      .updatePassword(state.password)
      .then(() => {
        state.password = '';
        state.confirm = '';
        state.busy = false;
        ctx.onDone();
      })
      .catch((err: unknown) => {
        // Session absente ou expirée ici = lien trop ancien : message adapté à cet écran.
        state.error = errorCode(err) === 'not_authenticated' ? 'error.reset_link_invalid' : errorMessageKey(err);
        state.busy = false;
        ctx.rerender();
      });
  });

  root.querySelector('#cancel')!.addEventListener('click', () => {
    state.password = '';
    state.confirm = '';
    ctx.onCancel();
  });
  (state.password ? confirm : pw).focus();
}
