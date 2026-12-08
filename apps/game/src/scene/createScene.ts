import * as THREE from 'three';
import { buildWorld, type BuiltWorld } from './builders';
import { cameraPose, orbitSpeed } from './camera';
import { BIOMES, HOME_ENVIRONMENT, sameEnvironment, type CameraMode, type EnvironmentConfig } from './environments';
import { FpsGovernor, ResolutionScaler, settingsFor, type QualityTier } from './quality';

/**
 * Scène 3D d'arrière-plan du jeu : décors modulaires du Cameroun (environments.ts), modes de
 * caméra (camera.ts), qualité automatique (résolution dynamique puis niveau), pause quand
 * l'onglet est masqué et libération complète des ressources à chaque changement de décor.
 * Le joueur n'y est jamais représenté (il reste un point sur la carte).
 */
export interface SceneStats {
  tier: QualityTier;
  fps: number;
  resolutionScale: number;
  drawCalls: number;
  triangles: number;
  geometries: number;
  textures: number;
  instances: number;
  biome: string;
  camera: CameraMode;
}

export interface SceneHandle {
  readonly tier: QualityTier;
  /** Change de décor (transition en fondu, sauf animations réduites). */
  setEnvironment(env: EnvironmentConfig, camera?: CameraMode): void;
  setCamera(mode: CameraMode): void;
  setReducedMotion(reduced: boolean): void;
  stats(): SceneStats;
  dispose(): void;
}

export interface SceneOptions {
  canvas: HTMLCanvasElement;
  tier: QualityTier;
  reducedMotion: boolean;
  onTierChange?: (tier: QualityTier) => void;
}

export function isWebGLAvailable(): boolean {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') ?? c.getContext('webgl'));
  } catch {
    return false;
  }
}

const FADE_MS = 280;

export function createScene(opts: SceneOptions): SceneHandle {
  const governor = new FpsGovernor(opts.tier);
  const scaler = new ResolutionScaler();
  let settings = settingsFor(opts.tier);
  let reduced = opts.reducedMotion;

  const renderer = new THREE.WebGLRenderer({ canvas: opts.canvas, antialias: settings.antialias, powerPreference: 'high-performance' });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(50, 1, 0.5, 260);
  const hemi = new THREE.HemisphereLight(0xfff1dc, 0x4a5a2a, 1.4);
  const sun = new THREE.DirectionalLight(0xffd8a8, 2.2);
  sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -45, right: 45, top: 45, bottom: -45, far: 160 });
  scene.add(hemi, sun);

  let env: EnvironmentConfig = HOME_ENVIRONMENT;
  let world: BuiltWorld | null = null;
  let landmark: THREE.Object3D | null = null;
  let mode: CameraMode = 'orbit';
  let modeStart = performance.now();
  let angle = 0.6;
  let fps = 60;

  function applyStyle() {
    const style = BIOMES[env.biome];
    const sky = new THREE.Color(style.sky);
    scene.background = sky;
    scene.fog = new THREE.Fog(sky, style.fog[0], style.fog[1]);
    hemi.color.set(style.sky);
    hemi.groundColor.set(style.ground[0]);
    sun.color.set(style.sun.color);
    sun.intensity = style.sun.intensity;
    const el = THREE.MathUtils.degToRad(style.sun.elevation);
    sun.position.set(-Math.cos(el) * 50, Math.sin(el) * 60, 25);
  }

  function rebuild() {
    world?.dispose();
    if (world) scene.remove(world.group);
    world = buildWorld(env, settings);
    scene.add(world.group);
    renderer.shadowMap.enabled = settings.shadows;
    sun.castShadow = settings.shadows;
    applyStyle();
    loadLandmark();
  }

  /** Modèle d'un monument réel : chargé seulement s'il est fourni (droits vérifiés), sinon rien. */
  function loadLandmark() {
    if (landmark) {
      scene.remove(landmark);
      landmark.traverse((o) => {
        const m = o as THREE.Mesh;
        m.geometry?.dispose();
        (Array.isArray(m.material) ? m.material : m.material ? [m.material] : []).forEach((x) => x.dispose());
      });
      landmark = null;
    }
    const url = env.landmarkModel;
    if (!url) return;
    void import('three/examples/jsm/loaders/GLTFLoader.js').then(({ GLTFLoader }) =>
      new GLTFLoader().load(url, (gltf) => {
        if (env.landmarkModel !== url) return;
        landmark = gltf.scene;
        scene.add(landmark);
      }),
    );
  }

  function resize() {
    const w = opts.canvas.clientWidth || window.innerWidth;
    const h = opts.canvas.clientHeight || window.innerHeight;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, settings.maxPixelRatio) * scaler.scale);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }

  rebuild();
  resize();

  let last = performance.now();
  let running = true;
  let fpsFrames = 0;
  let fpsTime = 0;

  function frame(now: number) {
    if (!running) return;
    const dt = now - last;
    last = now;
    if (!reduced) angle += (dt / 1000) * orbitSpeed(mode);
    const elapsed = (now - modeStart) / 1000;
    const pose = cameraPose(mode, elapsed, angle, reduced);
    camera.position.set(...pose.position);
    camera.lookAt(...pose.target);
    if (!reduced) world?.update(now / 1000);
    renderer.render(scene, camera);

    if (dt > 0 && dt < 500) {
      fpsFrames++;
      fpsTime += dt;
      if (fpsTime >= 1000) {
        fps = Math.round((fpsFrames * 1000) / fpsTime);
        fpsFrames = 0;
        fpsTime = 0;
      }
    }
    // Qualité automatique : d'abord la résolution, puis le niveau (reconstruction du décor).
    const scaled = scaler.sample(dt);
    if (scaled !== null) resize();
    if (scaler.exhausted) {
      const lowered = governor.sample(dt);
      if (lowered) {
        settings = settingsFor(lowered);
        scaler.reset();
        rebuild();
        resize();
        opts.onTierChange?.(lowered);
      }
    }
    requestId = requestAnimationFrame(frame);
  }
  let requestId = requestAnimationFrame(frame);

  const onVisibility = () => {
    if (document.hidden) {
      running = false;
      cancelAnimationFrame(requestId);
    } else if (!running) {
      running = true;
      last = performance.now();
      requestId = requestAnimationFrame(frame);
    }
  };
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('resize', resize);

  let fadeTimer: ReturnType<typeof setTimeout> | null = null;
  function setCamera(m: CameraMode) {
    if (m === mode && m !== 'arrival') return;
    mode = m;
    modeStart = performance.now();
  }

  return {
    get tier() {
      return governor.current;
    },
    setEnvironment(next, cam) {
      if (sameEnvironment(next, env)) {
        if (cam) setCamera(cam);
        return;
      }
      env = next;
      if (fadeTimer) clearTimeout(fadeTimer);
      if (reduced) {
        rebuild();
        if (cam) setCamera(cam);
        return;
      }
      opts.canvas.style.transition = `opacity ${FADE_MS}ms ease`;
      opts.canvas.style.opacity = '0';
      fadeTimer = setTimeout(() => {
        rebuild();
        if (cam) setCamera(cam);
        opts.canvas.style.opacity = '1';
      }, FADE_MS);
    },
    setCamera,
    setReducedMotion(r) {
      reduced = r;
    },
    stats() {
      const info = renderer.info;
      return {
        tier: governor.current,
        fps,
        resolutionScale: scaler.scale,
        drawCalls: info.render.calls,
        triangles: info.render.triangles,
        geometries: info.memory.geometries,
        textures: info.memory.textures,
        instances: world?.instances ?? 0,
        biome: env.biome,
        camera: mode,
      };
    },
    dispose() {
      running = false;
      cancelAnimationFrame(requestId);
      if (fadeTimer) clearTimeout(fadeTimer);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('resize', resize);
      world?.dispose();
      env = { ...env, landmarkModel: null };
      loadLandmark();
      renderer.dispose();
    },
  };
}
