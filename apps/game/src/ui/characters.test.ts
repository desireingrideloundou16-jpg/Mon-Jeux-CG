// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import { AccountError } from '../account/errors';
import { MockAccountAdapter } from '../account/mockAdapter';
import type { PlayerProfile, StarterCharacter } from '../account/types';
import { createI18n } from '../i18n';
import { characterPickerHtml } from './characterPicker';
import { initialChooseCharacterState, loadCharacters, renderChooseCharacter, type ChooseCharacterContext } from './chooseCharacter';
import { renderHome } from './home';

const $ = <T extends Element>(root: HTMLElement, sel: string) => root.querySelector<T>(sel)!;
const flush = () => new Promise((r) => setTimeout(r, 0));
const pick = (root: HTMLElement, key: string) => {
  const input = $<HTMLInputElement>(root, `input[name="avatar"][value="${key}"]`);
  input.checked = true;
  input.dispatchEvent(new Event('change', { bubbles: true }));
};
const submit = (root: HTMLElement) => $<HTMLFormElement>(root, '#character-form').dispatchEvent(new Event('submit', { cancelable: true }));
const errorText = (root: HTMLElement) => $(root, '.form-error[role="alert"]').textContent!.trim();

let root: HTMLElement;
beforeEach(() => {
  document.body.innerHTML = '<div id="app"></div>';
  root = document.getElementById('app')!;
});

async function signedInAccount() {
  const account = new MockAccountAdapter();
  await account.signInWithPassword('joueur@example.invalid');
  const profile = await account.createMyProfile({ pseudonym: 'Joueur_1', regionCode: 'CE', locale: 'fr', avatarKey: 'mock-avatar-1' });
  return { account, profile };
}

async function mount(account: MockAccountAdapter, profile: PlayerProfile) {
  const i18n = createI18n('fr');
  const saved: PlayerProfile[] = [];
  let back = 0;
  const ctx: ChooseCharacterContext = {
    i18n,
    account,
    state: initialChooseCharacterState(profile.avatarKey),
    profile,
    onLocaleChange: (l) => i18n.setLocale(l),
    onSaved: (p) => saved.push(p),
    onBack: () => back++,
    rerender: () => renderChooseCharacter(root, ctx),
  };
  i18n.subscribe(ctx.rerender);
  await loadCharacters(ctx);
  return { ctx, i18n, saved, back: () => back };
}

describe('sélection du personnage par le joueur', () => {
  it('affiche les personnages actifs avec nom et description ; le personnage actuel est présélectionné', async () => {
    const { account, profile } = await signedInAccount();
    await mount(account, profile);
    const options = root.querySelectorAll('input[name="avatar"]');
    expect(options).toHaveLength(3);
    expect($(root, '.avatar-name').textContent).toBe('Personnage fictif 1');
    expect($(root, '.avatar-desc').textContent).toBe('Exemple du mode simulé.');
    expect($<HTMLInputElement>(root, 'input[name="avatar"]:checked').value).toBe('mock-avatar-1');
    // Sans visuel : silhouette neutre, pas d'image inventée.
    expect(root.querySelector('img.avatar-face')).toBeNull();
    expect($<HTMLButtonElement>(root, 'button[type="submit"]').disabled).toBe(true);
  });

  it('sélectionne puis confirme : le profil est mis à jour et conservé (nouvelle lecture)', async () => {
    const { account, profile } = await signedInAccount();
    const { saved } = await mount(account, profile);
    pick(root, 'mock-avatar-3');
    expect($<HTMLButtonElement>(root, 'button[type="submit"]').disabled).toBe(false);
    submit(root);
    await flush();
    expect(saved).toHaveLength(1);
    expect(saved[0]!.avatarKey).toBe('mock-avatar-3');
    expect((await account.getMyProfile())!.avatarKey).toBe('mock-avatar-3');
    // Le reste du profil est inchangé.
    expect(saved[0]).toMatchObject({ pseudonym: 'Joueur_1', regionCode: 'CE' });
  });

  it('garde la sélection lors d’un changement de langue', async () => {
    const { account, profile } = await signedInAccount();
    const { i18n } = await mount(account, profile);
    pick(root, 'mock-avatar-2');
    i18n.setLocale('en');
    expect($(root, 'h1').textContent).toBe('Choose your character');
    expect($(root, '.avatar-name').textContent).toBe('Placeholder character 1');
    expect($<HTMLInputElement>(root, 'input[name="avatar"]:checked').value).toBe('mock-avatar-2');
  });

  it('personnage désactivé pendant le choix : refus serveur, message clair, liste rechargée', async () => {
    const { account, profile } = await signedInAccount();
    const { saved } = await mount(account, profile);
    pick(root, 'mock-avatar-2');
    account.retireCharacter('mock-avatar-2'); // désactivé depuis le back-office entre-temps
    submit(root);
    await flush();
    await flush();
    expect(saved).toHaveLength(0);
    expect(errorText(root)).toBe('Ce personnage n’est pas disponible.');
    expect(root.querySelector('input[value="mock-avatar-2"]')).toBeNull();
    expect((await account.getMyProfile())!.avatarKey).toBe('mock-avatar-1');
  });

  it('personnage actuel retiré du catalogue : profil intact, invitation à en choisir un autre', async () => {
    const { account, profile } = await signedInAccount();
    account.retireCharacter('mock-avatar-1');
    await mount(account, profile);
    expect($(root, '.notice').textContent).toContain('n’est plus proposé');
    expect($(root, '.notice').textContent).toContain('progression sont conservés');
    expect((await account.getMyProfile())).toMatchObject({ pseudonym: 'Joueur_1', avatarKey: 'mock-avatar-1' });
    pick(root, 'mock-avatar-2');
    submit(root);
    await flush();
    expect((await account.getMyProfile())!.avatarKey).toBe('mock-avatar-2');
  });

  it('erreur réseau au chargement : message et bouton « Réessayer »', async () => {
    const { account, profile } = await signedInAccount();
    const real = account.listStarterAvatars.bind(account);
    let fail = true;
    account.listStarterAvatars = async () => {
      if (fail) throw new TypeError('Failed to fetch');
      return real();
    };
    await mount(account, profile);
    expect(errorText(root)).toBe('Impossible de charger les personnages. Vérifie ta connexion.');
    fail = false;
    $<HTMLButtonElement>(root, '#retry').click();
    await flush();
    expect(root.querySelectorAll('input[name="avatar"]')).toHaveLength(3);
  });

  it('erreur réseau à l’enregistrement : message générique (rien de technique), sélection conservée', async () => {
    const { account, profile } = await signedInAccount();
    account.changeMyAvatar = async () => {
      throw new TypeError('Failed to fetch: ECONNRESET 10.0.0.1');
    };
    await mount(account, profile);
    pick(root, 'mock-avatar-2');
    submit(root);
    await flush();
    expect(errorText(root)).toBe('Une erreur est survenue. Réessaie dans un instant.');
    expect(root.innerHTML).not.toContain('ECONNRESET');
    expect($<HTMLInputElement>(root, 'input[name="avatar"]:checked').value).toBe('mock-avatar-2');
  });

  it('« Retour » ne modifie rien', async () => {
    const { account, profile } = await signedInAccount();
    const m = await mount(account, profile);
    pick(root, 'mock-avatar-2');
    $<HTMLButtonElement>(root, '#back').click();
    expect(m.back()).toBe(1);
    expect((await account.getMyProfile())!.avatarKey).toBe('mock-avatar-1');
  });
});

describe('contournements (mode simulé ; le serveur est testé dans supabase/tests)', () => {
  it('une clé inventée ou retirée est refusée, même appelée directement', async () => {
    const { account } = await signedInAccount();
    await expect(account.changeMyAvatar('inexistant')).rejects.toThrow('invalid_avatar');
    account.retireCharacter('mock-avatar-2');
    await expect(account.changeMyAvatar('mock-avatar-2')).rejects.toThrow('invalid_avatar');
    await expect(account.createMyProfile({ pseudonym: 'X_123', regionCode: 'CE', locale: 'fr', avatarKey: 'mock-avatar-2' })).rejects.toThrow();
  });

  it('sans session ou sans profil : refus', async () => {
    const account = new MockAccountAdapter();
    await expect(account.changeMyAvatar('mock-avatar-1')).rejects.toThrow(AccountError);
    await account.signInWithPassword('a@b.invalid');
    await expect(account.changeMyAvatar('mock-avatar-1')).rejects.toThrow('profile_not_found');
  });

  it('les textes venant du catalogue sont échappés (pas d’injection HTML)', () => {
    const evil: StarterCharacter = {
      key: 'k"><img src=x>',
      name: { fr: '<img src=x onerror=alert(1)>', en: null },
      description: { fr: '<script>alert(1)</script>', en: null },
      presentation: null,
      imageUrl: 'https://x.invalid/a.webp" onerror="alert(1)',
    };
    root.innerHTML = characterPickerHtml(createI18n('fr'), [evil], '');
    expect(root.querySelectorAll('img')).toHaveLength(1); // seulement le portrait
    expect(root.querySelector('img')!.getAttribute('onerror')).toBeNull();
    expect(root.querySelector('script')).toBeNull();
    expect($(root, '.avatar-name').textContent).toBe('<img src=x onerror=alert(1)>');
  });

  it('nom manquant dans la langue : repli sur l’autre langue puis sur « Personnage n »', () => {
    const c = (fr: string | null, en: string | null): StarterCharacter => ({ key: 'a', name: { fr, en }, description: { fr: null, en: null }, presentation: null, imageUrl: null });
    root.innerHTML = characterPickerHtml(createI18n('en'), [c('Nom FR', null), c(null, null)], '');
    const names = [...root.querySelectorAll('.avatar-name')].map((n) => n.textContent);
    expect(names).toEqual(['Nom FR', 'Character 2']);
  });
});

describe('accueil', () => {
  const base = {
    mode: 'mock' as const, notice: null, onLocaleChange: () => {}, onSignIn: () => {}, onSignOut: () => {},
    adventure: { available: false, resume: false, lives: null }, onContinue: () => {},
  };
  const profile: PlayerProfile = { pseudonym: 'Joueur_1', regionCode: 'CE', locale: 'fr', avatarKey: 'k' };

  it('affiche le personnage actuel et le bouton de changement', () => {
    let clicked = 0;
    renderHome(root, { ...base, i18n: createI18n('fr'), profile, character: { name: 'Personnage fictif 1', unavailable: false }, onChangeCharacter: () => clicked++ });
    expect(root.textContent).toContain('Personnage : Personnage fictif 1');
    $<HTMLButtonElement>(root, '#change-character').click();
    expect(clicked).toBe(1);
  });

  it('personnage indisponible : message de secours, profil toujours affiché', () => {
    renderHome(root, { ...base, i18n: createI18n('fr'), profile, character: { name: null, unavailable: true }, onChangeCharacter: () => {} });
    expect(root.textContent).toContain('Joueur_1');
    expect($(root, '.notice').textContent).toContain('n’est plus proposé');
  });

  it('catalogue non chargé (erreur réseau) : l’accueil reste utilisable, sans message', () => {
    renderHome(root, { ...base, i18n: createI18n('fr'), profile, character: null, onChangeCharacter: () => {} });
    expect(root.querySelector('.notice')).toBeNull();
    expect(root.querySelector('#change-character')).not.toBeNull();
  });

  it('non connecté : pas de bouton de personnage', () => {
    renderHome(root, { ...base, i18n: createI18n('fr'), profile: null, character: null, onChangeCharacter: () => {} });
    expect(root.querySelector('#change-character')).toBeNull();
  });

  it('mode simulé : aventure indisponible, expliquée ; aucune vie inventée', () => {
    renderHome(root, { ...base, i18n: createI18n('fr'), profile, character: null, onChangeCharacter: () => {} });
    expect($<HTMLButtonElement>(root, '#continue').disabled).toBe(true);
    expect(root.textContent).toContain('npm run dev:game:local');
    expect(root.querySelectorAll('.stat dd')[2]!.textContent).toBe('—');
  });

  it('moteur branché : vies réelles, reprise de la partie en cours', () => {
    let continued = 0;
    renderHome(root, {
      ...base, i18n: createI18n('fr'), profile, character: null, onChangeCharacter: () => {},
      adventure: { available: true, resume: true, lives: { current: 2, max: 3, next_life_at: null, server_now: '' } },
      onContinue: () => continued++,
    });
    const button = $<HTMLButtonElement>(root, '#continue');
    expect(button.disabled).toBe(false);
    expect(button.textContent).toBe('Reprendre ma partie en cours');
    expect(root.textContent).toContain('2/3');
    button.click();
    expect(continued).toBe(1);
  });
});
