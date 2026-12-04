/**
 * Offscreen isometric thumbnails of procedural assets (asset catalog, future build menus). One shared renderer;
 * results are cached as data URLs and produced one per animation frame so the UI never stalls.
 */
import * as THREE from 'three';
import { appearanceKey, makeCharacter } from './three/character';
import type { Builder } from './three/geo';
import { getSeason, newBatch, setSeason, type Batch, type Season } from './three/models';
import { NPC_LOOKS } from './looks';
import type { Appearance } from '@parallel/shared';

const SIZE = 192;
let ctx: { r: THREE.WebGLRenderer; scene: THREE.Scene; cam: THREE.OrthographicCamera; solid: THREE.Material; lit: THREE.Material; glass: THREE.Material; water: THREE.Material } | null = null;
const cache = new Map<string, string>();
const queue: { key: string; make: () => THREE.Object3D; done: (url: string) => void }[] = [];
let pumping = false;

function setup() {
  if (ctx) return ctx;
  const r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  r.setPixelRatio(1);
  r.setSize(SIZE, SIZE, false);
  r.outputColorSpace = THREE.SRGBColorSpace;
  r.toneMapping = THREE.ACESFilmicToneMapping;
  r.setClearColor(0, 0);
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight('#dbeafe', '#4b5563', 1.4));
  const sun = new THREE.DirectionalLight('#fff3e0', 2.6);
  sun.position.set(-3, 6, 2);
  scene.add(sun);
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 100);
  const std = (o: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.8, ...o });
  ctx = {
    r,
    scene,
    cam,
    solid: std(),
    lit: std({ roughness: 0.3, emissive: new THREE.Color('#ffc977'), emissiveIntensity: 0.15 }),
    glass: std({ transparent: true, opacity: 0.55 }),
    water: std({ roughness: 0.1, transparent: true, opacity: 0.9 }),
  };
  return ctx;
}

/** Group of meshes from a batch, using the thumbnail materials. */
export function batchObject(B: Batch): THREE.Object3D {
  const c = setup();
  const g = new THREE.Group();
  const add = (b: Builder, m: THREE.Material) => {
    const geo = b.geometry();
    if (geo) g.add(new THREE.Mesh(geo, m));
  };
  add(B.solid, c.solid);
  add(B.lit, c.lit);
  add(B.water, c.water);
  add(B.glass, c.glass);
  for (const sp of B.spinners ?? []) {
    const sg = new THREE.Group();
    sg.position.set(sp.x, sp.y, sp.z);
    sg.rotation.order = 'YXZ';
    sg.rotation.y = sp.yaw ?? 0;
    const geo = sp.geo.geometry();
    if (geo) sg.add(new THREE.Mesh(geo, c.solid));
    const lg = sp.lit?.geometry();
    if (lg) sg.add(new THREE.Mesh(lg, c.lit));
    g.add(sg);
  }
  return g;
}

export function batchThumb(key: string, fill: (B: Batch) => void, season?: Season) {
  return (): THREE.Object3D => {
    const prev = getSeason();
    if (season) setSeason(season);
    const B = newBatch();
    try {
      fill(B);
    } finally {
      setSeason(prev);
    }
    return batchObject(B);
  };
}

export function characterThumb(a: Appearance = NPC_LOOKS[0]!) {
  return (): THREE.Object3D => {
    const ch = makeCharacter(a, setup().solid, false);
    ch.root.rotation.y = 0.3;
    return ch.root;
  };
}
export const charKey = (a: Appearance) => `ch:${appearanceKey(a)}`;

function render(make: () => THREE.Object3D): string {
  const c = setup();
  const obj = make();
  c.scene.add(obj);
  const box = new THREE.Box3().setFromObject(obj);
  const center = box.getCenter(new THREE.Vector3());
  const elev = Math.atan(1 / Math.SQRT2);
  const dir = new THREE.Vector3(Math.cos(elev) * Math.SQRT1_2, Math.sin(elev), Math.cos(elev) * Math.SQRT1_2);
  c.cam.position.copy(center).addScaledVector(dir, 40);
  c.cam.lookAt(center);
  c.cam.updateMatrixWorld();
  // fit: project the box corners into camera space
  const inv = c.cam.matrixWorldInverse;
  let ext = 0.1;
  for (const x of [box.min.x, box.max.x])
    for (const y of [box.min.y, box.max.y])
      for (const z of [box.min.z, box.max.z]) {
        const p = new THREE.Vector3(x, y, z).applyMatrix4(inv);
        ext = Math.max(ext, Math.abs(p.x), Math.abs(p.y));
      }
  ext *= 1.08;
  Object.assign(c.cam, { left: -ext, right: ext, top: ext, bottom: -ext });
  c.cam.updateProjectionMatrix();
  c.r.render(c.scene, c.cam);
  const url = c.r.domElement.toDataURL('image/png');
  c.scene.remove(obj);
  obj.traverse((o) => {
    if (o instanceof THREE.Mesh && !o.geometry.userData.cached) o.geometry.dispose();
  });
  return url;
}

function pump() {
  if (pumping) return;
  pumping = true;
  // small time budget per tick so the world keeps animating while the catalog fills in
  const step = () => {
    const t0 = performance.now();
    while (queue.length && performance.now() - t0 < 12) {
      const job = queue.shift()!;
      let url = cache.get(job.key);
      if (url === undefined) {
        try {
          url = render(job.make);
        } catch (e) {
          console.warn('thumbnail failed', job.key, e);
          url = '';
        }
        cache.set(job.key, url);
      }
      job.done(url);
    }
    if (queue.length) setTimeout(step, 16);
    else pumping = false;
  };
  setTimeout(step, 0);
}

export function thumbnail(key: string, make: () => THREE.Object3D, done: (url: string) => void) {
  const hit = cache.get(key);
  if (hit !== undefined) return done(hit);
  queue.push({ key, make, done });
  pump();
}
