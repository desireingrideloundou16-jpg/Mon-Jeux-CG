/**
 * Couche native : fonctions de l'application Android (Capacitor, `apps/android`) utilisées par
 * le MÊME code de jeu que le navigateur. Dans un navigateur, `window.Capacitor` est absent et
 * toutes ces fonctions retombent sur le comportement web : le build web ne change pas et
 * n'embarque aucun module Capacitor (les plugins natifs sont exposés par l'application
 * elle-même via `window.Capacitor.Plugins`).
 *
 * Plugins natifs attendus (installés dans apps/android) : App, Browser, Network, SplashScreen,
 * StatusBar, et JccAds (pont publicitaire, sans régie tant qu'aucune n'est choisie).
 */
import type { AndroidAdsBridge } from '../ads/androidBridge';

interface Listener {
  remove(): Promise<void> | void;
}
interface AppPlugin {
  addListener(event: 'backButton', cb: (e: { canGoBack: boolean }) => void): Promise<Listener>;
  addListener(event: 'appStateChange', cb: (e: { isActive: boolean }) => void): Promise<Listener>;
  addListener(event: 'appUrlOpen', cb: (e: { url: string }) => void): Promise<Listener>;
  getInfo(): Promise<{ id: string; name: string; version: string; build: string }>;
  getLaunchUrl(): Promise<{ url: string } | undefined>;
  minimizeApp(): Promise<void>;
}
interface BrowserPlugin {
  open(o: { url: string; presentationStyle?: 'fullscreen' | 'popover' }): Promise<void>;
  close?(): Promise<void>;
}
interface NetworkPlugin {
  getStatus(): Promise<{ connected: boolean; connectionType: string }>;
  addListener(event: 'networkStatusChange', cb: (s: { connected: boolean; connectionType: string }) => void): Promise<Listener>;
}
interface SplashPlugin {
  hide(o?: { fadeOutDuration?: number }): Promise<void>;
}
interface StatusBarPlugin {
  setBackgroundColor?(o: { color: string }): Promise<void>;
  setStyle(o: { style: 'DARK' | 'LIGHT' | 'DEFAULT' }): Promise<void>;
}
/** Plugin natif du pont publicitaire (apps/android, JccAdsPlugin). */
export interface JccAdsPlugin {
  getProvider(): Promise<{ provider: string | null }>;
  initialize: AndroidAdsBridge['initialize'];
  showRewarded: AndroidAdsBridge['showRewarded'];
  showInterstitial: AndroidAdsBridge['showInterstitial'];
  showBanner: AndroidAdsBridge['showBanner'];
  hideBanner: AndroidAdsBridge['hideBanner'];
}

interface CapacitorGlobal {
  isNativePlatform?(): boolean;
  getPlatform?(): string;
  isPluginAvailable?(name: string): boolean;
  Plugins?: {
    App?: AppPlugin;
    Browser?: BrowserPlugin;
    Network?: NetworkPlugin;
    SplashScreen?: SplashPlugin;
    StatusBar?: StatusBarPlugin;
    JccAds?: JccAdsPlugin;
  };
}

declare global {
  interface Window {
    Capacitor?: CapacitorGlobal;
  }
}

type W = Pick<Window, 'Capacitor'> | undefined;

/** Application Android native (et non un navigateur, même mobile). */
export function isNativeAndroid(w: W = globalThis.window): boolean {
  const cap = w?.Capacitor;
  return !!cap?.isNativePlatform?.() && cap.getPlatform?.() === 'android';
}

function plugins(w: W = globalThis.window) {
  return isNativeAndroid(w) ? (w!.Capacitor!.Plugins ?? {}) : {};
}

/**
 * Adresse de retour des liens d'authentification (e-mail, Google). Navigateur : l'origine du
 * site. Application : lien profond `<identifiant de l'application>://auth`, déclaré dans le
 * manifeste Android et à autoriser dans Supabase (Auth → URL Configuration → Redirect URLs).
 */
export async function authRedirectUrl(w: W = globalThis.window): Promise<string> {
  const app = plugins(w).App;
  if (!app) return location.origin;
  try {
    return `${(await app.getInfo()).id}://auth`;
  } catch {
    return location.origin;
  }
}

/**
 * Lien externe (source d'une photo, page d'information, connexion Google) : onglet du navigateur
 * dans l'application (Custom Tabs), jamais dans la vue du jeu. Navigateur : nouvel onglet.
 */
export async function openExternal(url: string, w: (Pick<Window, 'Capacitor'> & Partial<Pick<Window, 'open'>>) | undefined = globalThis.window): Promise<void> {
  if (!/^https:\/\//i.test(url)) return; // uniquement des adresses https
  const browser = plugins(w).Browser;
  if (browser) {
    await browser.open({ url });
    return;
  }
  w?.open?.(url, '_blank', 'noopener,noreferrer');
}

/** Ferme l'onglet ouvert par `openExternal` (retour de la connexion Google), si possible. */
export async function closeExternal(w: W = globalThis.window) {
  await plugins(w).Browser?.close?.().catch(() => undefined);
}

export interface NativeHooks {
  /**
   * Bouton Retour d'Android. Renvoie true si le jeu l'a traité (écran précédent, fermeture d'un
   * dialogue) ; sinon l'application passe en arrière-plan (jamais une fermeture brutale).
   */
  onBack(): boolean;
  /** Retour au premier plan après une pause : relire l'état serveur (vies, partie en cours). */
  onResume(): void;
  /** Lien profond reçu (retour de connexion, lien d'e-mail). */
  onUrlOpen(url: string): void;
}

/**
 * Branche les fonctions natives sur le jeu. Sans effet dans un navigateur.
 * - bouton Retour → navigation du jeu ;
 * - premier plan / arrière-plan → reprise (le son et la scène 3D se mettent déjà en pause
 *   sur `visibilitychange`, déclenché aussi par la vue Android) ;
 * - réseau → évènements `online` / `offline` du jeu, d'après l'état réel d'Android ;
 * - liens externes (`a[target=_blank]`) → navigateur intégré ;
 * - pont publicitaire → `window.JccAndroidAds` seulement si une régie est intégrée.
 */
export async function installNative(hooks: NativeHooks, w: (Window & typeof globalThis) | undefined = globalThis.window) {
  if (!w || !isNativeAndroid(w)) return false;
  const p = plugins(w);
  await p.App?.addListener('backButton', () => {
    if (!hooks.onBack()) void p.App?.minimizeApp();
  });
  await p.App?.addListener('appStateChange', ({ isActive }) => {
    if (isActive) hooks.onResume();
  });
  await p.App?.addListener('appUrlOpen', ({ url }) => hooks.onUrlOpen(url));
  const launch = await p.App?.getLaunchUrl().catch(() => undefined);
  if (launch?.url) hooks.onUrlOpen(launch.url);

  if (p.Network) {
    let connected = (await p.Network.getStatus().catch(() => ({ connected: true }))).connected;
    if (!connected) w.dispatchEvent(new Event('offline'));
    await p.Network.addListener('networkStatusChange', (s) => {
      if (s.connected === connected) return;
      connected = s.connected;
      w.dispatchEvent(new Event(connected ? 'online' : 'offline'));
    });
  }

  w.document.addEventListener('click', (e) => {
    const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
    if (!a || !/^https:\/\//i.test(a.href) || new URL(a.href).origin === w.location.origin) return;
    e.preventDefault();
    void openExternal(a.href, w);
  }, true);

  await installAdsBridge(w);
  await p.StatusBar?.setStyle({ style: 'DARK' }).catch(() => undefined);
  return true;
}

/** Expose le plugin publicitaire natif au service publicitaire, uniquement s'il a une régie. */
export async function installAdsBridge(w: Window & typeof globalThis) {
  const ads = plugins(w).JccAds;
  if (!ads) return false;
  const provider = (await ads.getProvider().catch(() => ({ provider: null }))).provider;
  if (!provider) return false; // aucune régie intégrée : aucune publicité
  w.JccAndroidAds = {
    provider,
    initialize: (o) => ads.initialize(o),
    showRewarded: (o) => ads.showRewarded(o),
    showInterstitial: (o) => ads.showInterstitial(o),
    showBanner: (o) => ads.showBanner(o),
    hideBanner: (o) => ads.hideBanner(o),
  };
  return true;
}

/** Masque l'écran de démarrage natif une fois la première vue du jeu affichée. */
export async function hideSplash(w: W = globalThis.window) {
  await plugins(w).SplashScreen?.hide({ fadeOutDuration: 200 }).catch(() => undefined);
}
