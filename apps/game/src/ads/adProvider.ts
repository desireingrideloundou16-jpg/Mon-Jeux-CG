/**
 * Interface d'une régie publicitaire, indépendante du fournisseur ET de la plateforme.
 *
 * Deux familles d'adaptateurs l'implémentent : le navigateur (`webProviders.ts`) et
 * l'application Android (`androidBridge.ts`, SDK natif derrière un pont). Le jeu ne décide
 * JAMAIS qu'une publicité a été vue : il ouvre une séance serveur, confie son identifiant à la
 * régie (rappel signé « custom data »), puis demande la récompense, que le serveur n'accorde
 * qu'après ce rappel (migrations 0026, 0030). Les issues ci-dessous ne servent qu'à l'affichage
 * et aux statistiques.
 */
import type { AdDisplayScreen, AdMode, AdPlatform, AdTreatment, DisplayPlacement, RewardedPlacement } from '@jcc/shared';

/** Issue d'une vidéo récompensée selon la régie (indicative). */
export type RewardedOutcome = 'completed' | 'dismissed' | 'unavailable' | 'error';
export type InterstitialOutcome = 'shown' | 'unavailable' | 'error';

export interface AdProviderInit {
  /** test : identifiants de TEST de la régie ; production : seulement si serveur ET build l'autorisent. */
  mode: AdMode;
  /** Traitement calculé par le serveur (enfants, consentement, classification du contenu). */
  treatment: AdTreatment;
}

export interface RewardedShowResult {
  outcome: RewardedOutcome;
  /** La vidéo a réellement commencé (statistiques « vidéos commencées »). */
  started: boolean;
  /** Code d'erreur de la régie, si fourni (statistiques). */
  code?: string;
}

export interface DisplayHandle {
  shown: boolean;
  dispose(): void;
}

export interface AdProvider {
  /** Identifiant de la régie : doit être égal à la régie de la plateforme côté serveur. */
  readonly id: string | null;
  readonly platform: AdPlatform;
  /** Initialise le SDK avec le traitement du joueur ; false = indisponible (rien ne sera affiché). */
  init(options: AdProviderInit): Promise<boolean>;
  /** Affiche une vidéo récompensée ; `sessionId` part dans le rappel signé de la régie. */
  showRewarded(placement: RewardedPlacement, sessionId: string): Promise<RewardedShowResult>;
  /** Affiche une interstitielle (fermeture gérée par le SDK, selon les règles de la plateforme). */
  showInterstitial(sessionId: string): Promise<{ outcome: InterstitialOutcome; code?: string }>;
  /** Bannière ou native dans un emplacement réservé et étiqueté « Publicité ». */
  display(kind: DisplayPlacement, screen: AdDisplayScreen, container: HTMLElement): Promise<DisplayHandle>;
}

/** Aucune régie : aucune publicité, jamais de récompense. */
export function noAdProvider(platform: AdPlatform): AdProvider {
  return {
    id: null,
    platform,
    init: async () => false,
    showRewarded: async () => ({ outcome: 'unavailable', started: false }),
    showInterstitial: async () => ({ outcome: 'unavailable' }),
    display: async () => ({ shown: false, dispose: () => {} }),
  };
}

/** Compatibilité : adaptateur nul du web. */
export const NO_AD_PROVIDER: AdProvider = noAdProvider('web');
