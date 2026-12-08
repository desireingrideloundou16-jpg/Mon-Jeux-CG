/**
 * Règles d'affichage côté appareil, en complément des contrôles du serveur (plafonds, délais,
 * jamais pendant une partie ni un duel en direct). Fonctions pures, testées seules.
 */
import { AD_DISPLAY_SCREENS, AD_TRIGGERS, type AdDisplayScreen, type AdMode, type AdTrigger } from '@jcc/shared';

/** Écrans où AUCUNE publicité n'apparaît, quel que soit le format. */
export const AD_FORBIDDEN_SCREENS = ['launch', 'loading', 'quiz', 'question', 'answer', 'duel', 'live_duel', 'tiebreak'] as const;

/** Pas d'interstitielle pendant la première minute ni avant une séquence de jeu terminée. */
export const LAUNCH_GRACE_MS = 60_000;
/** Fréquence par défaut si l'équipe ne l'a pas réglée : une interstitielle toutes les 3 transitions. */
export const DEFAULT_EVERY_N_TRANSITIONS = 3;

export interface InterstitialState {
  startedAt: number;
  completedSequences: number;
  transitionsSinceLast: number;
  lastShownAt: number | null;
}

export function newInterstitialState(now: number): InterstitialState {
  return { startedAt: now, completedSequences: 0, transitionsSinceLast: 0, lastShownAt: null };
}

export type InterstitialDecision =
  | { show: true }
  | { show: false; reason: 'trigger' | 'screen' | 'launch' | 'frequency' | 'interval' | 'closed' };

/**
 * Décision locale pour une transition naturelle (résultats, entre deux destinations, fin de
 * séquence). Compte la transition ; ne demande une interstitielle qu'une fois sur N, jamais au
 * lancement, jamais sur un écran de jeu, jamais avant le délai minimal du serveur.
 */
export function decideInterstitial(
  state: InterstitialState,
  trigger: string,
  nextScreen: string,
  config: { enabled: boolean; everyN: number | null; minIntervalSeconds: number | null },
  now: number,
): InterstitialDecision {
  if (!(AD_TRIGGERS as readonly string[]).includes(trigger)) return { show: false, reason: 'trigger' };
  if ((AD_FORBIDDEN_SCREENS as readonly string[]).includes(nextScreen)) return { show: false, reason: 'screen' };
  state.completedSequences += 1;
  state.transitionsSinceLast += 1;
  if (!config.enabled) return { show: false, reason: 'closed' };
  if (now - state.startedAt < LAUNCH_GRACE_MS) return { show: false, reason: 'launch' };
  if (state.transitionsSinceLast < Math.max(1, config.everyN ?? DEFAULT_EVERY_N_TRANSITIONS)) return { show: false, reason: 'frequency' };
  if (state.lastShownAt !== null && config.minIntervalSeconds !== null && now - state.lastShownAt < config.minIntervalSeconds * 1000) {
    return { show: false, reason: 'interval' };
  }
  return { show: true };
}

export function markInterstitialShown(state: InterstitialState, now: number) {
  state.transitionsSinceLast = 0;
  state.lastShownAt = now;
}

/** Bannière ou native : écran autorisé par le serveur ET par la liste fixe ; jamais en jeu. */
export function displayAllowed(screen: string, serverScreens: readonly string[]): screen is AdDisplayScreen {
  return (AD_DISPLAY_SCREENS as readonly string[]).includes(screen) && serverScreens.includes(screen)
    && !(AD_FORBIDDEN_SCREENS as readonly string[]).includes(screen);
}

/**
 * Identifiants de PRODUCTION seulement si le serveur (réglage de la plateforme) ET le build
 * (VITE_ADS_MODE=production dans un build de production) l'autorisent ; sinon identifiants de test.
 */
export function effectiveAdMode(serverMode: AdMode, build: { prod: boolean; adsMode: string | undefined }): AdMode {
  return serverMode === 'production' && build.prod && build.adsMode === 'production' ? 'production' : 'test';
}

export function isTrigger(t: string): t is AdTrigger {
  return (AD_TRIGGERS as readonly string[]).includes(t);
}
