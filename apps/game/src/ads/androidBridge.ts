/**
 * Adaptateur publicitaire ANDROID : le SDK publicitaire natif de l'application Play Store,
 * appelé par un pont exposé par l'application (plugin natif). Le système web ne fonctionne PAS
 * dans l'application : vidéos, interstitielles et bannières sont affichées par le SDK natif,
 * pas par du code publicitaire chargé dans la vue web.
 *
 * L'application Android n'existe pas encore dans le dépôt : ce fichier fixe le CONTRAT que son
 * plugin natif devra respecter (voir docs/infrastructure/publicite-web-android.md). Tant que le
 * pont n'est pas présent, `installedAndroidBridge()` renvoie null et aucune publicité n'est affichée.
 *
 * Obligations du plugin natif (rappel) :
 * - appliquer le traitement transmis (enfants, âge de consentement, classification maximale,
 *   non personnalisé) AVANT toute requête publicitaire ;
 * - recueillir le consentement par la plateforme de consentement certifiée de la régie ;
 * - passer `sessionId` comme donnée personnalisée du rappel serveur signé (vérification côté
 *   serveur) ; ne JAMAIS créditer de récompense lui-même ;
 * - utiliser les identifiants de TEST de la régie tant que `mode` vaut « test » ;
 * - n'utiliser qu'un SDK autorisé par le programme Familles de Google Play si l'audience
 *   comprend des enfants.
 */
import type { AdDisplayScreen, DisplayPlacement, RewardedPlacement } from '@jcc/shared';
import type { AdProvider, AdProviderInit, InterstitialOutcome, RewardedOutcome } from './adProvider';

/** Contrat du plugin natif (méthodes asynchrones, arguments sérialisables). */
export interface AndroidAdsBridge {
  /** Régie intégrée dans l'application (identifiant identique à celui du serveur). */
  readonly provider: string;
  initialize(options: {
    mode: 'test' | 'production';
    childDirected: boolean;
    underAgeOfConsent: boolean;
    maxAdContentRating: 'G' | 'PG' | 'T' | 'MA';
    personalizedAllowed: boolean;
  }): Promise<{ ok: boolean }>;
  showRewarded(options: { placement: RewardedPlacement; sessionId: string }): Promise<{ outcome: RewardedOutcome; started: boolean; code?: string }>;
  showInterstitial(options: { sessionId: string }): Promise<{ outcome: InterstitialOutcome; code?: string }>;
  /** Bannière ancrée en bas : renvoie la hauteur occupée (dp) pour réserver la place dans la page. */
  showBanner(options: { screen: AdDisplayScreen }): Promise<{ shown: boolean; heightDp: number }>;
  hideBanner(options: { screen: AdDisplayScreen }): Promise<void>;
}

declare global {
  interface Window {
    /** Pont publicitaire injecté par l'application Android (absent dans un navigateur). */
    JccAndroidAds?: AndroidAdsBridge;
  }
}

/** Pont natif présent (application Android) ou null (navigateur). */
export function installedAndroidBridge(w: Pick<Window, 'JccAndroidAds'> | undefined = globalThis.window): AndroidAdsBridge | null {
  const b = w?.JccAndroidAds;
  return b && typeof b.provider === 'string' && b.provider && typeof b.showRewarded === 'function' ? b : null;
}

export function createAndroidAdProvider(bridge: AndroidAdsBridge): AdProvider {
  return {
    id: bridge.provider,
    platform: 'android',
    async init({ mode, treatment }: AdProviderInit) {
      try {
        return (await bridge.initialize({
          mode,
          childDirected: treatment.child_directed,
          underAgeOfConsent: treatment.under_age_of_consent,
          maxAdContentRating: treatment.max_ad_content_rating,
          personalizedAllowed: treatment.personalized_allowed,
        })).ok === true;
      } catch {
        return false;
      }
    },
    async showRewarded(placement, sessionId) {
      try {
        const r = await bridge.showRewarded({ placement, sessionId });
        return { outcome: r.outcome, started: r.started === true, code: r.code };
      } catch {
        return { outcome: 'error', started: false, code: 'bridge_error' };
      }
    },
    async showInterstitial(sessionId) {
      try {
        return await bridge.showInterstitial({ sessionId });
      } catch {
        return { outcome: 'error', code: 'bridge_error' };
      }
    },
    async display(kind: DisplayPlacement, screen, container) {
      // Natif Android : rendu par le SDK hors de la vue web, non pris en charge par ce pont (v1).
      if (kind !== 'banner') return { shown: false, dispose: () => {} };
      try {
        const r = await bridge.showBanner({ screen });
        if (!r.shown) return { shown: false, dispose: () => {} };
        // La bannière native est ancrée en bas de l'écran : la page lui réserve sa hauteur.
        container.style.minHeight = `${Math.max(0, Math.round(r.heightDp))}px`;
        return { shown: true, dispose: () => void bridge.hideBanner({ screen }).catch(() => {}) };
      } catch {
        return { shown: false, dispose: () => {} };
      }
    },
  };
}
