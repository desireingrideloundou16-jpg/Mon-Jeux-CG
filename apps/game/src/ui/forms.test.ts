// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import { AccountError } from '../account/errors';
import { MockAccountAdapter } from '../account/mockAdapter';
import type { AccountAdapter } from '../account/types';
import { createI18n } from '../i18n';
import { initialAuthState, renderAuth } from './auth';
import { initialProfileState, renderCreateProfile } from './createProfile';

/** Saisie comme un utilisateur : valeur + événement `input`/`change`. */
function type(el: HTMLInputElement | HTMLSelectElement, value: string, event = 'input') {
  el.value = value;
  el.dispatchEvent(new Event(event, { bubbles: true }));
}
const $ = <T extends Element>(root: HTMLElement, sel: string) => root.querySelector<T>(sel)!;
const flush = () => new Promise((r) => setTimeout(r, 0));

let root: HTMLElement;
beforeEach(() => {
  document.body.innerHTML = '<div id="app"></div>';
  root = document.getElementById('app')!;
});

describe('écran de connexion : aucune perte de saisie', () => {
  function mount(account: AccountAdapter) {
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
      });
    i18n.subscribe(render);
    render();
    return { i18n, state };
  }

  it('garde e-mail et mot de passe lors d’un changement de langue', () => {
    mount(new MockAccountAdapter());
    type($(root, '#email'), 'joueur@example.invalid');
    type($(root, '#password'), 'motdepasse-test');
    type($(root, '#lang'), 'en', 'change');
    expect($(root, 'h1').textContent).toBe('Sign in');
    expect($<HTMLInputElement>(root, '#email').value).toBe('joueur@example.invalid');
    expect($<HTMLInputElement>(root, '#password').value).toBe('motdepasse-test');
  });

  it('garde la saisie après une erreur serveur', async () => {
    const account = new MockAccountAdapter();
    account.signInWithPassword = async () => {
      throw new AccountError('invalid_credentials');
    };
    mount(account);
    type($(root, '#email'), 'joueur@example.invalid');
    type($(root, '#password'), 'mauvais-mdp');
    $<HTMLFormElement>(root, '#auth-form').dispatchEvent(new Event('submit', { cancelable: true }));
    await flush();
    expect($(root, '.form-error').textContent).toBe('Adresse e-mail ou mot de passe incorrect.');
    expect($<HTMLInputElement>(root, '#email').value).toBe('joueur@example.invalid');
    expect($<HTMLInputElement>(root, '#password').value).toBe('mauvais-mdp');
  });

  it('n’écrit jamais le mot de passe dans le HTML', () => {
    mount(new MockAccountAdapter());
    type($(root, '#password'), 'secret-de-test');
    type($(root, '#lang'), 'en', 'change');
    expect(root.innerHTML).not.toContain('secret-de-test');
  });

  it('efface le mot de passe en mémoire après une connexion réussie', async () => {
    const { state } = mount(new MockAccountAdapter());
    type($(root, '#email'), 'joueur@example.invalid');
    type($(root, '#password'), 'bon-mdp-test');
    $<HTMLFormElement>(root, '#auth-form').dispatchEvent(new Event('submit', { cancelable: true }));
    await flush();
    expect(state.password).toBe('');
  });
});

describe('création de profil : aucune perte de saisie', () => {
  async function mount(account: AccountAdapter) {
    const i18n = createI18n('fr');
    const state = initialProfileState('fr');
    state.avatars = await account.listStarterAvatars();
    const created: unknown[] = [];
    const render = () =>
      renderCreateProfile(root, {
        i18n,
        account,
        state,
        onLocaleChange: (l) => i18n.setLocale(l),
        onCreated: (p) => created.push(p),
        onSignOut: () => {},
        rerender: render,
      });
    i18n.subscribe(render);
    render();
    return { i18n, state, created };
  }
  function fill() {
    type($(root, '#pseudonym'), 'Ngozi_237');
    type($(root, '#region'), 'LT', 'change');
    const avatar = $<HTMLInputElement>(root, 'input[name="avatar"][value="mock-avatar-2"]');
    avatar.checked = true;
    avatar.dispatchEvent(new Event('change', { bubbles: true }));
  }
  function expectFilled() {
    expect($<HTMLInputElement>(root, '#pseudonym').value).toBe('Ngozi_237');
    expect($<HTMLSelectElement>(root, '#region').value).toBe('LT');
    expect($<HTMLInputElement>(root, 'input[name="avatar"]:checked').value).toBe('mock-avatar-2');
  }

  it('garde tous les champs lors d’un changement de langue (en-tête ou champ « langue »)', async () => {
    const account = new MockAccountAdapter();
    await account.signInWithPassword('joueur@example.invalid');
    await mount(account);
    fill();
    type($(root, '#lang'), 'en', 'change');
    expect($(root, 'h1').textContent).toBe('Create your profile');
    expectFilled();
    type($(root, '#locale'), 'fr', 'change');
    expect($(root, 'h1').textContent).toBe('Crée ton profil');
    expectFilled();
    expect($<HTMLSelectElement>(root, '#locale').value).toBe('fr');
  });

  it('garde tous les champs après un refus du serveur et affiche la raison', async () => {
    const account = new MockAccountAdapter();
    await account.signInWithPassword('joueur@example.invalid');
    account.createMyProfile = async () => {
      throw new Error('ERROR: pseudonym_taken');
    };
    const { created } = await mount(account);
    fill();
    $<HTMLFormElement>(root, '#profile-form').dispatchEvent(new Event('submit', { cancelable: true }));
    await flush();
    expect(created).toHaveLength(0);
    expect($(root, '.form-error').textContent).toBe('Ce pseudonyme est déjà pris.');
    expectFilled();
  });

  it('garde la saisie après une erreur de validation locale', async () => {
    const account = new MockAccountAdapter();
    await account.signInWithPassword('joueur@example.invalid');
    await mount(account);
    type($(root, '#pseudonym'), 'Ngozi_237');
    $<HTMLFormElement>(root, '#profile-form').dispatchEvent(new Event('submit', { cancelable: true }));
    await flush();
    expect($(root, '#region-msg').textContent).toBe('Choisis la région que tu représentes.');
    expect($<HTMLInputElement>(root, '#pseudonym').value).toBe('Ngozi_237');
  });

  it('échappe un pseudonyme malveillant (pas d’injection HTML)', async () => {
    const account = new MockAccountAdapter();
    await account.signInWithPassword('joueur@example.invalid');
    const { state } = await mount(account);
    state.values.pseudonym = '"><img src=x onerror=alert(1)>';
    type($(root, '#lang'), 'en', 'change');
    expect(root.querySelector('img')).toBeNull();
    expect($<HTMLInputElement>(root, '#pseudonym').value).toBe('"><img src=x onerror=alert(1)>');
  });
});

describe('adaptateur simulé : même comparaison que le serveur', () => {
  it('refuse les noms réservés accentués', async () => {
    const m = new MockAccountAdapter();
    expect(await m.isPseudonymAvailable('Ádmin')).toBe(false);
    expect(await m.isPseudonymAvailable('Suppört')).toBe(false);
  });
});
