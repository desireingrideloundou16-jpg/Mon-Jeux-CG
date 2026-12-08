import type { RegionCode } from '@jcc/shared';

/**
 * Décors 3D modulaires du Cameroun. Un décor = un BIOME (relief, sol, végétation, ciel, eau)
 * + des ÉLÉMENTS (ville, village, chute d'eau, rivière, mer, massif rocheux, volcan…).
 *
 * - Chaque région a un décor par défaut qui évoque ses grands paysages (géographie générale,
 *   jamais présentée comme la vue d'un lieu précis).
 * - Une destination peut préciser son décor (DESTINATION_SCENES, par identifiant) sans reconstruire
 *   l'environnement : ajout d'éléments, changement de biome, emplacement d'un modèle de monument.
 * - Aucun monument réel n'est modélisé tant qu'un modèle fidèle et libre de droits n'est pas fourni :
 *   l'élément « landmark » reste un emplacement vide documenté (landmarkModel null).
 */
export type Biome = 'rainforest' | 'forest_hills' | 'highlands' | 'plateau' | 'savanna' | 'sahel' | 'coast';
export type Feature = 'city' | 'village' | 'river' | 'waterfall' | 'lake' | 'sea' | 'rocks' | 'volcano' | 'hills' | 'landmark';
export type CameraMode = 'orbit' | 'overview' | 'arrival' | 'quiz' | 'result';

export interface BiomeStyle {
  /** Couleurs du sol (bas → haut), du ciel et de la brume. */
  ground: [number, number];
  sky: number;
  fog: [near: number, far: number];
  /** Relief : amplitude (m de scène) et fréquence des collines. */
  relief: { amplitude: number; frequency: number; ridges: number };
  vegetation: { kind: 'broadleaf' | 'mixed' | 'savanna' | 'palm' | 'sparse'; density: number; color: number };
  sun: { color: number; intensity: number; elevation: number };
  /** Ambiance sonore synthétisée associée. */
  ambience: AmbienceKind;
}
export type AmbienceKind = 'forest' | 'wind' | 'waves' | 'highland' | 'city';

export const BIOMES: Readonly<Record<Biome, BiomeStyle>> = {
  rainforest: {
    ground: [0x3e5b22, 0x8a4b2a], sky: 0xcfe0d4, fog: [25, 80],
    relief: { amplitude: 2.2, frequency: 0.09, ridges: 0.3 },
    vegetation: { kind: 'broadleaf', density: 1, color: 0x2f5a22 },
    sun: { color: 0xfff0d0, intensity: 1.6, elevation: 55 }, ambience: 'forest',
  },
  forest_hills: {
    ground: [0x4f6e2a, 0xa0603a], sky: 0xe7d6b8, fog: [30, 90],
    relief: { amplitude: 4, frequency: 0.07, ridges: 0.6 },
    vegetation: { kind: 'mixed', density: 0.75, color: 0x3d6a28 },
    sun: { color: 0xffe0b0, intensity: 2, elevation: 45 }, ambience: 'forest',
  },
  highlands: {
    ground: [0x6f8f3a, 0x8d6a45], sky: 0xd7e3ea, fog: [22, 75],
    relief: { amplitude: 6.5, frequency: 0.05, ridges: 0.8 },
    vegetation: { kind: 'mixed', density: 0.45, color: 0x4a7a30 },
    sun: { color: 0xfff2dc, intensity: 1.8, elevation: 38 }, ambience: 'highland',
  },
  plateau: {
    ground: [0x8a8a3c, 0xa5764a], sky: 0xf0dcb4, fog: [40, 110],
    relief: { amplitude: 2.5, frequency: 0.04, ridges: 0.2 },
    vegetation: { kind: 'savanna', density: 0.4, color: 0x5d7a2a },
    sun: { color: 0xffd9a0, intensity: 2.2, elevation: 50 }, ambience: 'wind',
  },
  savanna: {
    ground: [0xa58a42, 0xb07a44], sky: 0xf3d6a2, fog: [45, 120],
    relief: { amplitude: 1.6, frequency: 0.05, ridges: 0.15 },
    vegetation: { kind: 'savanna', density: 0.35, color: 0x6b7a2c },
    sun: { color: 0xffcf8a, intensity: 2.4, elevation: 55 }, ambience: 'wind',
  },
  sahel: {
    ground: [0xc2a066, 0x9a6a44], sky: 0xf4dcb0, fog: [50, 130],
    relief: { amplitude: 1.2, frequency: 0.05, ridges: 0.1 },
    vegetation: { kind: 'sparse', density: 0.2, color: 0x7a7a34 },
    sun: { color: 0xffc878, intensity: 2.6, elevation: 60 }, ambience: 'wind',
  },
  coast: {
    ground: [0x4a6e2c, 0x8a5a34], sky: 0xd5e6ea, fog: [30, 95],
    relief: { amplitude: 2.4, frequency: 0.07, ridges: 0.4 },
    vegetation: { kind: 'palm', density: 0.7, color: 0x2f6a2a },
    sun: { color: 0xfff0d6, intensity: 1.9, elevation: 45 }, ambience: 'waves',
  },
};

export interface EnvironmentConfig {
  biome: Biome;
  features: Feature[];
  /** Graine du décor (stable d'une session à l'autre pour un même lieu). */
  seed: number;
  /** Modèle 3D d'un monument réel (GLB public, droits vérifiés) : null tant qu'il n'est pas fourni. */
  landmarkModel: string | null;
}

/**
 * Décor par défaut de chaque région : grands traits connus du paysage camerounais
 * (forêt dense au sud et à l'est, hauts plateaux de l'Ouest et du Nord-Ouest, plateau de
 * l'Adamaoua, savanes du Nord, zone sahélienne et massifs rocheux de l'Extrême-Nord, littoral).
 */
export const REGION_ENVIRONMENTS: Readonly<Record<RegionCode, Omit<EnvironmentConfig, 'seed' | 'landmarkModel'>>> = {
  AD: { biome: 'plateau', features: ['hills', 'river'] },
  CE: { biome: 'forest_hills', features: ['hills', 'river'] },
  ES: { biome: 'rainforest', features: ['river'] },
  EN: { biome: 'sahel', features: ['rocks'] },
  LT: { biome: 'coast', features: ['sea', 'river'] },
  NO: { biome: 'savanna', features: ['river'] },
  NW: { biome: 'highlands', features: ['hills', 'lake'] },
  OU: { biome: 'highlands', features: ['hills'] },
  SU: { biome: 'rainforest', features: ['sea', 'river'] },
  SW: { biome: 'coast', features: ['sea', 'hills'] },
};

/**
 * Précisions par destination (identifiant = slug), à compléter à mesure que les fiches sont
 * documentées. Chaque précision doit découler de la fiche sourcée de la destination.
 */
export const DESTINATION_SCENES: Readonly<Record<string, Partial<Omit<EnvironmentConfig, 'seed'>>>> = {
  // Fiche Yaoundé (rubrique « Relief ») : ville étendue sur des collines de 700 à 1 100 m.
  yaounde: { biome: 'forest_hills', features: ['city', 'hills', 'river'], landmarkModel: null },
};

/** Décor neutre de l'accueil et des menus (aucune région en particulier). */
export const HOME_ENVIRONMENT: EnvironmentConfig = { biome: 'forest_hills', features: ['hills', 'river'], seed: 237, landmarkModel: null };

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Décor d'une région ou d'une destination. Sans région connue : décor de l'accueil. */
export function environmentFor(target: { regionCode?: RegionCode | null; slug?: string | null } | null): EnvironmentConfig {
  const region = target?.regionCode ? REGION_ENVIRONMENTS[target.regionCode] : undefined;
  if (!region) return HOME_ENVIRONMENT;
  const over = target?.slug ? DESTINATION_SCENES[target.slug] : undefined;
  const features = [...new Set([...(over?.features ?? region.features)])];
  return {
    biome: over?.biome ?? region.biome,
    features,
    seed: hash(target?.slug ?? target!.regionCode!),
    landmarkModel: over?.landmarkModel ?? null,
  };
}

export const sameEnvironment = (a: EnvironmentConfig, b: EnvironmentConfig) =>
  a.biome === b.biome && a.seed === b.seed && a.features.join() === b.features.join() && a.landmarkModel === b.landmarkModel;
