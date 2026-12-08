import type { CameraMode } from './environments';

/**
 * Poses de caméra (fonctions pures) : vue générale lente (accueil), vue haute (carte, régions),
 * séquence d'arrivée courte (2,4 s) qui descend vers le lieu, vue calme et basse pendant les
 * questions (le décor reste en retrait), vue de résultat. Animations réduites : pose finale fixe.
 */
export type Vec3 = [number, number, number];
export interface Pose {
  position: Vec3;
  target: Vec3;
}

export const ARRIVAL_SECONDS = 2.4;
const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const lerpV = (a: Vec3, b: Vec3, t: number): Vec3 => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

const orbit = (angle: number, radius: number, height: number): Pose => ({
  position: [Math.sin(angle) * radius, height, Math.cos(angle) * radius],
  target: [0, 0, 0],
});

/**
 * @param elapsed secondes depuis l'entrée dans le mode
 * @param angle angle d'orbite courant (avance lentement hors animations réduites)
 */
export function cameraPose(mode: CameraMode, elapsed: number, angle: number, reduced: boolean): Pose {
  switch (mode) {
    case 'overview':
      return orbit(angle, 58, 38);
    case 'arrival': {
      const end = orbit(angle, 30, 11);
      if (reduced) return end;
      const start: Pose = { position: [end.position[0] * 1.9, 46, end.position[2] * 1.9], target: [0, 0, 0] };
      const t = easeInOut(Math.min(1, elapsed / ARRIVAL_SECONDS));
      return { position: lerpV(start.position, end.position, t), target: [0, lerp(-2, 1, t), 0] };
    }
    case 'quiz':
      return { position: [Math.sin(angle) * 26, 7, Math.cos(angle) * 26], target: [0, 2, 0] };
    case 'result':
      return orbit(angle, 34, 15);
    case 'orbit':
    default:
      return orbit(angle, 42, 18);
  }
}

/** Vitesse d'orbite (rad/s) : très lente pendant les questions pour ne pas distraire. */
export function orbitSpeed(mode: CameraMode): number {
  return mode === 'quiz' ? 0.012 : mode === 'overview' ? 0.03 : 0.04;
}

/** Fin de la séquence d'arrivée : le mode passe ensuite en vue rapprochée stable. */
export const arrivalDone = (elapsed: number) => elapsed >= ARRIVAL_SECONDS;
