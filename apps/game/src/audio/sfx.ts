/**
 * Effets sonores ORIGINAUX, synthétisés en direct (Web Audio) : aucun enregistrement ni aucune
 * œuvre de tiers. Chaque effet est une courte suite de notes douces (moins d'une seconde, sauf la
 * montée de niveau et la fin de compétition), volontairement discrètes pour ne pas lasser.
 */
export type SfxName =
  | 'correct'
  | 'wrong'
  | 'timeout'
  | 'reward'
  | 'levelUp'
  | 'unlock'
  | 'card'
  | 'arrival'
  | 'competitionStart'
  | 'competitionEnd'
  | 'tap';

export interface SfxNote {
  /** Décalage depuis le début de l'effet (s). */
  at: number;
  /** Fréquence (Hz) ; glide : fréquence d'arrivée (glissando). */
  freq: number;
  glide?: number;
  dur: number;
  /** Timbre : sinus (doux) ou triangle (boisé, proche d'une lame de xylophone). */
  wave: 'sine' | 'triangle';
  /** Gain relatif 0..1 (avant le volume « effets »). */
  gain: number;
}

// Gamme pentatonique (do majeur), timbre de lames frappées : attaque rapide, extinction courte.
const C5 = 523.25, D5 = 587.33, E5 = 659.25, G5 = 783.99, A5 = 880, C6 = 1046.5, E4 = 329.63, G4 = 392, A4 = 440;
const n = (at: number, freq: number, dur = 0.18, gain = 0.5, wave: SfxNote['wave'] = 'triangle', glide?: number): SfxNote =>
  glide ? { at, freq, glide, dur, wave, gain } : { at, freq, dur, wave, gain };

export const SFX: Readonly<Record<SfxName, readonly SfxNote[]>> = {
  correct: [n(0, E5, 0.14), n(0.09, G5, 0.22)],
  wrong: [n(0, A4, 0.16, 0.4, 'sine'), n(0.12, E4, 0.28, 0.35, 'sine')],
  timeout: [n(0, G4, 0.12, 0.35, 'sine'), n(0.16, G4, 0.12, 0.3, 'sine'), n(0.32, E4, 0.3, 0.3, 'sine')],
  reward: [n(0, C5, 0.12), n(0.07, E5, 0.12), n(0.14, G5, 0.12), n(0.21, C6, 0.3, 0.45)],
  levelUp: [n(0, C5, 0.14), n(0.1, D5, 0.14), n(0.2, E5, 0.14), n(0.3, G5, 0.14), n(0.4, A5, 0.14), n(0.5, C6, 0.5, 0.45), n(0.5, G5, 0.5, 0.25, 'sine')],
  unlock: [n(0, G4, 0.12, 0.4), n(0.1, C5, 0.12, 0.4), n(0.2, G5, 0.35, 0.4)],
  card: [n(0, A5, 0.08, 0.3, 'sine', C6), n(0.08, E5, 0.2, 0.3)],
  arrival: [n(0, E4, 0.5, 0.25, 'sine', G4), n(0.25, C5, 0.3, 0.3), n(0.4, E5, 0.4, 0.3)],
  competitionStart: [n(0, G4, 0.12, 0.45), n(0.15, G4, 0.12, 0.45), n(0.3, C5, 0.35, 0.5)],
  competitionEnd: [n(0, C5, 0.16), n(0.12, G5, 0.16), n(0.24, E5, 0.16), n(0.36, C6, 0.6, 0.45), n(0.36, C5, 0.6, 0.25, 'sine')],
  tap: [n(0, G5, 0.05, 0.15, 'sine')],
};

/** Durée totale d'un effet (s), pour libérer ses nœuds audio à temps. */
export function sfxDuration(name: SfxName): number {
  return Math.max(...SFX[name].map((x) => x.at + x.dur));
}
