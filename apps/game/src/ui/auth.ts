import type { Locale } from '@jcc/shared';
import { errorMessageKey } from '../account/errors';
import type { AccountAdapter } from '../account/types';
import type { I18n, MessageKey } from '../i18n';
import { bindHeader, escapeHtml, headerHtml } from './chrome';

/**
 * État conservé entre deux rendus (changement de langue, affichage d'une erreur).
 * Le mot de passe y est gardé EN MÉMOIRE seulement, jamais dans un stockage du navigateur,
 * et il est effacé dès que l'écran est quitté ou la connexion réussie.
 */
export interface AuthState {
  kind: 'signIn' | 'signUp';
  email: string;
  password: string;
  error: MessageKey | null;
  confirmationSentTo: string | null;
  busy: boolean;
}

export const initialAuthState = (): AuthState => ({
  kind: 'signIn',
  email: '',
  password: '',
  error: null,
  confirmationSentTo: null,
  busy: false,
});

export interface AuthContext {
  i18n: I18n;
  account: AccountAdapter;
  state: AuthState;
  onLocaleChange: (l: Locale) => void;
  onBack: () => void;
  /** Appelé après une connexion réussie : le contrôleur décide de l'écran suivant. */
  onSignedIn: () => void;
  rerender: () => void;
}

/** Connexion / inscription par e-mail et mot de passe, ou Google (§19.3). */
export function renderAuth(root: HTMLElement, ctx: AuthContext) {
  const { i18n, state } = ctx;
  const signUp = state.kind === 'signUp';

  root.innerHTML = `
    ${headerHtml(i18n, ctx.account.mode)}
    <main class="form-page">
      <form class="card" id="auth-form" novalidate aria-labelledby="auth-title">
        <h1 id="auth-title">${i18n.t(signUp ? 'auth.titleSignUp' : 'auth.title')}</h1>
        ${state.confirmationSentTo ? `<p class="notice" role="status">${i18n.t('auth.confirmEmail', { email: escapeHtml(state.confirmationSentTo) })}</p>` : ''}
        <button type="button" class="secondary wide" id="google" ${state.busy ? 'disabled' : ''}>${i18n.t('auth.google')}</button>
        <p class="separator"><span>${i18n.t('auth.or')}</span></p>
        <label class="field">
          <span>${i18n.t('auth.email')}</span>
          <input id="email" name="email" type="email" autocomplete="email" required value="${escapeHtml(state.email)}" />
        </label>
        <label class="field">
          <span>${i18n.t('auth.password')}</span>
          <input id="password" name="password" type="password" required minlength="8"
            autocomplete="${signUp ? 'new-password' : 'current-password'}" aria-describedby="pw-hint" />
          ${signUp ? `<small id="pw-hint">${i18n.t('auth.passwordHint')}</small>` : ''}
        </label>
        <p class="form-error" role="alert">${state.error ? i18n.t(state.error) : ''}</p>
        <button type="submit" class="primary" ${state.busy ? 'disabled' : ''}>
          ${i18n.t(state.busy ? 'common.loading' : signUp ? 'auth.submitSignUp' : 'auth.submitSignIn')}
        </button>
        <button type="button" class="link" id="switch">${i18n.t(signUp ? 'auth.toSignIn' : 'auth.toSignUp')}</button>
        <button type="button" class="link" id="back">${i18n.t('common.back')}</button>
      </form>
    </main>`;

  bindHeader(root, ctx.onLocaleChange);
  const form = root.querySelector<HTMLFormElement>('#auth-form')!;
  const email = form.querySelector<HTMLInputElement>('#email')!;
  const password = form.querySelector<HTMLInputElement>('#password')!;
  password.value = state.password; // propriété DOM, jamais écrit dans le HTML
  email.addEventListener('input', () => (state.email = email.value));
  password.addEventListener('input', () => (state.password = password.value));

  const run = async (action: () => Promise<void>) => {
    state.busy = true;
    state.error = null;
    ctx.rerender();
    try {
      await action();
    } catch (e) {
      state.error = errorMessageKey(e);
    } finally {
      state.busy = false;
      ctx.rerender();
    }
  };

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const pw = password.value;
    const address = email.value.trim();
    state.email = address;
    state.password = pw;
    if (!email.checkValidity() || pw.length === 0) {
      state.error = 'error.invalid_credentials';
      ctx.rerender();
      return;
    }
    if (signUp && pw.length < 8) {
      state.error = 'error.weak_password';
      ctx.rerender();
      return;
    }
    void run(async () => {
      if (signUp) {
        const result = await ctx.account.signUpWithPassword(address, pw);
        if (result === 'confirmation_required') {
          state.confirmationSentTo = address;
          state.kind = 'signIn';
          state.password = '';
          return;
        }
      } else {
        await ctx.account.signInWithPassword(address, pw);
      }
      state.password = '';
      ctx.onSignedIn();
    });
  });

  root.querySelector('#google')!.addEventListener('click', () => {
    // En mode réel, le navigateur part vers Google puis revient sur le jeu.
    void run(() => ctx.account.signInWithGoogle());
  });
  root.querySelector('#switch')!.addEventListener('click', () => {
    state.kind = signUp ? 'signIn' : 'signUp';
    state.error = null;
    ctx.rerender();
  });
  root.querySelector('#back')!.addEventListener('click', () => {
    state.password = '';
    ctx.onBack();
  });
  (state.email ? password : email).focus();
}
