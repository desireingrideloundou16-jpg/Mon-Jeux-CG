// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import { parseAuthRedirect } from '../account/authRedirect';
import { AccountError, errorCode } from '../account/errors';
import { MockAccountAdapter } from '../account/mockAdapter';
import { createI18n } from '../i18n';
import { RESET_COOLDOWN_MS, initialAuthState, renderAuth } from './auth';
import { initialResetPasswordState, renderResetPassword } from './resetPassword';

function type(el: HTMLInputElement | HTMLSelectElement, value: string, event = 'input') {
  el.value = value;
  el.dispatchEvent(new Event(event, { bubbles: true }));
}
const $ = <T extends Element>(root: HTMLElement, sel: string) => root.querySelector<T>(sel)!;
const flush = () => new Promise((r) => setTimeout(r, 0));
const submit = (form: string) => $<HTMLFormElement>(root, form).dispatchEvent(new Event('submit', { cancelable: true }));
const errorText = () => $(root, '.form-error').textContent!.trim();

let root: HTMLElement;
beforeEach(() => {
  document.body.innerHTML = '<div id="app"></div>';
  root = document.getElementById('app')!;
});

describe('demande de lien « mot de passe oublié »', () => {
  function mount(account = new MockAccountAdapter(), clock = { t: 1_000_000 }) {
    const i18n = createI18n('fr');
    const state = initialAuthState();
    const render = () =>
      renderAuth(root, {
        i18n,
        account,
        state,
        onLocaleChange: (l) => i18n.setLocale(l),
        onBack: () => {},
        onSignedIn: () => {},
        rerender: render,
        now: () => clock.t,
      });
    i18n.subscribe(render);
    render();
    return { i18n, state, account, clock };
  }

  it('le lien « Mot de passe oublié ? » garde l’adresse et efface le mot de passe de la mémoire', () => {
    const { state } = mount();
    type($(root, '#email'), 'joueur@example.invalid');
    type($(root, '#password'), 'secret-test-1');
    $<HTMLButtonElement>(root, '#forgot').click();
    expect($(root, 'h1').textContent).toBe('Mot de passe oublié');
    expect($<HTMLInputElement>(root, '#email').value).toBe('joueur@example.invalid');
    expect(state.password).toBe('');
    expect(root.querySelector('#password')).toBeNull();
  });

  it('n’est pas proposé sur l’écran d’inscription', () => {
    mount();
    $<HTMLButtonElement>(root, '#switch').click();
    expect(root.querySelector('#forgot')).toBeNull();
  });

  it('envoie la demande et affiche un message NEUTRE (ne révèle pas si le compte existe)', async () => {
    const { account } = mount();
    $<HTMLButtonElement>(root, '#forgot').click();
    type($(root, '#email'), '  inconnu@example.invalid ');
    submit('#forgot-form');
    await flush();
    expect(account.resetRequests).toEqual(['inconnu@example.invalid']);
    expect($(root, '#reset-sent').textContent).toContain('Si un compte existe pour inconnu@example.invalid');
    expect(errorText()).toBe('');
  });

  it('refuse une adresse invalide sans appeler le serveur', async () => {
    const { account } = mount();
    $<HTMLButtonElement>(root, '#forgot').click();
    type($(root, '#email'), 'pas-une-adresse');
    submit('#forgot-form');
    await flush();
    expect(account.resetRequests).toEqual([]);
    expect(errorText()).toBe('Saisis une adresse e-mail valide.');
  });

  it('freine les envois répétés : pas de second appel avant le délai, puis autorisé', async () => {
    const { account, clock } = mount();
    $<HTMLButtonElement>(root, '#forgot').click();
    type($(root, '#email'), 'joueur@example.invalid');
    submit('#forgot-form');
    await flush();
    clock.t += RESET_COOLDOWN_MS - 1;
    submit('#forgot-form');
    await flush();
    expect(account.resetRequests).toHaveLength(1);
    expect(errorText()).toContain('Trop de demandes');
    clock.t += 1;
    submit('#forgot-form');
    await flush();
    expect(account.resetRequests).toHaveLength(2);
  });

  it('traduit la limite de débit du serveur et garde l’adresse saisie', async () => {
    const account = new MockAccountAdapter();
    account.requestPasswordReset = async () => {
      throw { code: 'over_email_send_rate_limit', message: 'email rate limit exceeded' };
    };
    mount(account);
    $<HTMLButtonElement>(root, '#forgot').click();
    type($(root, '#email'), 'joueur@example.invalid');
    submit('#forgot-form');
    await flush();
    expect(errorText()).toContain('Trop de demandes');
    expect(root.querySelector('#reset-sent')).toBeNull();
    expect($<HTMLInputElement>(root, '#email').value).toBe('joueur@example.invalid');
  });

  it('garde l’adresse et le message lors d’un changement de langue', async () => {
    const { i18n } = mount();
    $<HTMLButtonElement>(root, '#forgot').click();
    type($(root, '#email'), 'joueur@example.invalid');
    submit('#forgot-form');
    await flush();
    i18n.setLocale('en');
    expect($(root, 'h1').textContent).toBe('Forgot password');
    expect($(root, '#reset-sent').textContent).toContain('If an account exists for joueur@example.invalid');
    expect($<HTMLInputElement>(root, '#email').value).toBe('joueur@example.invalid');
  });

  it('échappe l’adresse affichée (pas d’injection HTML)', () => {
    const state = { ...initialAuthState(), kind: 'forgot' as const, email: '"><img src=x>', resetSentTo: '<img src=x onerror=alert(1)>@x.invalid' };
    const noop = () => {};
    renderAuth(root, { i18n: createI18n('fr'), account: new MockAccountAdapter(), state, onLocaleChange: noop, onBack: noop, onSignedIn: noop, rerender: noop });
    expect(root.querySelector('img')).toBeNull();
    expect($(root, '#reset-sent').textContent).toContain('<img src=x onerror=alert(1)>@x.invalid');
    expect($<HTMLInputElement>(root, '#email').value).toBe('"><img src=x>');
  });

  it('mode simulé : le bouton « simuler le lien » ouvre une session de réinitialisation', async () => {
    const { account } = mount();
    $<HTMLButtonElement>(root, '#forgot').click();
    expect(root.querySelector('#simulate-link')).toBeNull(); // pas avant la demande
    type($(root, '#email'), 'joueur@example.invalid');
    submit('#forgot-form');
    await flush();
    $<HTMLButtonElement>(root, '#simulate-link').click();
    expect(account.isPasswordRecovery()).toBe(true);
    expect((await account.getSession())?.email).toBe('joueur@example.invalid');
  });
});

describe('écran « nouveau mot de passe »', () => {
  async function mount(account = new MockAccountAdapter()) {
    await account.requestPasswordReset('joueur@example.invalid');
    account.simulateRecoveryLink();
    const i18n = createI18n('fr');
    const state = initialResetPasswordState();
    const calls = { done: 0, cancel: 0 };
    const render = () =>
      renderResetPassword(root, {
        i18n,
        account,
        state,
        onLocaleChange: (l) => i18n.setLocale(l),
        onDone: () => calls.done++,
        onCancel: () => calls.cancel++,
        rerender: render,
      });
    i18n.subscribe(render);
    render();
    return { i18n, state, account, calls };
  }

  it('refuse un mot de passe trop court sans appeler le serveur', async () => {
    const { account, calls } = await mount();
    type($(root, '#new-password'), 'court');
    type($(root, '#confirm-password'), 'court');
    submit('#reset-form');
    await flush();
    expect(errorText()).toBe('Mot de passe trop faible.');
    expect(account.isPasswordRecovery()).toBe(true);
    expect(calls.done).toBe(0);
  });

  it('refuse deux saisies différentes et les conserve', async () => {
    const { calls } = await mount();
    type($(root, '#new-password'), 'nouveau-mdp-1');
    type($(root, '#confirm-password'), 'nouveau-mdp-2');
    submit('#reset-form');
    await flush();
    expect(errorText()).toBe('Les deux mots de passe ne correspondent pas.');
    expect($<HTMLInputElement>(root, '#new-password').value).toBe('nouveau-mdp-1');
    expect($<HTMLInputElement>(root, '#confirm-password').value).toBe('nouveau-mdp-2');
    expect(calls.done).toBe(0);
  });

  it('enregistre le mot de passe, termine la réinitialisation et efface la mémoire', async () => {
    const { account, state, calls } = await mount();
    type($(root, '#new-password'), 'nouveau-mdp-1');
    type($(root, '#confirm-password'), 'nouveau-mdp-1');
    submit('#reset-form');
    await flush();
    expect(calls.done).toBe(1);
    expect(account.isPasswordRecovery()).toBe(false);
    expect(state.password).toBe('');
    expect(state.confirm).toBe('');
  });

  it('les mots de passe ne sont jamais écrits dans le HTML', async () => {
    const { i18n } = await mount();
    type($(root, '#new-password'), 'secret-unique-42');
    i18n.setLocale('en'); // nouveau rendu
    expect(root.innerHTML).not.toContain('secret-unique-42');
    expect($<HTMLInputElement>(root, '#new-password').value).toBe('secret-unique-42');
  });

  it('lien expiré pendant la saisie : message clair, saisie conservée', async () => {
    const account = new MockAccountAdapter();
    account.updatePassword = async () => {
      throw { name: 'AuthSessionMissingError', message: 'Auth session missing!' };
    };
    await mount(account);
    type($(root, '#new-password'), 'nouveau-mdp-1');
    type($(root, '#confirm-password'), 'nouveau-mdp-1');
    submit('#reset-form');
    await flush();
    expect(errorText()).toContain('Ce lien n’est plus valable');
    expect($<HTMLInputElement>(root, '#new-password').value).toBe('nouveau-mdp-1');
  });

  it('même mot de passe que l’ancien : erreur du serveur traduite', async () => {
    const account = new MockAccountAdapter();
    account.updatePassword = async () => {
      throw { code: 'same_password', message: 'New password should be different from the old password.' };
    };
    await mount(account);
    type($(root, '#new-password'), 'ancien-mdp-1');
    type($(root, '#confirm-password'), 'ancien-mdp-1');
    submit('#reset-form');
    await flush();
    expect(errorText()).toBe('Choisis un mot de passe différent de l’ancien.');
  });

  it('« Annuler » efface la saisie et prévient le contrôleur', async () => {
    const { state, calls } = await mount();
    type($(root, '#new-password'), 'nouveau-mdp-1');
    $<HTMLButtonElement>(root, '#cancel').click();
    expect(calls.cancel).toBe(1);
    expect(state.password).toBe('');
  });
});

describe('contournements et cas limites', () => {
  it('impossible de changer le mot de passe sans session de réinitialisation (mode simulé)', async () => {
    const account = new MockAccountAdapter();
    await expect(account.updatePassword('nouveau-mdp-1')).rejects.toThrow('not_authenticated');
    await account.signInWithPassword('joueur@example.invalid');
    await expect(account.updatePassword('nouveau-mdp-1')).rejects.toThrow('not_authenticated');
  });

  it('la déconnexion met fin à la session de réinitialisation', async () => {
    const account = new MockAccountAdapter();
    account.simulateRecoveryLink();
    await account.signOut();
    expect(account.isPasswordRecovery()).toBe(false);
  });

  it.each([
    ['over_email_send_rate_limit', 'rate_limited'],
    ['over_request_rate_limit', 'rate_limited'],
    ['same_password', 'same_password'],
    ['otp_expired', 'reset_link_invalid'],
    ['flow_state_expired', 'reset_link_invalid'],
    ['session_not_found', 'not_authenticated'],
  ])('code Supabase %s → %s', (code, expected) => {
    expect(errorCode({ code, message: 'raw' })).toBe(expected);
  });

  it('les erreurs métier du jeu restent reconnues', () => {
    expect(errorCode(new AccountError('password_mismatch'))).toBe('password_mismatch');
  });
});

describe('lecture de l’adresse de retour', () => {
  it.each([
    ['#access_token=x&refresh_token=y&type=recovery', '', { recovery: true, error: null }],
    ['#access_token=x&type=signup', '', { recovery: false, error: null }],
    ['#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid', '', { recovery: false, error: 'reset_link_invalid' }],
    ['', '?error=access_denied&error_code=otp_expired', { recovery: false, error: 'reset_link_invalid' }],
    ['', '', { recovery: false, error: null }],
    ['#type=recovery&error=access_denied', '', { recovery: false, error: 'reset_link_invalid' }],
    // Google : connexion annulée ou refusée par le joueur → pas un lien e-mail expiré.
    ['', '?error=access_denied&error_description=The+user+denied+the+request', { recovery: false, error: 'oauth_failed' }],
    ['#error=server_error&error_description=Unable+to+exchange+external+code', '', { recovery: false, error: 'oauth_failed' }],
  ])('%s %s', (hash, search, expected) => {
    expect(parseAuthRedirect(hash, search)).toEqual(expected);
  });
});
