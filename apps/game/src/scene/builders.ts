import * as THREE from 'three';
import { BIOMES, type EnvironmentConfig } from './environments';
import type { QualitySettings } from './quality';
import { WATER_LEVEL, WORLD_SIZE, canPlant, heightFn, mulberry32, riverX } from './terrain';

/**
 * Construction d'un décor à partir de sa configuration. Tout est bas-poly et en couleurs de
 * sommets (aucune texture à télécharger) ; les objets répétés sont instanciés (un appel de dessin
 * par type). Chaque module renvoie ce qu'il faut libérer : le décor précédent est entièrement
 * libéré (géométries, matériaux) avant d'en construire un autre.
 */
export interface BuiltWorld {
  group: THREE.Group;
  /** Animation légère (eau, chute) ; t en secondes. */
  update(t: number): void;
  dispose(): void;
  /** Nombre d'objets instanciés (contrôle de performance). */
  instances: number;
}

type Disposable = { dispose(): void };

class Kit {
  readonly group = new THREE.Group();
  readonly bin: Disposable[] = [];
  readonly updaters: ((t: number) => void)[] = [];
  instances = 0;
  constructor(readonly shadows: boolean) {}
  mat(params: THREE.MeshStandardMaterialParameters) {
    const m = new THREE.MeshStandardMaterial(params);
    this.bin.push(m);
    return m;
  }
  geo<T extends THREE.BufferGeometry>(g: T): T {
    this.bin.push(g);
    return g;
  }
  instanced(geo: THREE.BufferGeometry, mat: THREE.Material, matrices: THREE.Matrix4[], colors?: THREE.Color[]) {
    if (!matrices.length) return null;
    const mesh = new THREE.InstancedMesh(geo, mat, matrices.length);
    matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
    colors?.forEach((c, i) => mesh.setColorAt(i, c));
    mesh.castShadow = this.shadows;
    mesh.receiveShadow = this.shadows;
    this.group.add(mesh);
    this.bin.push(mesh);
    this.instances += matrices.length;
    return mesh;
  }
}

const M = () => new THREE.Matrix4();
const place = (x: number, y: number, z: number, sx: number, sy: number, sz: number, rot = 0) =>
  M().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(THREE.Object3D.DEFAULT_UP, rot), new THREE.Vector3(sx, sy, sz));

export function buildWorld(env: EnvironmentConfig, q: QualitySettings): BuiltWorld {
  const style = BIOMES[env.biome];
  const kit = new Kit(q.shadows);
  const h = heightFn(env);
  const rand = mulberry32(env.seed || 1);
  const f = new Set(env.features);

  // --- Sol : couleur selon l'altitude, sable près de l'eau ---
  const seg = q.terrainSegments;
  const tg = kit.geo(new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE, seg, seg));
  tg.rotateX(-Math.PI / 2);
  const pos = tg.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const low = new THREE.Color(style.ground[0]);
  const high = new THREE.Color(style.ground[1]);
  const sand = new THREE.Color(0xc9b07a);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const y = h(pos.getX(i), pos.getZ(i));
    pos.setY(i, y);
    c.copy(low).lerp(high, THREE.MathUtils.clamp((y + 1) / (style.relief.amplitude * 2 + 4), 0, 1));
    if (y < WATER_LEVEL + 0.6) c.lerp(sand, 0.7);
    colors.set([c.r, c.g, c.b], i * 3);
  }
  tg.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  tg.computeVertexNormals();
  const terrain = new THREE.Mesh(tg, kit.mat({ vertexColors: true, roughness: 0.95, flatShading: true }));
  terrain.receiveShadow = q.shadows;
  kit.group.add(terrain);

  // --- Eau : mer, lac, rivière (un plan au niveau de l'eau, visible là où le sol est plus bas) ---
  if (f.has('sea') || f.has('lake') || f.has('river') || f.has('waterfall')) {
    const wg = kit.geo(new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE, 1, 1));
    wg.rotateX(-Math.PI / 2);
    const water = new THREE.Mesh(
      wg,
      kit.mat({ color: f.has('sea') ? 0x2f6f86 : 0x3f7a6a, roughness: 0.15, metalness: 0.1, transparent: true, opacity: 0.85 }),
    );
    water.position.y = WATER_LEVEL;
    kit.group.add(water);
    if (q.animatedWater) kit.updaters.push((t) => (water.position.y = WATER_LEVEL + Math.sin(t * 0.6) * 0.06));
  }

  // --- Végétation selon le biome ---
  vegetation(kit, env, q, h, rand);

  // --- Éléments ---
  if (f.has('rocks')) rocks(kit, env, q, h, rand);
  if (f.has('city')) city(kit, q, h, rand);
  if (f.has('village')) village(kit, q, h, rand);
  if (f.has('waterfall')) waterfall(kit, env, h);

  return {
    group: kit.group,
    instances: kit.instances,
    update: (t) => kit.updaters.forEach((u) => u(t)),
    dispose: () => {
      kit.bin.forEach((d) => d.dispose());
      kit.group.clear();
    },
  };
}

function scatter(env: EnvironmentConfig, h: (x: number, z: number) => number, rand: () => number, count: number, spread = 0.92) {
  const out: [number, number, number][] = [];
  let guard = count * 6;
  while (out.length < count && guard-- > 0) {
    const x = (rand() - 0.5) * WORLD_SIZE * spread;
    const z = (rand() - 0.5) * WORLD_SIZE * spread;
    if (canPlant(env, h, x, z)) out.push([x, h(x, z), z]);
  }
  return out;
}

function vegetation(kit: Kit, env: EnvironmentConfig, q: QualitySettings, h: (x: number, z: number) => number, rand: () => number) {
  const v = BIOMES[env.biome].vegetation;
  const count = Math.round(q.treeCount * v.density);
  const spots = scatter(env, h, rand, count);
  const leaf = new THREE.Color(v.color);
  const tint = () => leaf.clone().offsetHSL((rand() - 0.5) * 0.04, 0, (rand() - 0.5) * 0.08);
  const trunkMat = kit.mat({ color: 0x6b4a2b, roughness: 1 });
  const leafMat = kit.mat({ color: 0xffffff, roughness: 0.9, flatShading: true });
  const trunks: THREE.Matrix4[] = [];
  const crowns: THREE.Matrix4[] = [];
  const crownColors: THREE.Color[] = [];
  let trunkGeo: THREE.BufferGeometry;
  let crownGeo: THREE.BufferGeometry;
  switch (v.kind) {
    case 'savanna':
    case 'sparse':
      // Arbres de savane : houppier large et plat sur un tronc court.
      trunkGeo = kit.geo(new THREE.CylinderGeometry(0.12, 0.22, 1.8, 5));
      crownGeo = kit.geo(new THREE.CylinderGeometry(1.6, 1.1, 0.5, 7));
      for (const [x, y, z] of spots) {
        const k = (v.kind === 'sparse' ? 0.5 : 0.7) + rand() * 0.6;
        const r = rand() * Math.PI;
        trunks.push(place(x, y + 0.9 * k, z, k, k, k, r));
        crowns.push(place(x, y + 1.9 * k, z, k * (0.9 + rand() * 0.4), k, k, r));
        crownColors.push(tint());
      }
      break;
    case 'palm':
      // Palmiers : stipe fin et élevé, couronne étoilée ; quelques arbres feuillus en arrière.
      trunkGeo = kit.geo(new THREE.CylinderGeometry(0.1, 0.16, 3.6, 5));
      crownGeo = kit.geo(new THREE.ConeGeometry(1.5, 0.7, 6, 1, true));
      for (const [x, y, z] of spots) {
        const k = 0.7 + rand() * 0.6;
        const r = rand() * Math.PI;
        trunks.push(place(x, y + 1.8 * k, z, k, k, k, r));
        crowns.push(place(x, y + 3.6 * k, z, k, -k, k, r));
        crownColors.push(tint());
      }
      break;
    default:
      // Forêt : grands arbres à houppier arrondi (plus dense en forêt dense).
      trunkGeo = kit.geo(new THREE.CylinderGeometry(0.15, 0.28, 2.2, 6));
      crownGeo = kit.geo(new THREE.IcosahedronGeometry(1.2, 0));
      for (const [x, y, z] of spots) {
        const k = 0.75 + rand() * (v.kind === 'broadleaf' ? 1 : 0.7);
        const r = rand() * Math.PI;
        trunks.push(place(x, y + 1.1 * k, z, k, k, k, r));
        crowns.push(place(x, y + 2.6 * k, z, k * 1.1, k * (1 + rand() * 0.4), k * 1.1, r));
        crownColors.push(tint());
      }
  }
  kit.instanced(trunkGeo, trunkMat, trunks);
  kit.instanced(crownGeo, leafMat, crowns, crownColors);
}

function rocks(kit: Kit, env: EnvironmentConfig, q: QualitySettings, h: (x: number, z: number) => number, rand: () => number) {
  // Massifs rocheux et inselbergs (blocs granitiques arrondis).
  const geo = kit.geo(new THREE.IcosahedronGeometry(1, 1));
  const mat = kit.mat({ color: 0x8a7a68, roughness: 1, flatShading: true });
  const n = Math.round(26 * q.detail);
  const list: THREE.Matrix4[] = [];
  for (const [x, y, z] of scatter(env, h, rand, n, 0.95)) {
    const big = rand() < 0.25;
    const k = big ? 3 + rand() * 4 : 0.6 + rand() * 1.4;
    list.push(place(x, y + k * 0.3, z, k, k * (big ? 1.4 + rand() : 0.7), k * (0.8 + rand() * 0.4), rand() * 3));
  }
  kit.instanced(geo, mat, list);
}

function city(kit: Kit, q: QualitySettings, h: (x: number, z: number) => number, rand: () => number) {
  // Ville : immeubles et maisons (volumes génériques, enduits clairs, toits de tôle), sur le relief.
  const box = kit.geo(new THREE.BoxGeometry(1, 1, 1));
  box.translate(0, 0.5, 0);
  const wallMat = kit.mat({ color: 0xffffff, roughness: 0.85 });
  const walls: THREE.Matrix4[] = [];
  const tones: THREE.Color[] = [];
  const palette = [0xe8dcc4, 0xd9c7a2, 0xf2ece0, 0xc9a77c, 0xe0b98a, 0xbfc8c4];
  const n = Math.round(150 * q.detail);
  let guard = n * 4;
  while (walls.length < n && guard-- > 0) {
    const a = rand() * Math.PI * 2;
    const d = 2 + Math.sqrt(rand()) * 17;
    const x = Math.cos(a) * d;
    const z = Math.sin(a) * d;
    const y = h(x, z);
    if (y < WATER_LEVEL + 0.5) continue;
    const tall = d < 7 && rand() < 0.35;
    const w = 0.9 + rand() * 1.4;
    walls.push(place(x, y - 0.2, z, w, tall ? 3 + rand() * 6 : 0.8 + rand() * 1.2, w * (0.7 + rand() * 0.6), a));
    tones.push(new THREE.Color(palette[Math.floor(rand() * palette.length)]!));
  }
  kit.instanced(box, wallMat, walls, tones);
}

function village(kit: Kit, q: QualitySettings, h: (x: number, z: number) => number, rand: () => number) {
  // Cases rondes à toit conique de paille, groupées en concession.
  const wall = kit.geo(new THREE.CylinderGeometry(1, 1, 1, 10));
  wall.translate(0, 0.5, 0);
  const roof = kit.geo(new THREE.ConeGeometry(1.35, 1.3, 10));
  roof.translate(0, 0.65, 0);
  const walls: THREE.Matrix4[] = [];
  const roofs: THREE.Matrix4[] = [];
  const n = Math.round(18 * q.detail) + 4;
  for (let i = 0; i < n; i++) {
    const a = rand() * Math.PI * 2;
    const d = 2 + rand() * 7;
    const x = Math.cos(a) * d;
    const z = Math.sin(a) * d;
    const y = h(x, z);
    const k = 0.8 + rand() * 0.4;
    walls.push(place(x, y - 0.1, z, k, k * 1.1, k));
    roofs.push(place(x, y - 0.1 + k * 1.1, z, k, k, k));
  }
  kit.instanced(wall, kit.mat({ color: 0xa8683f, roughness: 1 }), walls);
  kit.instanced(roof, kit.mat({ color: 0xc9a25a, roughness: 1, flatShading: true }), roofs);
}

function waterfall(kit: Kit, env: EnvironmentConfig, h: (x: number, z: number) => number) {
  // Chute d'eau sur la rivière : rideau clair animé au fond du décor.
  const z = -30;
  const x = riverX(z, env.seed);
  const top = Math.max(h(x - 6, z - 4), h(x + 6, z - 4), 4) + 4;
  const g = kit.geo(new THREE.PlaneGeometry(6, top - WATER_LEVEL, 1, 1));
  const mat = kit.mat({ color: 0xe8f4f6, transparent: true, opacity: 0.8, roughness: 0.3, side: THREE.DoubleSide });
  const fall = new THREE.Mesh(g, mat);
  fall.position.set(x, (top + WATER_LEVEL) / 2, z);
  kit.group.add(fall);
  const cliffGeo = kit.geo(new THREE.BoxGeometry(22, top - WATER_LEVEL + 2, 6));
  const cliff = new THREE.Mesh(cliffGeo, kit.mat({ color: 0x6d6358, roughness: 1, flatShading: true }));
  cliff.position.set(x, (top + WATER_LEVEL) / 2 - 1, z - 3.6);
  kit.group.add(cliff);
  kit.updaters.push((t) => (mat.opacity = 0.72 + Math.sin(t * 5) * 0.08));
}
