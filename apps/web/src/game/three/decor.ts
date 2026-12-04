/**
 * Block decoration models (visual only): fences, hedges, driveways, parked cars, sheds, playgrounds, cafe terraces,
 * kiosks, planters, bike racks, advertising pillars, containers, pallets, forklifts, trucks, crops, tractors, hay
 * bales and lot fences. Placement is deterministic and comes from `chunkDecor()` in @parallel/world-generator;
 * this file only turns items into low-poly geometry baked into the chunk's existing batch (no new draw calls).
 */
import * as THREE from 'three';
import { WORLD_SEED, type ChunkDTO, type ChunkStatus } from '@parallel/shared';
import { chunkDecor, type DecorItem, type WorldObject } from '@parallel/world-generator';
import { T, col, hash2, rng, tone, type Builder, type Template } from './geo';
import { SNOW, getSeason, tree, type Batch } from './models';
import type { DecorLevel } from '../quality';

// ---------------------------------------------------------------- helpers

/** Unit box without its bottom face (never visible on the ground): 10 triangles instead of 12. */
const BOX = (() => {
  const src = T.box;
  const p = src.attributes.position!;
  const n = src.attributes.normal!;
  const pos: number[] = [];
  const nor: number[] = [];
  for (let t = 0; t < p.count; t += 3) {
    if (n.getY(t) < -0.5) continue;
    for (let k = 0; k < 3; k++) {
      pos.push(p.getX(t + k), p.getY(t + k), p.getZ(t + k));
      nor.push(n.getX(t + k), n.getY(t + k), n.getZ(t + k));
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  return g;
})();

/** Flat upward octagon of diameter 1 (8 triangles) for patches and paving medallions. */
const FLAT8 = (() => {
  const g = new THREE.CircleGeometry(0.5, 8).rotateX(-Math.PI / 2).toNonIndexed();
  g.deleteAttribute('uv');
  return g;
})();

const FACING: readonly [number, number][] = [
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1],
];

/**
 * A local frame on the ground: u runs along the facing direction (rot), v to its right, h up.
 * Shapes are given by their centre (u, v) and their bottom h.
 */
function frame(b: Builder, cx: number, cz: number, y: number, rot: number) {
  const [fx, fz] = FACING[rot & 3]!;
  const sx = -fz;
  const sz = fx;
  const ry = (-(rot & 3) * Math.PI) / 2;
  const at = (u: number, v: number): [number, number] => [cx + u * fx + v * sx, cz + u * fz + v * sz];
  return {
    at,
    /** Box centred on (u, v), standing on h. su along the facing, sv across, sh tall. */
    box(u: number, h: number, v: number, su: number, sh: number, sv: number, c: THREE.Color | string, rx = 0, rz = 0, to: Builder = b) {
      const [x, z] = at(u, v);
      to.add(rx || rz ? 'box' : BOX, x, y + h + sh / 2, z, su, sh, sv, c, ry, rx, rz);
    },
    /** Any template centred at (u, h, v). */
    add(t: Template, u: number, h: number, v: number, su: number, sh: number, sv: number, c: THREE.Color | string, ry2 = 0, rx = 0, rz = 0, to: Builder = b) {
      const [x, z] = at(u, v);
      to.add(t, x, y + h, z, su, sh, sv, c, ry + ry2, rx, rz);
    },
  };
}

const CAR_COLORS = ['#e04848', '#f5c542', '#3a7be0', '#f4f4f6', '#2a2f38', '#3ac0a0', '#ff8a3d', '#8c5cf0'];
const CONTAINER_COLORS = ['#c8553d', '#3a7be0', '#3f8f48', '#e0a526', '#4f6d8f', '#2a9d8f', '#b0413e', '#7a5c8f'];
const ACCENTS = ['#e04848', '#3ac0a0', '#f5c542', '#6366f1'];
const WOOD = '#a8774a';
const WOOD_DARK = '#7a5236';
const METAL = '#3a3f4a';
const GLASS = '#2b3d52';
const winter = () => getSeason() === 'winter';

function hedgeColor(): string {
  switch (getSeason()) {
    case 'spring':
      return '#5fb04a';
    case 'autumn':
      return '#7f9a3e';
    case 'winter':
      return '#4a7f4a';
    default:
      return '#4f9e45';
  }
}

// ---------------------------------------------------------------- linear items

/** Rails + posts along a thin rectangle. */
function railFence(
  b: Builder,
  it: DecorItem,
  y: number,
  o: {
    posts: number;
    post: string;
    rail: string;
    rails: number[];
    h: number;
    panel?: [number, number];
    glass?: Builder;
  },
) {
  const alongX = it.w >= it.d;
  const len = alongX ? it.w : it.d;
  const th = Math.min(it.w, it.d);
  const cx = it.x + it.w / 2;
  const cz = it.y + it.d / 2;
  const [x0, z0] = alongX ? [it.x, cz] : [cx, it.y];
  const F = frame(b, x0, z0, y, alongX ? 0 : 1);
  for (const rh of o.rails) F.box(len / 2, rh, 0, len, 0.025, th * 0.45, o.rail);
  if (o.panel) F.box(len / 2, o.panel[0], 0, len, o.panel[1], th * 0.3, o.rail);
  if (o.glass) F.box(len / 2, 0.02, 0, len, o.h - 0.04, 0.01, '#9aa6b2', 0, 0, o.glass);
  const n = Math.max(1, Math.round(len / o.posts));
  for (let k = 0; k <= n; k++) F.box((k / n) * len, 0, 0, 0.04, o.h, 0.04, o.post);
  if (winter() && o.rails.length) F.box(len / 2, Math.max(...o.rails) + 0.025, 0, len, 0.012, th * 0.5, SNOW);
}

function hedge(b: Builder, it: DecorItem, y: number) {
  const h = 0.24;
  const c = tone(hedgeColor(), ((hash2(it.x * 7, it.y * 7) % 100) / 100 - 0.5) * 0.12);
  b.box(it.x, y, it.y, it.w, h, it.d, c);
  if (winter()) b.box(it.x - 0.01, y + h, it.y - 0.01, it.w + 0.02, 0.04, it.d + 0.02, SNOW);
}

// ---------------------------------------------------------------- vehicles & props

/** Parked car facing +u, ~0.68 long. Simplified (box wheels) — it never moves. */
export function parkedCar(b: Builder, cx: number, cz: number, y: number, rot: number, v: number, glass: Builder = b) {
  const F = frame(b, cx, cz, y, rot);
  const body = CAR_COLORS[v % CAR_COLORS.length]!;
  for (const u of [-0.21, 0.21]) F.box(u, 0, 0, 0.14, 0.12, 0.35, '#1d2027');
  F.box(0, 0.06, 0, 0.68, 0.15, 0.34, body);
  F.box(-0.04, 0.21, 0, 0.36, 0.12, 0.3, GLASS, 0, 0, glass);
  F.box(-0.04, 0.33, 0, 0.3, 0.02, 0.28, body);
  F.box(0.33, 0.1, 0, 0.025, 0.05, 0.28, '#2a2f38');
  if (winter()) {
    F.box(-0.04, 0.35, 0, 0.28, 0.025, 0.26, SNOW);
    F.box(0.22, 0.21, 0, 0.18, 0.015, 0.3, SNOW);
  }
}

/** Box truck facing +u (cab in front), ~1.76 long. */
function truck(b: Builder, cx: number, cz: number, y: number, rot: number, v: number) {
  const F = frame(b, cx, cz, y, rot);
  const cab = ['#f4f4f6', '#3a7be0', '#e04848', '#f5c542'][v % 4]!;
  for (const u of [-0.7, -0.5, 0.62]) F.box(u, 0, 0, 0.17, 0.16, 0.44, '#1d2027');
  F.box(-0.2, 0.08, 0, 1.3, 0.06, 0.4, METAL);
  F.box(-0.24, 0.14, 0, 1.24, 0.46, 0.44, v % 2 ? '#e8e4dc' : '#f4f4f6');
  F.box(-0.24, 0.42, 0, 1.25, 0.06, 0.45, cab);
  F.box(0.64, 0.08, 0, 0.42, 0.24, 0.42, cab);
  F.box(0.6, 0.32, 0, 0.3, 0.16, 0.4, cab);
  F.box(0.76, 0.32, 0, 0.02, 0.12, 0.36, GLASS);
  if (winter()) F.box(-0.24, 0.6, 0, 1.2, 0.02, 0.42, SNOW);
}

function forklift(b: Builder, cx: number, cz: number, y: number, rot: number) {
  const F = frame(b, cx, cz, y, rot);
  for (const u of [-0.12, 0.12]) for (const s of [-0.12, 0.12]) F.box(u, 0, s, 0.1, 0.1, 0.05, '#1d2027');
  F.box(-0.02, 0.04, 0, 0.36, 0.14, 0.24, '#f2b24a');
  F.box(-0.18, 0.04, 0, 0.08, 0.2, 0.24, METAL);
  for (const s of [-0.09, 0.09]) for (const u of [-0.12, 0.08]) F.box(u, 0.18, s, 0.02, 0.2, 0.02, METAL);
  F.box(-0.02, 0.38, 0, 0.24, 0.02, 0.22, METAL);
  for (const s of [-0.07, 0.07]) F.box(0.2, 0.04, s, 0.03, 0.42, 0.03, METAL);
  for (const s of [-0.06, 0.06]) F.box(0.3, 0.02, s, 0.2, 0.015, 0.03, '#9aa1ab');
  F.box(0.33, 0.035, 0, 0.18, 0.05, 0.18, '#b98d5e');
}

function tractor(b: Builder, cx: number, cz: number, y: number, rot: number, v: number) {
  const F = frame(b, cx, cz, y, rot);
  const body = v % 2 ? '#c8553d' : '#3f8f48';
  for (const s of [-0.17, 0.17]) F.add('cyl8', -0.14, 0.13, s, 0.26, 0.07, 0.26, '#1d2027', 0, Math.PI / 2);
  for (const s of [-0.15, 0.15]) F.box(0.2, 0, s, 0.13, 0.13, 0.05, '#1d2027');
  F.box(0.12, 0.08, 0, 0.32, 0.12, 0.2, body);
  F.box(-0.12, 0.08, 0, 0.22, 0.12, 0.24, body);
  F.box(-0.13, 0.2, 0, 0.18, 0.18, 0.2, GLASS);
  F.box(-0.13, 0.38, 0, 0.22, 0.03, 0.24, body);
  F.box(0.2, 0.2, 0.06, 0.02, 0.12, 0.02, METAL);
  if (winter()) F.box(-0.13, 0.41, 0, 0.2, 0.02, 0.22, SNOW);
}

function shed(b: Builder, cx: number, cz: number, y: number, rot: number, v: number) {
  const F = frame(b, cx, cz, y, rot);
  const wall = ['#b5654a', '#8fae9b', '#d9c49a', '#6f8fae'][v % 4]!;
  const roof = winter() ? SNOW : ['#5b4334', '#3f4a5c', '#7a5236', '#4f6d8f'][v % 4]!;
  F.box(0, 0, 0, 0.6, 0.3, 0.5, wall);
  for (const s of [-1, 1]) F.box(0, 0.36, s * 0.14, 0.68, 0.025, 0.32, roof, s * 0.42);
  F.box(0, 0.3, 0, 0.6, 0.08, 0.04, wall);
  F.box(0.305, 0, 0.05, 0.01, 0.22, 0.16, tone(wall, -0.3));
}

function mailbox(b: Builder, cx: number, cz: number, y: number, rot: number, v: number) {
  const F = frame(b, cx, cz, y, rot);
  F.box(0, 0, 0, 0.025, 0.16, 0.025, WOOD_DARK);
  F.box(0, 0.16, 0, 0.1, 0.06, 0.07, ['#3a7be0', '#e04848', '#2a2f38', '#5b7f52'][v % 4]!);
  F.box(-0.02, 0.2, 0.04, 0.015, 0.06, 0.01, '#e04848');
  if (winter()) F.box(0, 0.22, 0, 0.1, 0.015, 0.07, SNOW);
}

function gardenBed(b: Builder, cx: number, cz: number, y: number, rot: number, v: number) {
  const F = frame(b, cx, cz, y, rot);
  F.box(0, 0, 0, 0.72, 0.07, 0.44, WOOD);
  F.box(0, 0.07, 0, 0.66, 0.005, 0.38, '#5a3d2b');
  const s = getSeason();
  if (s === 'winter') {
    F.box(0, 0.07, 0, 0.7, 0.03, 0.42, SNOW);
    return;
  }
  const plant = s === 'autumn' ? '#b5872f' : s === 'spring' ? '#8fd05a' : '#4f9e45';
  const hh = s === 'spring' ? 0.04 : 0.08;
  for (const r of [-0.1, 0.1]) F.box(0, 0.075, r, 0.6, hh, 0.07, plant);
  if (s === 'summer' || s === 'autumn') {
    const fruit = s === 'autumn' ? '#ff8a3d' : ['#e04848', '#f5c542', '#e04848', '#b04cff'][v % 4]!;
    for (let k = -2; k <= 2; k++) F.box(k * 0.12, 0.075 + hh, (k % 2) * 0.1, 0.04, 0.035, 0.04, fruit);
  }
}

function playground(b: Builder, G: Builder, it: DecorItem, y: number) {
  const cx = it.x + it.w / 2;
  const cz = it.y + it.d / 2;
  G.flat(it.x, it.y, it.x + it.w, it.y + it.d, y + 0.006, winter() ? '#e6ebf0' : it.v % 2 ? '#e8d6a0' : '#d98c6a');
  const F = frame(b, cx, cz, y, it.rot ? 1 : 0);
  const posts = '#3a7be0';
  // slide tower with a roof and a yellow slide
  for (const u of [-0.55, -0.25]) for (const v of [-0.55, -0.25]) F.box(u, 0, v, 0.04, 0.6, 0.04, posts);
  F.box(-0.4, 0.3, -0.4, 0.34, 0.04, 0.34, WOOD);
  F.add('cone6', -0.4, 0.75, -0.4, 0.5, 0.3, 0.5, winter() ? SNOW : '#e04848', Math.PI / 6);
  F.box(-0.02, 0.15, -0.4, 0.52, 0.03, 0.18, '#f5c542', 0, -0.62);
  // swing frame with two seats
  for (const v of [0.15, 0.65]) for (const s of [-1, 1]) F.box(0.32 + s * 0.1, 0, v, 0.035, 0.56, 0.035, '#e04848', 0, s * 0.33);
  F.box(0.32, 0.52, 0.4, 0.04, 0.04, 0.56, '#e04848');
  for (const v of [0.3, 0.5]) {
    F.box(0.32, 0.14, v, 0.012, 0.38, 0.012, METAL);
    F.box(0.32, 0.12, v, 0.12, 0.025, 0.08, it.v % 2 ? '#3ac0a0' : '#f5c542');
  }
  // sandbox / seesaw
  if (it.v >= 2) {
    F.box(-0.4, 0, 0.42, 0.42, 0.06, 0.42, WOOD);
    F.box(-0.4, 0.06, 0.42, 0.36, 0.005, 0.36, winter() ? SNOW : '#ecd7a0');
  } else {
    F.box(-0.4, 0, 0.42, 0.06, 0.08, 0.06, METAL);
    F.box(-0.4, 0.08, 0.42, 0.06, 0.025, 0.6, '#3ac0a0', 0.12);
  }
}

function bench(b: Builder, cx: number, cz: number, y: number, rot: number) {
  const F = frame(b, cx, cz, y, rot);
  F.box(0, 0.1, 0, 0.16, 0.03, 0.5, WOOD);
  F.box(-0.065, 0.13, 0, 0.03, 0.12, 0.5, WOOD);
  for (const v of [-0.2, 0.2]) F.box(0, 0, v, 0.12, 0.1, 0.03, METAL);
  if (winter()) F.box(0, 0.13, 0, 0.14, 0.015, 0.48, SNOW);
}

/** Cafe terrace: a deck and one table per tile; umbrellas from spring to autumn. */
function terrace(b: Builder, G: Builder, it: DecorItem, y: number) {
  G.flat(it.x + 0.06, it.y + 0.06, it.x + it.w - 0.06, it.y + it.d - 0.06, y + 0.006, '#c79a6b');
  const s = getSeason();
  const color = ACCENTS[it.v % ACCENTS.length]!;
  for (let ty = 0; ty < it.d; ty++)
    for (let tx = 0; tx < it.w; tx++) {
      const F = frame(b, it.x + tx + 0.5, it.y + ty + 0.5, y, it.rot);
      F.add('cyl6', 0, 0.17, 0, 0.36, 0.025, 0.36, '#f1ede6');
      F.box(0, 0, 0, 0.04, 0.17, 0.04, METAL);
      for (const v of [-0.26, 0.26]) {
        F.box(0, 0, v, 0.13, 0.1, 0.12, METAL);
        F.box(0, 0.1, v + Math.sign(v) * 0.05, 0.13, 0.12, 0.025, color);
      }
      if (s !== 'winter') {
        F.box(0, 0.19, 0, 0.025, 0.42, 0.025, '#f1ede6');
        F.add('cone6', 0, 0.66, 0, 0.82, 0.16, 0.82, (tx + ty) % 2 ? color : '#f1ede6', Math.PI / 6);
      } else F.add('cone6', 0, 0.38, 0, 0.08, 0.42, 0.08, color);
    }
  // a low planter rail on the outer edge
  const [fx, fz] = FACING[it.rot & 3]!;
  const ex = fx > 0 ? it.x + it.w - 0.12 : fx < 0 ? it.x + 0.04 : it.x + 0.06;
  const ez = fz > 0 ? it.y + it.d - 0.12 : fz < 0 ? it.y + 0.04 : it.y + 0.06;
  const [ew, ed] = fx !== 0 ? [0.08, it.d - 0.12] : [it.w - 0.12, 0.08];
  b.box(ex, y, ez, ew, 0.1, ed, '#8a663e');
  b.box(ex, y + 0.1, ez, ew, 0.05, ed, s === 'winter' ? SNOW : hedgeColor());
}

function kiosk(B: Batch, cx: number, cz: number, y: number, rot: number, v: number) {
  const b = B.solid;
  const F = frame(b, cx, cz, y, rot);
  const body = ['#3f8f6a', '#f4f4f6', '#e8d6c0', '#6b4a35'][v % 4]!;
  const roof = ['#2f6d52', '#e04848', '#f5c542', '#3a2a20'][v % 4]!;
  F.box(-0.04, 0, 0, 0.44, 0.42, 0.56, body);
  F.box(0.19, 0.18, 0, 0.012, 0.16, 0.42, GLASS, 0, 0, B.lit);
  F.box(0.22, 0.14, 0, 0.1, 0.03, 0.5, tone(body, -0.15));
  F.box(0.02, 0.42, 0, 0.6, 0.05, 0.64, winter() ? SNOW : roof);
  F.box(0.26, 0.33, 0, 0.12, 0.03, 0.6, roof, 0, -0.5);
  if (v % 4 === 0) for (let k = -1; k <= 1; k++) F.box(0.2, 0.02, k * 0.15, 0.04, 0.12, 0.1, ACCENTS[(k + 1) % 4]!);
  if (v % 4 === 2 && !winter()) for (let k = -1; k <= 1; k++) F.add('ico0', 0.27, 0.06, k * 0.16, 0.12, 0.1, 0.12, ['#ff6fae', '#ffd23f', '#b04cff'][k + 1]!);
}

function planter(b: Builder, cx: number, cz: number, y: number, rot: number, v: number) {
  const F = frame(b, cx, cz, y, rot);
  F.box(0, 0, 0, 0.3, 0.16, 0.76, v % 2 ? '#c9c2b5' : '#8a663e');
  if (winter()) {
    F.box(0, 0.16, 0, 0.28, 0.04, 0.74, SNOW);
    return;
  }
  const g = hedgeColor();
  F.add('ico0', 0, 0.2, -0.18, 0.3, 0.2, 0.34, g, v);
  F.add('ico0', 0, 0.2, 0.18, 0.3, 0.2, 0.34, tone(g, 0.08), v + 1);
  if (getSeason() !== 'autumn') for (const s of [-0.3, 0, 0.3]) F.box(0.02, 0.24, s, 0.06, 0.06, 0.06, ['#ff6fae', '#ffd23f', '#ffffff', '#ff8a3d'][(v + Math.round(s * 10)) & 3]!);
}

function bikeRack(b: Builder, cx: number, cz: number, y: number, rot: number, v: number) {
  const F = frame(b, cx, cz, y, rot);
  for (const s of [-0.22, 0, 0.22]) {
    for (const u of [-0.08, 0.08]) F.box(u, 0, s, 0.02, 0.16, 0.02, '#9aa1ab');
    F.box(0, 0.16, s, 0.18, 0.02, 0.02, '#9aa1ab');
  }
  for (let k = 0; k <= v % 2; k++) {
    const s = -0.11 + k * 0.22;
    const c = ACCENTS[(v + k) % ACCENTS.length]!;
    for (const u of [-0.15, 0.15]) F.add('cyl6', u, 0.09, s, 0.18, 0.015, 0.18, '#1d2027', 0, Math.PI / 2);
    F.box(0, 0.09, s, 0.3, 0.025, 0.02, c);
    F.box(0.04, 0.16, s, 0.02, 0.08, 0.02, c);
  }
}

function pillar(b: Builder, cx: number, cz: number, y: number, v: number) {
  b.add('cyl8', cx, y + 0.35, cz, 0.24, 0.7, 0.24, '#2f5d50');
  b.add('cyl8', cx, y + 0.38, cz, 0.27, 0.42, 0.27, ACCENTS[v % ACCENTS.length]!);
  b.add('cyl8', cx, y + 0.47, cz, 0.275, 0.1, 0.275, '#f1ede6');
  b.add('cone8', cx, y + 0.78, cz, 0.3, 0.16, 0.3, winter() ? SNOW : '#2f5d50');
}

function containers(b: Builder, it: DecorItem, y: number) {
  const alongX = it.w >= it.d;
  const len = (alongX ? it.w : it.d) - 0.05;
  const width = alongX ? it.d : it.w;
  const F = frame(b, it.x + it.w / 2, it.y + it.d / 2, y, alongX ? 0 : 1);
  const lanes = it.v % 3 === 0 ? 1 : 2;
  const cw = Math.min(0.4, width / lanes - 0.02);
  for (let l = 0; l < lanes; l++) {
    const s = lanes === 1 ? 0 : (l - 0.5) * (width / 2);
    const c = CONTAINER_COLORS[(it.v + l * 3) % CONTAINER_COLORS.length]!;
    const stack = l === 0 && it.v % 2 === 1 ? 2 : 1;
    for (let k = 0; k < stack; k++) {
      const cc = k ? CONTAINER_COLORS[(it.v + 5) % CONTAINER_COLORS.length]! : c;
      F.box(0, k * 0.42, s, len, 0.42, cw, cc);
      F.box(len / 2 + 0.004, k * 0.42 + 0.04, s, 0.01, 0.34, cw - 0.06, tone(cc, -0.25));
      for (const r of [-0.25, 0.25]) F.box(r * len, k * 0.42 + 0.05, s, 0.03, 0.32, cw + 0.012, tone(cc, -0.12));
    }
    if (winter()) F.box(0, stack * 0.42, s, len, 0.02, cw, SNOW);
  }
}

function pallets(b: Builder, cx: number, cz: number, y: number, v: number) {
  const r = rng(v * 131 + Math.floor(cx * 7) + Math.floor(cz * 13));
  const spots: [number, number][] = [
    [-0.2, -0.2],
    [0.2, -0.2],
    [-0.2, 0.2],
    [0.2, 0.2],
  ];
  for (const [u, w] of spots) {
    if (r() < 0.25) continue;
    const n = 1 + Math.floor(r() * 3);
    for (let k = 0; k < n; k++) b.box(cx + u - 0.17, y + k * 0.06, cz + w - 0.17, 0.34, 0.05, 0.34, k % 2 ? '#b48a5a' : '#c49a68');
    const top = y + n * 0.06;
    if (r() < 0.6) {
      b.box(cx + u - 0.14, top, cz + w - 0.14, 0.28, 0.2, 0.28, r() < 0.5 ? '#c9a26b' : '#9b7448');
      if (winter()) b.box(cx + u - 0.14, top + 0.2, cz + w - 0.14, 0.28, 0.015, 0.28, SNOW);
    }
  }
}

function hayBales(b: Builder, cx: number, cz: number, y: number, v: number) {
  const r = rng(v * 97 + Math.floor(cx * 11) + Math.floor(cz * 17));
  const hay = '#d9b45a';
  if (v % 2 === 0) {
    // round bales
    for (const [u, w] of [
      [-0.2, -0.15],
      [0.2, 0.05],
      [-0.1, 0.28],
    ] as const) {
      if (r() < 0.2) continue;
      const rot = r() * Math.PI;
      b.add('cyl8', cx + u, y + 0.15, cz + w, 0.3, 0.28, 0.3, tone(hay, (r() - 0.5) * 0.1), rot, 0, Math.PI / 2);
      if (winter()) b.add('box', cx + u, y + 0.3, cz + w, 0.24, 0.02, 0.2, SNOW, rot);
    }
  } else {
    // square bales, a small stack
    for (const [u, w, h] of [
      [-0.15, -0.1, 0],
      [0.15, -0.1, 0],
      [0, -0.1, 0.14],
      [0, 0.22, 0],
    ] as const) {
      b.box(cx + u - 0.14, y + h, cz + w - 0.09, 0.28, 0.14, 0.18, tone(hay, (r() - 0.5) * 0.1));
      if (winter() && (h > 0 || w > 0)) b.box(cx + u - 0.14, y + h + 0.14, cz + w - 0.09, 0.28, 0.015, 0.18, SNOW);
    }
  }
}

function scarecrow(b: Builder, cx: number, cz: number, y: number) {
  b.box(cx - 0.02, y, cz - 0.02, 0.04, 0.5, 0.04, WOOD_DARK);
  b.box(cx - 0.18, y + 0.36, cz - 0.015, 0.36, 0.03, 0.03, WOOD_DARK);
  b.box(cx - 0.08, y + 0.22, cz - 0.05, 0.16, 0.18, 0.1, '#3a7be0');
  b.add('ico0', cx, y + 0.48, cz, 0.12, 0.12, 0.12, '#e8c890');
  b.add('cone6', cx, y + 0.57, cz, 0.22, 0.1, 0.22, winter() ? SNOW : '#b5872f');
}

// ---------------------------------------------------------------- flat items

function driveway(G: Builder, it: DecorItem, y: number) {
  G.flat(it.x, it.y, it.x + it.w, it.y + it.d, y + 0.004, winter() ? '#cdd2d8' : '#b9b4ab');
}

function path(G: Builder, it: DecorItem, y: number) {
  const along = it.d >= it.w;
  const len = along ? it.d : it.w;
  const stone = winter() ? '#d7dce2' : '#d4cab6';
  for (let k = 0; k < Math.floor(len / 0.33); k++) {
    const a = 0.06 + k * 0.33;
    if (along) G.flat(it.x, it.y + a, it.x + it.w, it.y + a + 0.24, y + 0.004, stone);
    else G.flat(it.x + a, it.y, it.x + a + 0.24, it.y + it.d, y + 0.004, stone);
  }
}

function parking(G: Builder, it: DecorItem, y: number) {
  G.flat(it.x + 0.04, it.y + 0.04, it.x + it.w - 0.04, it.y + it.d - 0.04, y + 0.004, '#5a606b');
  const line = '#e9ecef';
  // slot lines at every tile boundary across the strip (cars stand across the short side)
  if (it.w > it.d)
    for (let k = 0; k <= it.w; k++)
      G.flat(
        it.x + k - 0.02 + (k === 0 ? 0.06 : k === it.w ? -0.06 : 0),
        it.y + 0.1,
        it.x + k + 0.02 + (k === 0 ? 0.06 : k === it.w ? -0.06 : 0),
        it.y + it.d - 0.1,
        y + 0.006,
        line,
      );
  else
    for (let k = 0; k <= it.d; k++)
      G.flat(
        it.x + 0.1,
        it.y + k - 0.02 + (k === 0 ? 0.06 : k === it.d ? -0.06 : 0),
        it.x + it.w - 0.1,
        it.y + k + 0.02 + (k === 0 ? 0.06 : k === it.d ? -0.06 : 0),
        y + 0.006,
        line,
      );
}

function paving(G: Builder, it: DecorItem, y: number) {
  const band = ['#c9b48f', '#b7a487', '#cdb08a'][it.v % 3]!;
  const i = 0.12;
  const t = 0.12;
  const x0 = it.x + i;
  const z0 = it.y + i;
  const x1 = it.x + it.w - i;
  const z1 = it.y + it.d - i;
  const h = y + 0.005;
  G.flat(x0, z0, x1, z0 + t, h, band);
  G.flat(x0, z1 - t, x1, z1, h, band);
  G.flat(x0, z0 + t, x0 + t, z1 - t, h, band);
  G.flat(x1 - t, z0 + t, x1, z1 - t, h, band);
  if (Math.min(it.w, it.d) >= 3) {
    // a ring of darker slabs around the planter in the middle
    const cx = it.x + it.w / 2;
    const cz = it.y + it.d / 2;
    G.add(FLAT8, cx, h, cz, 1.3, 1, 1.3, band, Math.PI / 8);
  } else {
    // a strip of darker slabs down the middle
    const alongX = it.w >= it.d;
    const cx = it.x + it.w / 2;
    const cz = it.y + it.d / 2;
    if (alongX) G.flat(x0 + t + 0.1, cz - 0.08, x1 - t - 0.1, cz + 0.08, h, tone(band, 0.1));
    else G.flat(cx - 0.08, z0 + t + 0.1, cx + 0.08, z1 - t - 0.1, h, tone(band, 0.1));
  }
}

function loadingBay(G: Builder, it: DecorItem, y: number) {
  const h = y + 0.005;
  G.flat(it.x + 0.04, it.y + 0.04, it.x + it.w - 0.04, it.y + it.d - 0.04, h, '#8e939b');
  const alongX = it.w >= it.d;
  const len = alongX ? it.w : it.d;
  const yellow = '#f2c230';
  for (let a = 0.12; a + 0.16 < len; a += 0.4) {
    if (alongX) G.flat(it.x + a, it.y + 0.12, it.x + a + 0.16, it.y + it.d - 0.12, h + 0.002, yellow);
    else G.flat(it.x + 0.12, it.y + a, it.x + it.w - 0.12, it.y + a + 0.16, h + 0.002, yellow);
  }
}

function crops(b: Builder, it: DecorItem, y: number) {
  const s = getSeason();
  if (s === 'winter') {
    // furrows under the snow
    for (let k = 0; k < 3; k++) b.box(it.x + 0.08, y, it.y + 0.14 + k * 0.32, it.w - 0.16, 0.035, 0.1, k % 2 ? '#dfe6ec' : '#e6ecf1');
    return;
  }
  const h0 = y + 0.05;
  const kind = it.v % 4;
  const x0 = it.x + 0.08;
  const len = it.w - 0.16;
  for (let k = 0; k < 3; k++) {
    const z = it.y + 0.11 + k * 0.32;
    if (s === 'spring') {
      b.box(x0, h0, z + 0.03, len, kind === 1 ? 0.06 : 0.04, 0.08, kind === 2 ? '#9fd86a' : '#8fd05a');
      continue;
    }
    switch (kind) {
      case 0: // wheat
        b.box(x0, h0, z, len, s === 'autumn' ? 0.14 : 0.16, 0.14, s === 'autumn' ? '#e0b84a' : '#b8c255');
        break;
      case 1: // corn
        b.box(x0, h0, z + 0.01, len, s === 'autumn' ? 0.24 : 0.28, 0.12, s === 'autumn' ? '#c9a85a' : '#5fa843');
        b.box(x0, h0 + (s === 'autumn' ? 0.24 : 0.28), z + 0.04, len, 0.04, 0.06, s === 'autumn' ? '#a88a48' : '#e4d36a');
        break;
      case 2: // cabbage / lettuce
        b.box(x0, h0, z + 0.01, len, 0.08, 0.13, s === 'autumn' ? '#8fae5a' : '#7fbf4f');
        b.box(x0 + 0.05, h0 + 0.08, z + 0.04, len - 0.1, 0.03, 0.07, s === 'autumn' ? '#a4b86a' : '#9ad46a');
        break;
      default: // pumpkins: vines, fruit in autumn
        b.box(x0, h0, z + 0.03, len, 0.04, 0.1, s === 'autumn' ? '#7f8a3e' : '#5fae4b');
        if (s === 'autumn' && k === 1) for (let a = 0.25; a < len; a += 0.5) b.add(BOX, x0 + a, h0 + 0.06, z + 0.08, 0.16, 0.12, 0.16, '#f08a2c', a * 3);
    }
  }
}

/** A low rope fence around an empty 4×4 lot (corners skipped where the plot's own stakes stand). */
function lotFence(b: Builder, G: Builder, it: DecorItem, y: number, o: { stakes: boolean; tufts: boolean }) {
  const i = 0.1;
  const x0 = it.x + i;
  const z0 = it.y + i;
  const x1 = it.x + it.w - i;
  const z1 = it.y + it.d - i;
  const post = '#b48a5a';
  const rope = '#efe7d4';
  const ph = 0.15;
  // rope rails (an opening in the middle of the +z side)
  b.box(x0, y + 0.11, z0 - 0.008, x1 - x0, 0.016, 0.016, rope);
  b.box(x0 - 0.008, y + 0.11, z0, 0.016, 0.016, z1 - z0, rope);
  b.box(x1 - 0.008, y + 0.11, z0, 0.016, 0.016, z1 - z0, rope);
  b.box(x0, y + 0.11, z1 - 0.008, 1.4, 0.016, 0.016, rope);
  b.box(x1 - 1.4, y + 0.11, z1 - 0.008, 1.4, 0.016, 0.016, rope);
  const pts: [number, number][] = [];
  for (let k = 2; k < it.w; k += 2) pts.push([it.x + k, z0]);
  for (let k = 2; k < it.d; k += 2) pts.push([x0, it.y + k], [x1, it.y + k]);
  pts.push([x0 + 1.4, z1], [x1 - 1.4, z1]);
  if (!o.stakes) pts.push([x0, z0], [x1, z0], [x0, z1], [x1, z1]);
  for (const [px, pz] of pts) {
    if (Math.abs(pz - z1) < 0.01 && px > x0 + 1.45 && px < x1 - 1.45) continue;
    b.box(px - 0.025, y, pz - 0.025, 0.05, ph, 0.05, post);
  }
  // a bare patch (and, on High, tufts of tall grass) so the empty lot is not a flat sheet
  const r = rng(it.v * 7 + it.x * 131 + it.y * 977);
  const s = getSeason();
  if (s !== 'winter') {
    const px = it.x + 0.8 + r() * 2;
    const pz = it.y + 0.8 + r() * 2;
    G.add(FLAT8, px, y + 0.004, pz, 0.9 + r() * 0.5, 1, 0.7 + r() * 0.4, s === 'autumn' ? '#b39a5c' : '#b8a074', r() * 3);
  }
  if (!o.tufts) return;
  const tuft = s === 'winter' ? '#c9d6c2' : s === 'autumn' ? '#b5a24a' : '#6fae4a';
  for (let k = 0; k < 4; k++) b.add('cone6', it.x + 0.4 + r() * 3.2, y + 0.06, it.y + 0.4 + r() * 3.2, 0.14, 0.12, 0.14, tone(tuft, (r() - 0.5) * 0.15), r() * 3);
}

// ---------------------------------------------------------------- dispatch

/** Draws one decor item. `G` is the ground builder (flat paint), `y` the ground height under it. */
export function drawDecor(B: Batch, G: Builder, it: DecorItem, y: number, o: { stakes?: boolean; detail?: boolean } = {}) {
  const S = B.solid;
  const cx = it.x + it.w / 2;
  const cz = it.y + it.d / 2;
  switch (it.kind) {
    case 'driveway':
      return driveway(G, it, y);
    case 'path':
      return path(G, it, y);
    case 'parking':
      return parking(G, it, y);
    case 'paving':
      return paving(G, it, y);
    case 'loadingbay':
      return loadingBay(G, it, y);
    case 'crops':
      return crops(S, it, y);
    case 'fence':
      return it.v === 0
        ? railFence(S, it, y, {
            posts: 0.5,
            post: '#f4f4f6',
            rail: '#f4f4f6',
            rails: [0.06, 0.13],
            h: 0.17,
          })
        : railFence(S, it, y, {
            posts: 1,
            post: WOOD_DARK,
            rail: WOOD,
            rails: [],
            panel: [0.03, 0.15],
            h: 0.2,
          });
    case 'hedge':
      return hedge(S, it, y);
    case 'chainfence':
      return railFence(S, it, y, {
        posts: 1,
        post: '#8e959e',
        rail: '#8e959e',
        rails: [0.3],
        h: 0.32,
        glass: B.glass,
      });
    case 'farmfence':
      return railFence(S, it, y, {
        posts: 1,
        post: WOOD_DARK,
        rail: '#9b7448',
        rails: [0.07, 0.15],
        h: 0.19,
      });
    case 'car':
      return parkedCar(S, cx, cz, y, it.rot, it.v, B.glass);
    case 'truck':
      return truck(S, cx, cz, y, it.rot, it.v);
    case 'forklift':
      return forklift(S, cx, cz, y, it.rot);
    case 'tractor':
      return tractor(S, cx, cz, y, it.rot, it.v);
    case 'shed':
      return shed(S, cx, cz, y, it.rot, it.v);
    case 'mailbox':
      return mailbox(S, cx, cz, y, it.rot, it.v);
    case 'gardenbed':
      return gardenBed(S, cx, cz, y, it.rot, it.v);
    case 'tree': {
      if (it.v >= 4) {
        S.add('cyl8', cx, y + 0.06, cz, 0.7, 0.12, 0.7, '#c9c2b5');
        S.add(FLAT8, cx, y + 0.121, cz, 0.6, 1, 0.6, winter() ? SNOW : '#6a5444');
        tree(S, cx, cz, y + 0.12, it.v % 2 ? 'oak' : 'pine', it.v, 0.9);
        return;
      }
      const kind = ['oak', 'pine', 'oak', 'bush'][it.v % 4]!;
      tree(S, cx, cz, y, kind, it.v, it.v % 4 === 3 ? 1.5 : 0.85);
      if (it.v % 4 === 2 && getSeason() === 'summer')
        for (let k = 0; k < 5; k++) S.add(BOX, cx + Math.cos(k * 1.3) * 0.26, y + 0.55 + (k % 3) * 0.09, cz + Math.sin(k * 1.3) * 0.26, 0.06, 0.06, 0.06, '#e04848', k);
      return;
    }
    case 'playground':
      return playground(S, G, it, y);
    case 'bench':
      return bench(S, cx, cz, y, it.w > it.d ? 1 : 0);
    case 'terrace':
      return terrace(S, G, it, y);
    case 'kiosk':
      return kiosk(B, cx, cz, y, it.rot, it.v);
    case 'planter':
      return planter(S, cx, cz, y, it.rot, it.v);
    case 'bikerack':
      return bikeRack(S, cx, cz, y, it.rot, it.v);
    case 'pillar':
      return pillar(S, cx, cz, y, it.v);
    case 'containers':
      return containers(S, it, y);
    case 'pallets':
      return pallets(S, cx, cz, y, it.v);
    case 'haybales':
      return hayBales(S, cx, cz, y, it.v);
    case 'scarecrow':
      return scarecrow(S, cx, cz, y);
    case 'lot':
      return lotFence(S, G, it, y, {
        stakes: o.stakes ?? false,
        tufts: o.detail ?? true,
      });
  }
}

// ---------------------------------------------------------------- chunk hook

/**
 * Bakes a chunk's block decoration into its batch (`B`) and ground builder. Items on tiles with a building from
 * the API are dropped (a lot gets its fence only while it is empty). `level`: 0 = flat ground marks only,
 * 1 = + main props, 2 = everything.
 */
export function addBlockDecor(
  d: ChunkDTO,
  objects: readonly WorldObject[],
  statusOf: (cx: number, cy: number) => ChunkStatus,
  B: Batch,
  ground: Builder,
  occupied: ReadonlySet<number>,
  heightAt: (x: number, y: number) => number,
  level: DecorLevel,
) {
  const items = chunkDecor(WORLD_SEED, d.cx, d.cy, statusOf, objects);
  if (!items.length) return;
  const stakes = new Set(d.plots.filter((p) => p.status === 'available').map((p) => hash2(p.x, p.y)));
  for (const it of items) {
    if (it.tier > level) continue;
    let blocked = false;
    for (let y = Math.floor(it.y); y < Math.ceil(it.y + it.d) && !blocked; y++)
      for (let x = Math.floor(it.x); x < Math.ceil(it.x + it.w) && !blocked; x++) if (occupied.has(hash2(x, y))) blocked = true;
    if (blocked) continue;
    const y = heightAt(Math.floor(it.x + it.w / 2), Math.floor(it.y + it.d / 2));
    drawDecor(B, ground, it, y, {
      stakes: it.kind === 'lot' && stakes.has(hash2(it.x, it.y)),
      detail: level >= 2,
    });
  }
}

/** Sample items for the asset catalog: [label, item] drawn around the origin. */
export const DECOR_SAMPLES: [string, DecorItem][] = (
  [
    ['parked car', 'car', 0.68, 0.34, 0, 2],
    ['truck', 'truck', 1.76, 0.44, 0, 1],
    ['forklift', 'forklift', 0.5, 0.3, 0, 0],
    ['tractor', 'tractor', 0.7, 0.42, 0, 0],
    ['shed', 'shed', 0.66, 0.56, 0, 1],
    ['mailbox', 'mailbox', 0.1, 0.1, 0, 0],
    ['garden bed', 'gardenbed', 0.72, 0.44, 0, 0],
    ['fruit tree', 'tree', 0.6, 0.6, 0, 2],
    ['playground', 'playground', 1.8, 1.8, 0, 2],
    ['cafe terrace', 'terrace', 2, 1, 1, 0],
    ['news kiosk', 'kiosk', 0.72, 0.56, 1, 0],
    ['food kiosk', 'kiosk', 0.72, 0.56, 1, 1],
    ['planter', 'planter', 0.8, 0.34, 1, 1],
    ['bike rack', 'bikerack', 0.7, 0.3, 1, 1],
    ['ad pillar', 'pillar', 0.32, 0.32, 0, 2],
    ['containers', 'containers', 1.9, 0.8, 0, 1],
    ['pallets', 'pallets', 0.8, 0.8, 0, 1],
    ['hay bales', 'haybales', 0.9, 0.9, 0, 0],
    ['scarecrow', 'scarecrow', 0.3, 0.3, 0, 0],
    ['picket fence', 'fence', 2, 0.07, 0, 0],
    ['wood fence', 'fence', 2, 0.07, 0, 1],
    ['hedge', 'hedge', 2, 0.22, 0, 2],
    ['chain fence', 'chainfence', 2, 0.05, 0, 0],
    ['crops', 'crops', 2, 1, 0, 1],
    ['lot fence', 'lot', 4, 4, 0, 3],
  ] as const
).map(([label, kind, w, d, rot, v]) => [label, { kind, x: -w / 2, y: -d / 2, w, d, rot, v, tier: 1 }]);

/** Catalog helper: draws a sample on a small patch of ground. */
export function decorSample(B: Batch, it: DecorItem) {
  const ground =
    it.kind === 'crops' ? '#a8773f' : it.kind === 'terrace' || it.kind === 'kiosk' || it.kind === 'planter' || it.kind === 'bikerack' || it.kind === 'pillar' ? '#e2d3b6' : null;
  if (ground) B.solid.box(it.x - 0.1, -0.03, it.y - 0.1, it.w + 0.2, 0.03, it.d + 0.2, col(ground));
  drawDecor(B, B.solid, it, 0, { detail: true });
}
