import { BIOMES, type EnvironmentConfig } from './environments';

/**
 * Relief déterministe d'un décor (fonctions pures, testables sans WebGL) : collines du biome,
 * crêtes, puis modelage par les éléments (vallée de rivière, rivage, lac, volcan, ville aplanie).
 */
export const WORLD_SIZE = 120;
export const WATER_LEVEL = -1.6;

/** Tracé de la rivière : sinueux, traverse le décor du fond vers l'avant. */
export const riverX = (z: number, seed: number) => Math.sin(z * 0.045 + (seed % 7)) * 9 + Math.sin(z * 0.11) * 2.5 + 14;

export function heightFn(env: EnvironmentConfig): (x: number, z: number) => number {
  const r = BIOMES[env.biome].relief;
  const f = new Set(env.features);
  const amp = r.amplitude * (f.has('hills') ? 1.35 : 1);
  const s = (env.seed % 997) / 997;
  return (x, z) => {
    let h =
      Math.sin(x * r.frequency + s * 6) * Math.cos(z * r.frequency * 0.85 + s * 3) * amp +
      Math.sin(x * r.frequency * 2.6 + z * r.frequency * 1.7) * amp * 0.25 +
      (1 - Math.abs(Math.sin(x * r.frequency * 0.6 + z * r.frequency * 0.4))) * amp * r.ridges;
    // Centre plus doux : on y regarde, on y pose la ville ou le village.
    const centre = Math.exp(-(x * x + z * z) / 260);
    h = h * (1 - 0.6 * centre);
    if (f.has('city')) h = h * (1 - 0.5 * centre) + 0.5;
    if (f.has('river') || f.has('waterfall')) {
      const d = Math.abs(x - riverX(z, env.seed));
      h -= Math.max(0, 1 - d / 5) ** 2 * (amp + 3);
    }
    if (f.has('sea')) {
      // Rivage : le terrain plonge vers le fond-droit du décor.
      const t = (x * 0.55 - z * 0.85 - 22) / 14;
      if (t > 0) h -= Math.min(1, t) * (amp + 6);
    }
    if (f.has('lake')) {
      const d = Math.hypot(x + 18, z + 14);
      h -= Math.max(0, 1 - d / 11) * (amp + 4);
    }
    if (f.has('volcano')) {
      const d = Math.hypot(x + 10, z + 42);
      h += Math.max(0, 1 - d / 26) ** 1.4 * 22 - (d < 3 ? 2 : 0);
    }
    return h;
  };
}

/** Zone libre pour la végétation (pas dans l'eau, pas au centre construit). */
export function canPlant(env: EnvironmentConfig, h: (x: number, z: number) => number, x: number, z: number): boolean {
  if (h(x, z) < WATER_LEVEL + 0.4) return false;
  const builtUp = env.features.includes('city') ? 18 : env.features.includes('village') ? 9 : 3.5;
  return Math.hypot(x, z) > builtUp;
}

export function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
