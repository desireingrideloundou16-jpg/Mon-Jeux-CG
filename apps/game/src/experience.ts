import type { RegionCode } from '@jcc/shared';
import type { AudioEngine } from './audio/engine';
import type { MusicContext } from './audio/manifest';
import type { SfxName } from './audio/sfx';
import type { SceneHandle } from './scene/createScene';
import { BIOMES, HOME_ENVIRONMENT, environmentFor, type CameraMode } from './scene/environments';
import { reducedMotion, type PreferenceStore } from './settings/preferences';

/**
 * Chef d'orchestre de l'immersion : pour chaque moment du jeu, choisit le décor 3D, la caméra,
 * l'ambiance sonore, la musique (si disponible) et l'effet sonore. Les écrans n'émettent que des
 * événements ; aucune logique de jeu ici (les règles restent sur le serveur).
 */
export type Moment =
  | { kind: 'home' }
  | { kind: 'menu' }
  | { kind: 'map'; regionCode?: RegionCode | null }
  | { kind: 'destination'; regionCode: RegionCode; slug: string; arrival: boolean }
  | { kind: 'quiz'; regionCode?: RegionCode | null; slug?: string | null; competition?: boolean }
  | { kind: 'result'; success: boolean; competition?: boolean };

export type GameEvent = 'correct' | 'wrong' | 'timeout' | 'reward' | 'levelUp' | 'unlock' | 'card' | 'competitionStart' | 'competitionEnd' | 'tap';

export interface Experience {
  moment(m: Moment): void;
  event(e: GameEvent): void;
  readonly reduced: boolean;
  /** Le moteur 3D vient d'être chargé : applique le décor et la caméra du moment en cours. */
  sceneReady(): void;
}

export interface MomentPlan {
  env: ReturnType<typeof environmentFor>;
  camera: CameraMode;
  music: MusicContext;
  sfx: SfxName | null;
}

/** Plan d'un moment (fonction pure, testée). */
export function planMoment(m: Moment, current: ReturnType<typeof environmentFor>): MomentPlan {
  switch (m.kind) {
    case 'home':
      return { env: HOME_ENVIRONMENT, camera: 'orbit', music: 'menu', sfx: null };
    case 'menu':
      return { env: current, camera: 'orbit', music: 'menu', sfx: null };
    case 'map':
      return { env: m.regionCode ? environmentFor({ regionCode: m.regionCode }) : HOME_ENVIRONMENT, camera: 'overview', music: m.regionCode ? 'region' : 'exploration', sfx: null };
    case 'destination':
      return {
        env: environmentFor({ regionCode: m.regionCode, slug: m.slug }),
        camera: m.arrival ? 'arrival' : 'orbit',
        music: 'destination',
        sfx: m.arrival ? 'arrival' : null,
      };
    case 'quiz':
      return {
        env: m.regionCode ? environmentFor({ regionCode: m.regionCode, slug: m.slug ?? null }) : current,
        camera: 'quiz',
        music: m.competition ? 'competition' : 'quiz',
        sfx: m.competition ? 'competitionStart' : null,
      };
    case 'result':
      return { env: current, camera: 'result', music: m.success ? 'victory' : 'exploration', sfx: m.competition ? 'competitionEnd' : m.success ? 'reward' : null };
  }
}

export function createExperience(opts: { prefs: PreferenceStore; audio: AudioEngine | null; scene: () => SceneHandle | null; systemReduced: () => boolean }): Experience {
  let env = HOME_ENVIRONMENT;
  let camera: CameraMode = 'orbit';
  let region: RegionCode | null = null;
  const applyMotion = () => {
    const r = reducedMotion(opts.prefs.get(), opts.systemReduced());
    document.documentElement.classList.toggle('reduce-motion', r);
    opts.scene()?.setReducedMotion(r);
    return r;
  };
  let reduced = applyMotion();
  opts.prefs.subscribe(() => (reduced = applyMotion()));

  return {
    get reduced() {
      return reduced;
    },
    moment(m) {
      const plan = planMoment(m, env);
      env = plan.env;
      camera = plan.camera;
      if ('regionCode' in m && m.regionCode) region = m.regionCode;
      if (m.kind === 'home') region = null;
      document.body.dataset.moment = m.kind;
      opts.scene()?.setEnvironment(plan.env, plan.camera);
      opts.audio?.setAmbience(BIOMES[plan.env.biome].ambience);
      opts.audio?.setMusic(plan.music, region);
      if (plan.sfx) opts.audio?.play(plan.sfx);
    },
    sceneReady() {
      const s = opts.scene();
      if (!s) return;
      s.setReducedMotion(reduced);
      s.setEnvironment(env, camera);
    },
    event(e) {
      opts.audio?.play(e);
    },
  };
}
