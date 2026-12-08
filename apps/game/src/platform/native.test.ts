// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SupabaseAccountAdapter } from '../account/supabaseAdapter';
import { detectAdPlatform } from '../ads';
import { handleBack } from './back';
import { authRedirectUrl, installNative, isNativeAndroid, openExternal } from './native';

/**
 * Couche native de l'application Android, avec un DOUBLE de `window.Capacitor` (aucun appareil
 * ni émulateur dans cet environnement) : le code du jeu doit se comporter comme dans le
 * navigateur hors application, et utiliser les plugins natifs dans l'application.
 */
type Handler = (e: any) => void;
function fakeCapacitor(opts: { provider?: string | null; connected?: boolean; launchUrl?: string } = {}) {
  const handlers: Record<string, Handler[]> = {};
  const on = (event: string, cb: Handler) => {
    (handlers[event] ??= []).push(cb);
    return Promise.resolve({ remove: () => {} });
  };
  const plugins = {
    App: {
      addListener: vi.fn(on),
      getInfo: vi.fn(async () => ({ id: 'cm.jeuculture.provisoire.dev', name: 'Jeu', version: '0.1.0', build: '1' })),
      getLaunchUrl: vi.fn(async () => (opts.launchUrl ? { url: opts.launchUrl } : undefined)),
      minimizeApp: vi.fn(async () => {}),
    },
    Browser: { open: vi.fn(async () => {}), close: vi.fn(async () => {}) },
    Network: { getStatus: vi.fn(async () => ({ connected: opts.connected ?? true, connectionType: 'wifi' })), addListener: vi.fn(on) },
    SplashScreen: { hide: vi.fn(async () => {}) },
    StatusBar: { setStyle: vi.fn(async () => {}) },
    JccAds: {
      getProvider: vi.fn(async () => ({ provider: opts.provider ?? null })),
      initialize: vi.fn(), showRewarded: vi.fn(), showInterstitial: vi.fn(), showBanner: vi.fn(), hideBanner: vi.fn(),
    },
  };
  const cap = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: plugins };
  const fire = (event: string, e: unknown) => handlers[event]?.forEach((h) => h(e));
  return { cap, plugins, fire };
}

afterEach(() => {
  delete window.Capacitor;
  delete window.JccAndroidAds;
  document.body.innerHTML = '';
});

describe('navigateur (aucune application)', () => {
  it('aucun effet : adresse de retour = site, liens en nouvel onglet, plateforme publicitaire web', async () => {
    expect(isNativeAndroid()).toBe(false);
    expect(await installNative({ onBack: () => true, onResume: () => {}, onUrlOpen: () => {} })).toBe(false);
    expect(await authRedirectUrl()).toBe(location.origin);
    const open = vi.fn();
    await openExternal('https://example.org/source', { Capacitor: undefined, open } as never);
    expect(open).toHaveBeenCalledWith('https://example.org/source', '_blank', 'noopener,noreferrer');
    expect(detectAdPlatform()).toBe('web');
  });
  it('Capacitor présent mais pas Android natif : comportement web', () => {
    window.Capacitor = { isNativePlatform: () => false, getPlatform: () => 'web' };
    expect(isNativeAndroid()).toBe(false);
  });
});

describe('application Android', () => {
  it('bouton Retour : traité par le jeu, sinon passage en arrière-plan (jamais une fermeture)', async () => {
    const { cap, plugins, fire } = fakeCapacitor();
    window.Capacitor = cap;
    let handled = true;
    await installNative({ onBack: () => handled, onResume: () => {}, onUrlOpen: () => {} });
    fire('backButton', { canGoBack: false });
    expect(plugins.App.minimizeApp).not.toHaveBeenCalled();
    handled = false;
    fire('backButton', { canGoBack: false });
    expect(plugins.App.minimizeApp).toHaveBeenCalledTimes(1);
  });

  it('reprise au premier plan, lien profond reçu (y compris au lancement)', async () => {
    const { cap, fire } = fakeCapacitor({ launchUrl: 'cm.jeuculture.provisoire.dev://auth#type=signup' });
    window.Capacitor = cap;
    const resumed = vi.fn();
    const urls: string[] = [];
    await installNative({ onBack: () => true, onResume: resumed, onUrlOpen: (u) => urls.push(u) });
    fire('appStateChange', { isActive: false });
    expect(resumed).not.toHaveBeenCalled();
    fire('appStateChange', { isActive: true });
    expect(resumed).toHaveBeenCalledTimes(1);
    fire('appUrlOpen', { url: 'cm.jeuculture.provisoire.dev://auth?code=abc' });
    expect(urls).toEqual(['cm.jeuculture.provisoire.dev://auth#type=signup', 'cm.jeuculture.provisoire.dev://auth?code=abc']);
    expect(await authRedirectUrl()).toBe('cm.jeuculture.provisoire.dev://auth');
  });

  it('réseau : l’état réel d’Android déclenche les évènements hors ligne / en ligne du jeu', async () => {
    const { cap, fire } = fakeCapacitor({ connected: false });
    window.Capacitor = cap;
    const events: string[] = [];
    window.addEventListener('offline', () => events.push('offline'));
    window.addEventListener('online', () => events.push('online'));
    await installNative({ onBack: () => true, onResume: () => {}, onUrlOpen: () => {} });
    fire('networkStatusChange', { connected: false, connectionType: 'none' }); // inchangé : ignoré
    fire('networkStatusChange', { connected: true, connectionType: 'cellular' });
    expect(events).toEqual(['offline', 'online']);
  });

  it('liens externes : navigateur intégré, jamais dans la vue du jeu ; adresses non https ignorées', async () => {
    const { cap, plugins } = fakeCapacitor();
    window.Capacitor = cap;
    await installNative({ onBack: () => true, onResume: () => {}, onUrlOpen: () => {} });
    document.body.innerHTML = `<a id="ext" href="https://commons.wikimedia.org/x" target="_blank">source</a>`;
    const click = new MouseEvent('click', { bubbles: true, cancelable: true });
    document.getElementById('ext')!.dispatchEvent(click);
    expect(click.defaultPrevented).toBe(true);
    expect(plugins.Browser.open).toHaveBeenCalledWith({ url: 'https://commons.wikimedia.org/x' });
    // (les tests précédents ont aussi installé la couche native sur ce document : on compte après le clic)
    const opened = plugins.Browser.open.mock.calls.length;
    await openExternal('javascript:alert(1)');
    await openExternal('http://example.org');
    expect(plugins.Browser.open).toHaveBeenCalledTimes(opened);
  });

  it('publicité : sans régie intégrée, aucun pont exposé ; plateforme android (jamais de code web)', async () => {
    const { cap } = fakeCapacitor({ provider: null });
    window.Capacitor = cap;
    await installNative({ onBack: () => true, onResume: () => {}, onUrlOpen: () => {} });
    expect(window.JccAndroidAds).toBeUndefined();
    expect(detectAdPlatform()).toBe('android');
  });

  it('publicité : régie intégrée dans l’application → pont exposé au service publicitaire', async () => {
    const { cap } = fakeCapacitor({ provider: 'regie-test' });
    window.Capacitor = cap;
    await installNative({ onBack: () => true, onResume: () => {}, onUrlOpen: () => {} });
    expect(window.JccAndroidAds?.provider).toBe('regie-test');
  });
});

describe('bouton Retour : navigation existante du jeu', () => {
  it('ferme une fenêtre, puis utilise le bouton « Retour » de l’écran ; accueil → non traité', () => {
    document.body.innerHTML = `<div id="app"><button id="eco-back">Retour</button></div><dialog open id="d"></dialog>`;
    const dlg = document.getElementById('d') as HTMLDialogElement;
    dlg.close = vi.fn(() => dlg.removeAttribute('open'));
    const back = vi.fn();
    document.getElementById('eco-back')!.addEventListener('click', back);
    expect(handleBack(document, 'economy')).toBe(true);
    expect(dlg.close).toHaveBeenCalled();
    expect(back).not.toHaveBeenCalled();
    expect(handleBack(document, 'economy')).toBe(true);
    expect(back).toHaveBeenCalledTimes(1);
    expect(handleBack(document, 'home')).toBe(false);
  });
  it('pendant une question : demande d’abandon existante, jamais un abandon silencieux', () => {
    document.body.innerHTML = `<div id="app"><button id="quiz-abandon">Abandonner</button></div>`;
    const abandon = vi.fn();
    document.getElementById('quiz-abandon')!.addEventListener('click', abandon);
    expect(handleBack(document, 'quiz')).toBe(true);
    expect(abandon).toHaveBeenCalledTimes(1);
    document.body.innerHTML = `<div id="app"><p>Chargement</p></div>`;
    expect(handleBack(document, 'quiz')).toBe(true); // consommé, rien ne se passe
  });
});

describe('liens d’authentification reçus par l’application', () => {
  const adapter = () => {
    const a = new SupabaseAccountAdapter('https://exemple-test.supabase.co', 'cle-publique-test', {
      redirectUrl: async () => 'cm.jeuculture.provisoire.dev://auth',
      openExternal: vi.fn(async () => {}),
      closeExternal: vi.fn(async () => {}),
    });
    const setSession = vi.spyOn(a.client.auth, 'setSession').mockResolvedValue({ data: {}, error: null } as never);
    const exchange = vi.spyOn(a.client.auth, 'exchangeCodeForSession').mockResolvedValue({ data: {}, error: null } as never);
    return { a, setSession, exchange };
  };
  it('jetons du lien : session ouverte ; lien de réinitialisation : écran du nouveau mot de passe', async () => {
    const { a, setSession } = adapter();
    expect(await a.handleAuthRedirect('cm.jeuculture.provisoire.dev://auth#access_token=a1&refresh_token=r1&type=recovery')).toBe(true);
    expect(setSession).toHaveBeenCalledWith({ access_token: 'a1', refresh_token: 'r1' });
    expect(a.isPasswordRecovery()).toBe(true);
    expect(a.takeRedirectError()).toBeNull();
  });
  it('code (PKCE) échangé ; lien expiré ou Google annulé : erreur expliquée au joueur', async () => {
    const { a, exchange } = adapter();
    await a.handleAuthRedirect('cm.jeuculture.provisoire.dev://auth?code=c1');
    expect(exchange).toHaveBeenCalledWith('c1');
    await a.handleAuthRedirect('cm.jeuculture.provisoire.dev://auth#error=access_denied&error_code=otp_expired&type=recovery');
    expect(a.takeRedirectError()).toBe('reset_link_invalid');
    await a.handleAuthRedirect('cm.jeuculture.provisoire.dev://auth?error=access_denied');
    expect(a.takeRedirectError()).toBe('oauth_failed');
  });
  it('autre lien : ignoré', async () => {
    const { a, setSession } = adapter();
    expect(await a.handleAuthRedirect('https://example.org/auth#access_token=x&refresh_token=y')).toBe(false);
    expect(await a.handleAuthRedirect('pas une adresse')).toBe(false);
    expect(setSession).not.toHaveBeenCalled();
  });
  it('connexion Google : page ouverte hors de la vue du jeu, avec l’adresse de retour de l’application', async () => {
    const { a } = adapter();
    const oauth = vi.spyOn(a.client.auth, 'signInWithOAuth').mockResolvedValue({ data: { provider: 'google', url: 'https://exemple-test.supabase.co/auth/v1/authorize?x' }, error: null } as never);
    await a.signInWithGoogle();
    expect(oauth).toHaveBeenCalledWith({ provider: 'google', options: { redirectTo: 'cm.jeuculture.provisoire.dev://auth', skipBrowserRedirect: true } });
  });
});
