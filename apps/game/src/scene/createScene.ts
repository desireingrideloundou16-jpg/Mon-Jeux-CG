import * as THREE from 'three';
import { FpsGovernor, settingsFor, type QualityTier } from './quality';

/**
 * Scène 3D de démonstration, volontairement légère : relief bas-poly, arbres instanciés,
 * lumière douce. Elle valide le socle (rendu, qualité automatique, pause, libération mémoire),
 * pas la direction artistique finale (semi-réaliste, à produire plus tard).
 */
export interface SceneHandle {
  readonly tier: QualityTier;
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

/** Relief déterministe (pas d'aléatoire) : collines douces et vallée centrale. */
function heightAt(x: number, z: number): number {
  const hills = Math.sin(x * 0.08) * Math.cos(z * 0.06) * 3 + Math.sin(x * 0.21 + z * 0.13) * 0.8;
  const valley = Math.exp(-(x * x) / 120) * -2.5;
  return hills + valley;
}

/** Générateur pseudo-aléatoire reproductible, pour un décor stable d'une session à l'autre. */
function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createScene(opts: SceneOptions): SceneHandle {
  const governor = new FpsGovernor(opts.tier);
  let settings = settingsFor(opts.tier);

  const renderer = new THREE.WebGLRenderer({
    canvas: opts.canvas,
    antialias: settings.antialias,
    powerPreference: 'high-performance',
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  const sky = new THREE.Color(0xf2c99a);
  scene.background = sky;
  scene.fog = new THREE.Fog(sky, 35, 95);

  const camera = new THREE.PerspectiveCamera(50, 1, 0.5, 200);

  scene.add(new THREE.HemisphereLight(0xfff1dc, 0x4a5a2a, 1.4));
  const sun = new THREE.DirectionalLight(0xffd8a8, 2.2);
  sun.position.set(-30, 40, 20);
  sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -40, right: 40, top: 40, bottom: -40 });
  scene.add(sun);

  const disposables: { dispose(): void }[] = [];
  const world = new THREE.Group();
  scene.add(world);

  function buildWorld() {
    disposables.splice(0).forEach((d) => d.dispose());
    world.clear();

    const seg = settings.terrainSegments;
    const terrainGeo = new THREE.PlaneGeometry(120, 120, seg, seg);
    terrainGeo.rotateX(-Math.PI / 2);
    const pos = terrainGeo.attributes.position as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);
    const low = new THREE.Color(0x5d7a32);
    const high = new THREE.Color(0xa8743f);
    const tmp = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const h = heightAt(pos.getX(i), pos.getZ(i));
      pos.setY(i, h);
      tmp.copy(low).lerp(high, THREE.MathUtils.clamp((h + 2) / 6, 0, 1));
      colors.set([tmp.r, tmp.g, tmp.b], i * 3);
    }
    terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    terrainGeo.computeVertexNormals();
    const terrainMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, flatShading: true });
    const terrain = new THREE.Mesh(terrainGeo, terrainMat);
    terrain.receiveShadow = settings.shadows;
    world.add(terrain);
    disposables.push(terrainGeo, terrainMat);

    // Arbres : deux maillages instanciés (tronc + feuillage) = deux appels de dessin.
    const trunkGeo = new THREE.CylinderGeometry(0.15, 0.25, 1.6, 6);
    const crownGeo = new THREE.IcosahedronGeometry(1.1, 0);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x6b4a2b, roughness: 1 });
    const crownMat = new THREE.MeshStandardMaterial({ color: 0x3f6b2a, roughness: 0.9, flatShading: true });
    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, settings.treeCount);
    const crowns = new THREE.InstancedMesh(crownGeo, crownMat, settings.treeCount);
    const rand = mulberry32(237);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3();
    for (let i = 0; i < settings.treeCount; i++) {
      let x = 0;
      let z = 0;
      do {
        x = (rand() - 0.5) * 100;
        z = (rand() - 0.5) * 100;
      } while (Math.abs(x) < 4); // dégage la vallée centrale
      const y = heightAt(x, z);
      const k = 0.7 + rand() * 0.8;
      q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, rand() * Math.PI);
      trunks.setMatrixAt(i, m.compose(new THREE.Vector3(x, y + 0.8 * k, z), q, s.set(k, k, k)));
      crowns.setMatrixAt(i, m.compose(new THREE.Vector3(x, y + 2.1 * k, z), q, s.set(k, k * 1.2, k)));
    }
    trunks.castShadow = crowns.castShadow = settings.shadows;
    world.add(trunks, crowns);
    disposables.push(trunkGeo, crownGeo, trunkMat, crownMat, trunks, crowns);

    renderer.shadowMap.enabled = settings.shadows;
    sun.castShadow = settings.shadows;
  }

  function resize() {
    const w = opts.canvas.clientWidth || window.innerWidth;
    const h = opts.canvas.clientHeight || window.innerHeight;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, settings.maxPixelRatio));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }

  buildWorld();
  resize();

  let angle = 0.6;
  let last = performance.now();
  let running = true;

  function frame(now: number) {
    if (!running) return;
    const dt = now - last;
    last = now;
    if (!opts.reducedMotion) angle += dt * 0.00004;
    camera.position.set(Math.sin(angle) * 42, 18, Math.cos(angle) * 42);
    camera.lookAt(0, 0, 0);
    renderer.render(scene, camera);

    const lowered = governor.sample(dt);
    if (lowered) {
      settings = settingsFor(lowered);
      buildWorld();
      resize();
      opts.onTierChange?.(lowered);
    }
    requestId = requestAnimationFrame(frame);
  }
  let requestId = requestAnimationFrame(frame);

  // Pause complète quand l'onglet est masqué (batterie, données mobiles).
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

  return {
    get tier() {
      return governor.current;
    },
    dispose() {
      running = false;
      cancelAnimationFrame(requestId);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('resize', resize);
      disposables.forEach((d) => d.dispose());
      renderer.dispose();
    },
  };
}
