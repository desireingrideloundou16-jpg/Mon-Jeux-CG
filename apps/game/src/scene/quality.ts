/**
 * Optimisation graphique automatique (§18) : le joueur ne choisit jamais de profil.
 * Les seuils ci-dessous sont des valeurs de départ À CALIBRER par des tests sur
 * appareils réels (§18 : « établies par tests, et non inventées »).
 */
export type QualityTier = 'low' | 'medium' | 'high';

export interface DeviceHints {
  deviceMemoryGb?: number;
  cores?: number;
  devicePixelRatio: number;
  isMobile: boolean;
}

export interface QualitySettings {
  maxPixelRatio: number;
  shadows: boolean;
  antialias: boolean;
  treeCount: number;
  terrainSegments: number;
  /** Densité des éléments de décor (bâtiments, cases, rochers), 0..1. */
  detail: number;
  /** Eau animée (léger mouvement). */
  animatedWater: boolean;
}

const SETTINGS: Record<QualityTier, QualitySettings> = {
  low: { maxPixelRatio: 1, shadows: false, antialias: false, treeCount: 60, terrainSegments: 40, detail: 0.45, animatedWater: false },
  medium: { maxPixelRatio: 1.5, shadows: false, antialias: true, treeCount: 140, terrainSegments: 72, detail: 0.75, animatedWater: true },
  high: { maxPixelRatio: 2, shadows: true, antialias: true, treeCount: 260, terrainSegments: 110, detail: 1, animatedWater: true },
};

const ORDER: QualityTier[] = ['low', 'medium', 'high'];

export function settingsFor(tier: QualityTier): QualitySettings {
  return SETTINGS[tier];
}

/** Estimation de départ à partir des indices fournis par le navigateur (souvent incomplets). */
export function initialTier(h: DeviceHints): QualityTier {
  const mem = h.deviceMemoryGb;
  const cores = h.cores;
  if ((mem !== undefined && mem <= 2) || (cores !== undefined && cores <= 2)) return 'low';
  if (h.isMobile) return mem !== undefined && mem >= 8 && (cores ?? 0) >= 8 ? 'high' : 'medium';
  if ((mem ?? 4) >= 8 && (cores ?? 4) >= 4) return 'high';
  return 'medium';
}

/**
 * Surveille la fluidité réelle et abaisse la qualité si nécessaire.
 * Ne remonte jamais automatiquement, pour éviter les oscillations visibles.
 */
export class FpsGovernor {
  private frames = 0;
  private elapsed = 0;

  constructor(
    private tier: QualityTier,
    private readonly minFps = 40,
    private readonly windowMs = 2000,
  ) {}

  get current(): QualityTier {
    return this.tier;
  }

  /** Enregistre une image ; renvoie le nouveau niveau s'il faut l'abaisser, sinon null. */
  sample(frameMs: number): QualityTier | null {
    // Une image anormalement longue (onglet en arrière-plan, pause) ne compte pas.
    if (frameMs <= 0 || frameMs > 500) return null;
    this.frames++;
    this.elapsed += frameMs;
    if (this.elapsed < this.windowMs) return null;
    const fps = (this.frames * 1000) / this.elapsed;
    this.frames = 0;
    this.elapsed = 0;
    const index = ORDER.indexOf(this.tier);
    if (fps < this.minFps && index > 0) {
      this.tier = ORDER[index - 1]!;
      return this.tier;
    }
    return null;
  }
}

/**
 * Résolution dynamique : avant d'abaisser le niveau (reconstruction du décor), on réduit d'abord
 * la résolution de rendu par paliers (1 → 0,85 → 0,7). Ne remonte jamais seule.
 */
export class ResolutionScaler {
  private static readonly STEPS = [1, 0.85, 0.7];
  private step = 0;
  private frames = 0;
  private elapsed = 0;

  constructor(private readonly minFps = 45, private readonly windowMs = 1500) {}

  get scale(): number {
    return ResolutionScaler.STEPS[this.step]!;
  }
  /** Plus aucune marge de résolution : c'est au niveau de qualité de baisser. */
  get exhausted(): boolean {
    return this.step === ResolutionScaler.STEPS.length - 1;
  }
  reset() {
    this.step = 0;
    this.frames = 0;
    this.elapsed = 0;
  }
  /** Renvoie la nouvelle échelle si elle baisse, sinon null. */
  sample(frameMs: number): number | null {
    if (frameMs <= 0 || frameMs > 500) return null;
    this.frames++;
    this.elapsed += frameMs;
    if (this.elapsed < this.windowMs) return null;
    const fps = (this.frames * 1000) / this.elapsed;
    this.frames = 0;
    this.elapsed = 0;
    if (fps < this.minFps && !this.exhausted) {
      this.step++;
      return this.scale;
    }
    return null;
  }
}
