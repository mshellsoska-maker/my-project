/**
 * Block decoration models (visual only): fences, hedges, driveways, parked cars, sheds, playgrounds, cafe terraces,
 * kiosks, planters, bike racks, advertising pillars, containers, pallets, forklifts, trucks, crops, tractors, hay
 * bales, barns, silos, orchards, farm ponds, park paths, flower beds, rinks, snowmen, Christmas trees, string lights
 * and lots for sale. Most of it changes with the season (getSeason()). Placement is deterministic and comes from `chunkDecor()` in @parallel/world-generator;
 * this file only turns items into low-poly geometry baked into the chunk's existing batch (no new draw calls).
 */
import * as THREE from 'three';
import { WORLD_SEED, type ChunkDTO, type ChunkStatus } from '@parallel/shared';
import { chunkDecor, type DecorItem, type WorldObject } from '@parallel/world-generator';
import { T, col, hash2, rng, tone, type Builder, type Template } from './geo';
import { LitBuilder, SNOW, getSeason, tree, type Batch } from './models';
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
export const FLAT8 = (() => {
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
      // winter: wrapped silage bales (white or green plastic)
      const c = winter() ? (v % 4 === 0 ? '#e9edf0' : '#3f7a4a') : tone(hay, (r() - 0.5) * 0.1);
      b.add('cyl8', cx + u, y + 0.15, cz + w, 0.3, 0.28, 0.3, c, rot, 0, Math.PI / 2);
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
      if (winter() && w > 0) b.box(cx + u - 0.14, y + h + 0.14, cz + w - 0.09, 0.28, 0.015, 0.18, SNOW);
    }
    // winter: a tarp over the stack, weighted down, with snow on top
    if (winter()) {
      b.box(cx - 0.31, y + 0.02, cz - 0.21, 0.62, 0.28, 0.24, v % 4 === 1 ? '#3a6fae' : '#4f7a4a');
      b.box(cx - 0.3, y + 0.3, cz - 0.2, 0.6, 0.025, 0.22, SNOW);
      for (const u of [-0.2, 0.2]) b.box(cx + u - 0.03, y, cz + 0.03, 0.06, 0.05, 0.05, '#3a3f4a');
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
    // ridges under thin snow with dark soil showing in the furrows, stubble on cereal rows
    const r = rng(it.x * 13 + it.y * 7);
    for (let k = 0; k < 3; k++) {
      const z = it.y + 0.14 + k * 0.32;
      b.flat(it.x + 0.06, z - 0.07, it.x + it.w - 0.06, z - 0.015, y + 0.003, k % 2 ? '#a89886' : '#b4a593');
      b.box(it.x + 0.08, y, z, it.w - 0.16, 0.035, 0.1, k % 2 ? '#e3e9ef' : '#eef3f7');
      if (it.v % 4 < 2 && k === 1) for (let a = 0.2 + r() * 0.3; a < it.w - 0.1; a += 0.5 + r() * 0.3) b.add(BOX, it.x + a, y + 0.06, z + 0.05, 0.05, 0.05, 0.05, '#c9a86a');
    }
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

// ---------------------------------------------------------------- farms, parks, lots (seasonal)

/** Flat upward quad of size 1 (2 triangles), for rotated ground marks (skate scratches, sled tracks). */
const FLAT4 = (() => {
  const g = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).toNonIndexed();
  g.deleteAttribute('uv');
  return g;
})();
/** Park ponds' water surface (chunk.ts WATER_LEVEL): the ice of the winter rink lies here. */
const ICE_Y = -0.07;
const season = () => getSeason();

/** Following lit primitives glow at night in their own colour (strength s). */
function glow(B: Batch, s: number): Builder {
  if (B.lit instanceof LitBuilder) B.lit.mark(0, -s);
  return B.lit;
}

/** A ground strip that joins its 4-neighbours (bit k = FACING[k]): centre square + arms. */
function strip(G: Builder, it: DecorItem, y: number, half: number, c: THREE.Color | string) {
  const cx = it.x + 0.5;
  const cz = it.y + 0.5;
  G.flat(cx - half, cz - half, cx + half, cz + half, y, c);
  if (it.v & 1) G.flat(cx + half, cz - half, it.x + 1, cz + half, y, c);
  if (it.v & 4) G.flat(it.x, cz - half, cx - half, cz + half, y, c);
  if (it.v & 2) G.flat(cx - half, cz + half, cx + half, it.y + 1, y, c);
  if (it.v & 8) G.flat(cx - half, it.y, cx + half, cz - half, y, c);
}

function parkPath(G: Builder, it: DecorItem, y: number) {
  const s = season();
  const r = rng(it.x * 31 + it.y * 977 + 5);
  const c = s === 'winter' ? '#c9d2dc' : s === 'autumn' ? '#d4c3a0' : '#ddd1b8';
  strip(G, it, y + 0.004, 0.3, tone(c, (r() - 0.5) * 0.05));
  if (s === 'winter') {
    // swept: a strip of trodden snow down the middle, snow banks along the edges
    strip(G, it, y + 0.006, 0.17, '#b7c1cc');
  } else if (s === 'autumn') {
    for (let k = 0; k < 3; k++) G.add(FLAT8, it.x + 0.2 + r() * 0.6, y + 0.007, it.y + 0.2 + r() * 0.6, 0.12, 1, 0.08, ['#e0832f', '#c9472b', '#f2b63c'][k]!, r() * 3);
  } else if (r() < 0.5) G.add(FLAT8, it.x + 0.3 + r() * 0.4, y + 0.006, it.y + 0.3 + r() * 0.4, 0.22, 1, 0.16, tone(c, -0.06), r() * 3);
}

function track(G: Builder, it: DecorItem, y: number) {
  const s = season();
  strip(G, it, y + 0.004, 0.34, s === 'winter' ? '#d8dee4' : s === 'spring' ? '#a98a63' : '#b08d62');
  // two wheel ruts along each arm
  const rut = s === 'winter' ? '#a8b0b9' : '#8a6a46';
  const cx = it.x + 0.5;
  const cz = it.y + 0.5;
  for (const o of [-0.16, 0.16]) {
    if (it.v & 5) G.flat(it.v & 4 ? it.x : cx - 0.2, cz + o - 0.035, it.v & 1 ? it.x + 1 : cx + 0.2, cz + o + 0.035, y + 0.007, rut);
    if (it.v & 10) G.flat(cx + o - 0.035, it.v & 8 ? it.y : cz - 0.2, cx + o + 0.035, it.v & 2 ? it.y + 1 : cz + 0.2, y + 0.007, rut);
  }
  if (s !== 'winter' && (it.v & 5) && !(it.v & 10)) G.flat(it.x, cz - 0.05, it.x + 1, cz + 0.05, y + 0.006, s === 'autumn' ? '#a6a352' : '#7fb556');
}

function farmyard(G: Builder, it: DecorItem, y: number) {
  const s = season();
  const r = rng(it.x * 17 + it.y * 131 + it.v);
  G.flat(it.x + 0.05, it.y + 0.05, it.x + it.w - 0.05, it.y + it.d - 0.05, y + 0.004, s === 'winter' ? '#d9dee4' : '#c4b291');
  for (let k = 0; k < 5; k++)
    G.add(FLAT8, it.x + 0.4 + r() * (it.w - 0.8), y + 0.006, it.y + 0.4 + r() * (it.d - 0.8), 0.4 + r() * 0.4, 1, 0.3 + r() * 0.3, s === 'winter' ? (k % 2 ? '#c3cad3' : '#eef2f6') : tone('#b39f7c', (r() - 0.5) * 0.1), r() * 3);
}

function farmPond(b: Builder, G: Builder, it: DecorItem, y: number, level: number) {
  const s = season();
  const cx = it.x + it.w / 2;
  const cz = it.y + it.d / 2;
  const r = rng(it.x * 7 + it.y * 13 + it.v);
  G.add(FLAT8, cx, y + 0.004, cz, it.w - 0.1, 1, it.d - 0.1, s === 'winter' ? '#c9d3dc' : '#8a7a5a', Math.PI / 8);
  G.add(FLAT8, cx, y + 0.007, cz, it.w - 0.4, 1, it.d - 0.4, s === 'winter' ? '#cfe5f1' : '#4f9fc4', Math.PI / 8);
  if (s === 'winter') {
    // ice: snow drifts and a few pale scratches
    G.add(FLAT8, cx - 0.25, y + 0.009, cz + 0.2, 0.5, 1, 0.3, '#eef3f8', r() * 3);
    for (let k = 0; k < 3; k++) G.add(FLAT4, cx + (r() - 0.5) * 0.6, y + 0.009, cz + (r() - 0.5) * 0.6, 0.5, 1, 0.025, '#e8f3fa', r() * 3);
  } else G.add(FLAT8, cx - 0.2, y + 0.009, cz - 0.15, 0.6, 1, 0.4, '#6db6d6', r() * 3);
  if (level < 1) return;
  // reeds (dry and brown in winter), a little jetty
  const reed = s === 'winter' ? '#b8a27a' : s === 'autumn' ? '#a8a04a' : '#5f9e45';
  for (let k = 0; k < 7; k++) {
    const a = 2.2 + k * 0.32 + r() * 0.1;
    b.add('cone6', cx + Math.cos(a) * (it.w / 2 - 0.25), y + 0.12, cz + Math.sin(a) * (it.d / 2 - 0.25), 0.07, 0.24 + r() * 0.12, 0.07, tone(reed, (r() - 0.5) * 0.15));
  }
  b.box(cx + 0.2, y + 0.02, cz + it.d / 2 - 0.62, 0.22, 0.03, 0.5, WOOD);
  if (s === 'winter') b.box(cx + 0.2, y + 0.05, cz + it.d / 2 - 0.62, 0.22, 0.012, 0.5, SNOW);
  else if (level >= 2 && s !== 'autumn')
    for (const [dx, dz] of [
      [-0.3, 0.1],
      [-0.1, -0.2],
    ] as const)
      b.add('ico0', cx + dx, y + 0.04, cz + dz, 0.1, 0.07, 0.07, '#f4f4f6');
}

function barn(b: Builder, cx: number, cz: number, y: number, rot: number, v: number) {
  const F = frame(b, cx, cz, y, rot);
  const wall = ['#b5402f', '#9c3a2c', '#c9c2b0', '#4f7a5a'][v % 4]!;
  const trim = v % 4 === 2 ? '#8a3b2e' : '#f1ede6';
  const roof = ['#4a4f58', '#5b4334', '#6b3a2e', '#3f4a5c'][v % 4]!;
  const L = 1.6; // along the facing (door side at +u)
  const W = 1.5;
  const H = 0.62;
  const a = 0.62;
  const rise = (W / 2) * Math.tan(a);
  F.box(0, 0, 0, L, H, W, wall);
  for (const u of [-L / 2, L / 2]) for (const w of [-W / 2, W / 2]) F.box(u, 0, w, 0.04, H, 0.04, trim);
  // gable ends (triangles) and two roof slopes
  for (const u of [-L / 2, L / 2]) {
    const p = (vv: number, hh: number) => {
      const [x, z] = F.at(u, vv);
      return [x, y + hh, z];
    };
    b.tri(p(-W / 2, H), p(W / 2, H), p(0, H + rise), wall);
    b.tri(p(W / 2, H), p(-W / 2, H), p(0, H + rise), wall);
  }
  const pl = W / 2 / Math.cos(a) + 0.1;
  const s = season();
  for (const sg of [-1, 1]) {
    F.box(0, H + rise / 2 - 0.02, (sg * W) / 4, L + 0.14, 0.04, pl, roof, sg * a);
    if (s === 'winter') F.box(0, H + rise / 2 + 0.02, (sg * W) / 4, L + 0.1, 0.025, pl - 0.06, SNOW, sg * a);
  }
  // big doors with white X braces, a hayloft door above
  const fu = L / 2 + 0.01;
  F.box(fu, 0, 0, 0.02, 0.42, 0.62, tone(wall, -0.12));
  for (const sg of [-1, 1]) F.box(fu + 0.01, 0.2, sg * 0.15, 0.015, 0.5, 0.035, trim, sg * 0.72);
  F.box(fu + 0.01, 0.42, 0, 0.015, 0.035, 0.66, trim);
  F.box(fu, 0.56, 0, 0.02, 0.18, 0.2, '#3a2a20');
  F.box(fu + 0.01, 0.74, 0, 0.015, 0.03, 0.26, trim);
  // side windows
  for (const u of [-0.4, 0.2]) F.box(u, 0.3, W / 2 + 0.01, 0.2, 0.14, 0.02, trim);
  if (s !== 'winter') F.box(fu + 0.12, 0, 0.42, 0.22, 0.12, 0.22, '#d9b45a');
}

function silo(b: Builder, cx: number, cz: number, y: number, v: number) {
  const body = v % 2 ? '#c9ced4' : '#d9d2c4';
  const h = 1.25;
  b.add('cyl8', cx, y + h / 2, cz, 0.56, h, 0.56, body);
  for (const k of [0.3, 0.65, 1]) b.add('cyl8', cx, y + h * k, cz, 0.585, 0.035, 0.585, tone(body, -0.18));
  b.add('cone8', cx, y + h + 0.12, cz, 0.62, 0.24, 0.62, season() === 'winter' ? SNOW : v % 2 ? '#4f6d8f' : '#b5402f');
  b.box(cx + 0.27, y, cz + 0.05, 0.03, h, 0.03, METAL);
  b.box(cx + 0.27, y, cz - 0.08, 0.03, h, 0.03, METAL);
}

/** Fruit tree with a whitewashed trunk: blossom in spring, fruit in summer/autumn, bare snowy branches in winter. */
function orchardTree(b: Builder, cx: number, cz: number, y: number, v: number) {
  const s = season();
  const r = rng(Math.floor(cx * 37) * 7 + Math.floor(cz * 53) + v);
  b.add('cyl6', cx, y + 0.18, cz, 0.07, 0.36, 0.07, '#7a5236');
  b.add('cyl6', cx, y + 0.08, cz, 0.075, 0.16, 0.075, '#ece8de');
  if (s === 'winter') {
    for (let k = 0; k < 4; k++) {
      const a = k * 1.6 + r();
      b.add('box', cx + Math.cos(a) * 0.1, y + 0.42, cz + Math.sin(a) * 0.1, 0.03, 0.26, 0.03, '#6b4a32', a, 0, 0.6);
      b.add('box', cx + Math.cos(a) * 0.17, y + 0.53, cz + Math.sin(a) * 0.17, 0.05, 0.015, 0.05, SNOW, a);
    }
    return;
  }
  const crown = s === 'spring' ? (v % 2 ? '#f7c1d9' : '#fbe3ee') : s === 'autumn' ? '#d98f2f' : '#5fa843';
  b.add('ico0', cx, y + 0.5, cz, 0.56, 0.42, 0.56, tone(crown, (r() - 0.5) * 0.1), r() * 3);
  b.add('ico0', cx + 0.1, y + 0.6, cz + 0.06, 0.32, 0.26, 0.32, tone(crown, 0.08), r() * 3);
  if (s === 'spring') return;
  const fruit = ['#e04848', '#f5c542', '#e04848', '#ff8a3d'][v % 4]!;
  for (let k = 0; k < 5; k++) {
    const a = k * 1.3 + r();
    b.add(BOX, cx + Math.cos(a) * 0.24, y + 0.42 + (k % 3) * 0.08, cz + Math.sin(a) * 0.24, 0.06, 0.06, 0.06, fruit, a);
  }
  if (s === 'autumn') for (let k = 0; k < 3; k++) b.add(BOX, cx + (r() - 0.5) * 0.5, y + 0.03, cz + (r() - 0.5) * 0.5, 0.06, 0.05, 0.06, fruit, k);
}

/** Harvest corner: pumpkins and crates (autumn), veg crates (summer), seedling trays (spring), firewood (winter). */
function harvest(b: Builder, cx: number, cz: number, y: number, rot: number, v: number) {
  const F = frame(b, cx, cz, y, rot);
  const s = season();
  const crate = (u: number, w: number, fill: string, h = 0) => {
    F.box(u, h, w, 0.26, 0.14, 0.2, '#b48a5a');
    F.box(u, h + 0.14, w, 0.22, 0.03, 0.16, fill);
  };
  if (s === 'winter') {
    // firewood stack with snow on top, a chopping block
    for (let k = 0; k < 3; k++) F.box(0, k * 0.09, -0.05, 0.22, 0.09, 0.62, tone('#8a5a3a', k % 2 ? 0.08 : -0.04));
    for (let k = -2; k <= 2; k++) F.add('cyl6', 0.115, 0.05 + (k & 1) * 0.09, k * 0.12 - 0.05, 0.08, 0.01, 0.08, '#d9b48a', 0, 0, Math.PI / 2);
    F.box(0, 0.27, -0.05, 0.24, 0.03, 0.64, SNOW);
    F.add('cyl6', 0.22, 0.06, 0.32, 0.16, 0.12, 0.16, '#8a6a46');
    F.box(0.22, 0.12, 0.32, 0.14, 0.015, 0.14, SNOW);
    return;
  }
  if (s === 'autumn') {
    const pumpkin = (u: number, w: number, sz: number) => {
      F.add('box', u, sz * 0.35, w, sz, sz * 0.7, sz, '#f08a2c', u * 9);
      F.box(u, sz * 0.7, w, 0.02, 0.04, 0.02, '#5f7a3a');
    };
    pumpkin(-0.2, -0.18, 0.22);
    pumpkin(0.05, -0.25, 0.17);
    pumpkin(-0.12, 0.06, 0.15);
    pumpkin(0.24, 0.22, 0.2);
    crate(0.18, -0.04, '#e04848');
    crate(-0.1, 0.26, v % 2 ? '#f5c542' : '#c9472b');
    return;
  }
  if (s === 'spring') {
    for (const [u, w] of [
      [-0.14, -0.14],
      [0.14, -0.14],
      [-0.14, 0.14],
    ] as const) {
      F.box(u, 0, w, 0.24, 0.05, 0.24, '#3a3f4a');
      for (const du of [-0.06, 0.06]) for (const dw of [-0.06, 0.06]) F.box(u + du, 0.05, w + dw, 0.04, 0.04, 0.04, '#8fd05a');
    }
    F.box(0.16, 0, 0.16, 0.12, 0.12, 0.08, '#3ac0a0');
    F.box(0.24, 0.08, 0.16, 0.08, 0.02, 0.02, '#3ac0a0');
    return;
  }
  crate(-0.15, -0.14, '#5fa843');
  crate(0.15, -0.14, '#e04848');
  crate(0, 0.16, '#f5c542');
  crate(-0.15, -0.14, '#4f9e45', 0.17);
}

/** Round raised bed: tulips (spring), mixed flowers (summer), chrysanthemums (autumn), a snow dome with fir sprigs (winter). */
function flowerBed(b: Builder, cx: number, cz: number, y: number, v: number, size = 0.74) {
  const s = season();
  const r = rng(Math.floor(cx * 13) * 31 + Math.floor(cz * 7) + v);
  b.add('cyl8', cx, y + 0.04, cz, size, 0.08, size, '#c9c2b5');
  b.add(FLAT8, cx, y + 0.081, cz, size * 0.88, 1, size * 0.88, s === 'winter' ? SNOW : '#5a3d2b');
  if (s === 'winter') {
    b.add('ico0', cx, y + 0.08, cz, size * 0.8, 0.14, size * 0.8, SNOW, r() * 3);
    for (let k = 0; k < 3; k++) b.add('cone6', cx + (r() - 0.5) * size * 0.5, y + 0.17, cz + (r() - 0.5) * size * 0.5, 0.1, 0.16, 0.1, '#2f7d4a');
    return;
  }
  const fl =
    s === 'spring' ? ['#e04848', '#ffd23f', '#ff6fae', '#ffffff'] : s === 'autumn' ? ['#ff8a3d', '#b04cff', '#f2b63c', '#c9472b'] : ['#ff6fae', '#ffd23f', '#ffffff', '#b04cff', '#3a7be0'];
  // a mound of foliage the flowers sit in
  b.add('ico0', cx, y + 0.08, cz, size * 0.8, 0.12, size * 0.8, s === 'autumn' ? '#6f8a3a' : s === 'spring' ? '#6cc24f' : '#4f9e45', v);
  const n = Math.round(size * 14);
  for (let k = 0; k < n; k++) {
    const a = k * 2.399 + r() * 0.3;
    const d = Math.sqrt((k + 0.5) / n) * size * 0.38;
    const x = cx + Math.cos(a) * d;
    const z = cz + Math.sin(a) * d;
    const c = fl[(k + v) % fl.length]!;
    if (s === 'autumn') b.add('ico0', x, y + 0.15, z, 0.12, 0.1, 0.12, c, a);
    else if (s === 'spring') {
      b.add(BOX, x, y + 0.1, z, 0.02, 0.1, 0.02, '#4f9e45');
      b.add(BOX, x, y + 0.2, z, 0.07, 0.07, 0.07, c, a);
    } else b.add('octa', x, y + 0.17, z, 0.1, 0.07, 0.1, c, a);
  }
}

function snowman(b: Builder, cx: number, cz: number, y: number, v: number, s = 1) {
  b.add('ico0', cx, y + 0.11 * s, cz, 0.28 * s, 0.24 * s, 0.28 * s, SNOW, v);
  b.add('ico0', cx, y + 0.29 * s, cz, 0.2 * s, 0.18 * s, 0.2 * s, SNOW, v + 1);
  b.add('ico0', cx, y + 0.43 * s, cz, 0.15 * s, 0.14 * s, 0.15 * s, SNOW, v + 2);
  b.add('cone6', cx + 0.08 * s, y + 0.43 * s, cz + 0.05 * s, 0.03 * s, 0.1 * s, 0.03 * s, '#ff8a3d', 0, 0, -Math.PI / 2);
  b.box(cx - 0.08 * s, y + 0.35 * s, cz - 0.08 * s, 0.16 * s, 0.035 * s, 0.16 * s, ACCENTS[v % ACCENTS.length]!);
  if (v % 2) b.add('cyl6', cx, y + 0.53 * s, cz, 0.12 * s, 0.1 * s, 0.12 * s, '#2a2f38');
  else b.add('cone6', cx, y + 0.54 * s, cz, 0.13 * s, 0.12 * s, 0.13 * s, '#e04848');
  for (const sg of [-1, 1]) b.add('box', cx + 0.02 * s, y + 0.3 * s, cz + sg * 0.15 * s, 0.015, 0.015, 0.16 * s, '#6b4a32', 0, sg * 0.5);
}

function sled(b: Builder, cx: number, cz: number, y: number, rot: number, v: number) {
  const F = frame(b, cx, cz, y, rot);
  for (const w of [-0.07, 0.07]) {
    F.box(0, 0, w, 0.36, 0.02, 0.02, METAL);
    F.box(0.19, 0.01, w, 0.04, 0.06, 0.02, METAL);
  }
  F.box(-0.01, 0.06, 0, 0.32, 0.025, 0.18, v % 2 ? '#c9472b' : WOOD);
  for (const u of [-0.1, 0.08]) F.box(u, 0.02, 0, 0.03, 0.04, 0.16, WOOD_DARK);
}

/** Seasonal slot in parks and squares (see world-generator `seasonal()`). */
function seasonalProp(b: Builder, G: Builder, it: DecorItem, y: number) {
  const cx = it.x + it.w / 2;
  const cz = it.y + it.d / 2;
  const s = season();
  const r = rng(it.x * 101 + it.y * 7 + it.v);
  if (s === 'winter') {
    if (it.v % 2 === 0) {
      snowman(b, cx, cz, y, it.v);
      G.add(FLAT8, cx, y + 0.006, cz, 0.6, 1, 0.5, '#dbe3ec', r() * 3);
    } else {
      // a sled and the tracks it left
      sled(b, cx + 0.12, cz - 0.1, y, it.rot, it.v);
      const ry = -(it.rot & 3) * (Math.PI / 2);
      for (const o of [-0.07, 0.07]) G.add(FLAT4, cx - 0.2 * Math.cos(ry) + o * Math.sin(ry), y + 0.006, cz - 0.1 + 0.2 * Math.sin(ry) + o * Math.cos(ry), 0.55, 1, 0.025, '#c4ced9', ry);
      b.add('ico0', cx - 0.22, y + 0.04, cz + 0.22, 0.34, 0.14, 0.3, SNOW, r() * 3);
    }
    return;
  }
  if (s === 'autumn') {
    // leaf piles and a rake
    const leaf = ['#e0832f', '#c9472b', '#f2b63c', '#b5872f'];
    for (let k = 0; k < 3; k++) {
      const x = cx + (r() - 0.5) * 0.5;
      const z = cz + (r() - 0.5) * 0.5;
      b.add('ico0', x, y + 0.03, z, 0.3 + r() * 0.12, 0.13, 0.26 + r() * 0.1, leaf[(k + it.v) % 4]!, r() * 3);
      G.add(FLAT8, x, y + 0.005, z, 0.5, 1, 0.4, tone(leaf[(k + 1 + it.v) % 4]!, -0.05), r() * 3);
    }
    b.add('box', cx + 0.28, y + 0.2, cz - 0.15, 0.02, 0.42, 0.02, WOOD, 0, 0, 0.45);
    b.add('box', cx + 0.37, y + 0.02, cz - 0.15, 0.03, 0.02, 0.16, METAL);
    return;
  }
  if (s === 'spring') {
    // a birdhouse on a post over a patch of tulips
    b.box(cx - 0.02, y, cz - 0.02, 0.04, 0.42, 0.04, WOOD_DARK);
    b.box(cx - 0.07, y + 0.42, cz - 0.07, 0.14, 0.12, 0.14, ACCENTS[it.v % 4]!);
    b.add('cone6', cx, y + 0.59, cz, 0.22, 0.1, 0.22, '#f1ede6', Math.PI / 6);
    for (let k = 0; k < 6; k++) {
      const x = cx + (r() - 0.5) * 0.6;
      const z = cz + (r() - 0.5) * 0.6;
      b.add(BOX, x, y + 0.04, z, 0.02, 0.08, 0.02, '#4f9e45');
      b.add(BOX, x, y + 0.11, z, 0.05, 0.05, 0.05, ['#e04848', '#ffd23f', '#ff6fae'][k % 3]!, k);
    }
    return;
  }
  // summer: a picnic blanket with a basket
  const ry = r() * 0.6 - 0.3;
  G.add(FLAT4, cx, y + 0.006, cz, 0.62, 1, 0.5, it.v % 2 ? '#e04848' : '#3a7be0', ry);
  G.add(FLAT4, cx, y + 0.008, cz, 0.62, 1, 0.1, '#f4f4f6', ry);
  G.add(FLAT4, cx, y + 0.008, cz, 0.1, 1, 0.5, '#f4f4f6', ry);
  b.add('box', cx + 0.12, y + 0.06, cz + 0.1, 0.16, 0.1, 0.11, WOOD, ry);
  b.add('box', cx - 0.12, y + 0.03, cz - 0.08, 0.06, 0.06, 0.06, '#e04848', ry);
}

/** Centre of a square or park: a Christmas tree in winter, a big flower bed the rest of the year. */
function centrepiece(B: Batch, it: DecorItem, y: number, level: number) {
  const b = B.solid;
  const cx = it.x + it.w / 2;
  const cz = it.y + it.d / 2;
  if (season() !== 'winter') {
    flowerBed(b, cx, cz, y, it.v, 1.6);
    b.add('cyl6', cx, y + 0.2, cz, 0.08, 0.3, 0.08, '#7a5236');
    b.add('ico1', cx, y + 0.46, cz, 0.36, 0.34, 0.36, hedgeColor());
    return;
  }
  b.add('cyl8', cx, y + 0.05, cz, 1.5, 0.1, 1.5, '#c9c2b5');
  b.add(FLAT8, cx, y + 0.101, cz, 1.36, 1, 1.36, SNOW);
  b.add('cyl6', cx, y + 0.2, cz, 0.12, 0.3, 0.12, '#7a5236');
  const tiers = [
    [0.3, 1.25, 0.62],
    [0.66, 0.95, 0.52],
    [0.98, 0.65, 0.44],
  ] as const;
  tiers.forEach(([h, w, hh], i) => {
    b.add('cone8', cx, y + h + hh / 2, cz, w, hh, w, tone('#2f7d4a', i * 0.05), i);
    b.add('cone8', cx, y + h + hh / 2 + 0.06, cz, w * 0.6, hh * 0.55, w * 0.6, SNOW, i + 0.4);
  });
  // gifts under the tree
  for (const [dx, dz, c] of [
    [0.45, 0.25, '#e04848'],
    [0.2, 0.5, '#3a7be0'],
    [0.5, -0.1, '#f5c542'],
  ] as const) {
    b.box(cx + dx - 0.07, y + 0.1, cz + dz - 0.07, 0.14, 0.12, 0.14, c);
    b.box(cx + dx - 0.075, y + 0.16, cz + dz - 0.015, 0.15, 0.065, 0.03, '#f4f4f6');
  }
  if (level < 1) return;
  B.pools?.push([cx, cz, 1.7, '#ffc46b']);
  // star, baubles and lights that glow at night
  const L = glow(B, 1.8);
  L.add('octa', cx, y + 1.5, cz, 0.16, 0.2, 0.08, '#ffd23f', Math.PI / 4);
  const cols = ['#ff5a4a', '#ffd23f', '#5ab0ff', '#ff6fd0', '#7dff8a'];
  let k = 0;
  tiers.forEach(([h, w, hh]) => {
    for (let a = -1.1; a <= 2.6; a += 0.55) {
      const t = (k * 0.37) % 1;
      const rr = (w / 2) * (1 - t * 0.85) + 0.02;
      L.add('octa', cx + Math.cos(a + k) * rr, y + h + t * hh * 0.8, cz + Math.sin(a + k) * rr, 0.07, 0.07, 0.07, cols[k % cols.length]!);
      k++;
    }
  });
}

/** Lamp bulbs wound around a generator tree (winter). Mirrors tree() in models.ts for its crown size. */
function treeLights(B: Batch, o: WorldObject, y: number) {
  const hv = hash2(o.x, o.y);
  const street = o.kind === 'streettree';
  const jx = street ? 0 : ((hv % 100) / 100 - 0.5) * 0.3;
  const jz = street ? 0 : (((hv >> 8) % 100) / 100 - 0.5) * 0.3;
  const s = 0.95 + ((hv >> 16) % 30) / 100;
  const x = o.x + 0.5 + jx;
  const z = o.y + 0.5 + jz;
  const r = rng(o.v * 7919 + Math.floor(x * 131) + Math.floor(z * 977) + 1);
  // crown as a list of [bottom, top, radius at bottom, radius at top]
  let y0: number;
  let y1: number;
  let r0: number;
  let r1: number;
  if (street) [y0, y1, r0, r1] = [y + 0.45, y + 0.82, 0.26, 0.16];
  else if (o.kind === 'pine') {
    const h = (0.9 + r() * 0.5) * s;
    [y0, y1, r0, r1] = [y + 0.2 * s, y + 0.2 * s + h * 0.62 + h * 0.18, 0.3 * s, 0.05];
  } else {
    const h = (0.35 + r() * 0.15) * s;
    [y0, y1, r0, r1] = [y + h + 0.06 * s, y + h + 0.52 * s, 0.38 * s, 0.22 * s];
  }
  const warm = o.v % 3 === 0;
  const cols = warm ? ['#ffe0a0'] : ['#ff5a4a', '#ffd23f', '#5ab0ff', '#7dff8a', '#ff6fd0'];
  const L = glow(B, 1.6);
  const n = street ? 7 : 12;
  for (let k = 0; k < n; k++) {
    const t = (k + 0.5) / n;
    // only the half that faces the camera (+x +z)
    const a = Math.PI / 4 + (((k * 2.3) % 3.6) - 1.8);
    const rr = (r0 + (r1 - r0) * t) * (o.kind === 'oak' ? Math.sin(Math.PI * (0.25 + 0.6 * t)) * 1.05 : 1.02);
    L.add('octa', x + Math.cos(a) * rr, y0 + (y1 - y0) * t, z + Math.sin(a) * rr, 0.07, 0.07, 0.07, cols[k % cols.length]!);
  }
}

/** Park pond: a skating rink in winter (ice from chunk.ts), lily pads and reeds the rest of the year. */
function pond(b: Builder, G: Builder, it: DecorItem, level: number) {
  const s = season();
  const r = rng(it.x * 41 + it.y * 3 + it.v);
  const x0 = it.x + 0.06;
  const z0 = it.y + 0.06;
  const x1 = it.x + it.w - 0.06;
  const z1 = it.y + it.d - 0.06;
  if (s === 'winter') {
    // skate scratches, swept areas
    for (let k = 0; k < 10; k++) G.add(FLAT4, x0 + 0.6 + r() * (it.w - 1.3), ICE_Y + 0.004, z0 + 0.5 + r() * (it.d - 1.1), 0.8 + r() * 1.2, 1, 0.025, '#eef7fc', r() * 3);
    G.add(FLAT8, it.x + it.w / 2, ICE_Y + 0.003, it.y + it.d / 2, it.w * 0.55, 1, it.d * 0.5, '#bfdcec', 0.3);
    if (level < 1) return;
    // rink boards with a red top rail, a gap on the -x side
    const bh = 0.16;
    const board = (bx: number, bz: number, w: number, d: number) => {
      b.box(bx, ICE_Y, bz, w, bh, d, '#f4f4f6');
      b.box(bx, ICE_Y + bh, bz, w, 0.025, d, '#c9472b');
    };
    board(x0, z0, it.w - 0.12, 0.04);
    board(x0, z1 - 0.04, it.w - 0.12, 0.04);
    board(x1 - 0.04, z0, 0.04, it.d - 0.12);
    board(x0, z0, 0.04, it.d / 2 - 0.5);
    board(x0, it.y + it.d / 2 + 0.5, 0.04, it.d / 2 - 0.56);
    // skaters
    const n = level >= 2 ? 5 : 3;
    for (let k = 0; k < n; k++) {
      const sx = x0 + 0.7 + r() * (it.w - 1.5);
      const sz = z0 + 0.6 + r() * (it.d - 1.3);
      const a = r() * Math.PI * 2;
      const c = ACCENTS[(k + it.v) % 4]!;
      const sc = k === n - 1 ? 0.7 : 1;
      b.add('box', sx, ICE_Y + 0.07 * sc, sz, 0.08 * sc, 0.14 * sc, 0.1 * sc, '#2a2f38', a);
      b.add('box', sx, ICE_Y + 0.21 * sc, sz, 0.11 * sc, 0.16 * sc, 0.14 * sc, c, a, 0, 0.25);
      b.add('ico0', sx + 0.03, ICE_Y + 0.34 * sc, sz, 0.09 * sc, 0.09 * sc, 0.09 * sc, '#f0c8a0', a);
      b.add('cone6', sx + 0.03, ICE_Y + 0.4 * sc, sz, 0.09 * sc, 0.07 * sc, 0.09 * sc, k % 2 ? '#e04848' : '#f4f4f6', a);
      b.add('box', sx, ICE_Y + 0.27 * sc, sz, 0.05 * sc, 0.03 * sc, 0.17 * sc, ACCENTS[(k + it.v + 1) % 4]!, a);
    }
    return;
  }
  // lily pads on the water (above the water surface), reeds in the corners
  for (let k = 0; k < 9; k++) {
    const px = x0 + 0.3 + r() * (it.w - 0.7);
    const pz = z0 + 0.3 + r() * (it.d - 0.7);
    if (Math.abs(px - (it.x + it.w / 2)) < it.w * 0.25 && Math.abs(pz - (it.y + it.d / 2)) < it.d * 0.25) continue;
    G.add(FLAT8, px, ICE_Y + 0.006, pz, 0.24, 1, 0.24, s === 'autumn' ? '#8f9a3e' : '#4f9e45', r() * 3);
    if (s !== 'autumn' && k % 3 === 0) G.add(FLAT8, px + 0.03, ICE_Y + 0.009, pz, 0.08, 1, 0.08, s === 'spring' ? '#ffffff' : '#ff9ac6', 0);
  }
  if (level < 1) return;
  const reed = s === 'autumn' ? '#a8a04a' : '#5f9e45';
  for (const [cx, cz] of [
    [x0 + 0.25, z0 + 0.25],
    [x1 - 0.3, z1 - 0.25],
    [x0 + 0.3, z1 - 0.3],
  ] as const)
    for (let k = 0; k < 5; k++) b.add('cone6', cx + (r() - 0.5) * 0.35, ICE_Y + 0.14, cz + (r() - 0.5) * 0.35, 0.06, 0.28 + r() * 0.14, 0.06, tone(reed, (r() - 0.5) * 0.15));
  if (level >= 2 && s !== 'autumn')
    for (let k = 0; k < 2; k++) {
      const dx = x0 + 1 + r() * (it.w - 2);
      const dz = z0 + 0.8 + r() * (it.d - 1.6);
      b.add('ico0', dx, ICE_Y + 0.04, dz, 0.14, 0.09, 0.1, '#f4f4f6');
      b.add('ico0', dx + 0.06, ICE_Y + 0.1, dz, 0.06, 0.07, 0.06, k ? '#3f8f48' : '#f4f4f6');
    }
}

// ---------------------------------------------------------------- lots for sale

/** A young tree held by a stake (bare and wrapped in burlap in winter), or a little fir. */
function sapling(b: Builder, x: number, z: number, y: number, v: number) {
  const s = season();
  if (v % 3 === 0) {
    b.add('cone6', x, y + 0.2, z, 0.3, 0.32, 0.3, '#2f7d4a', v);
    b.add('cone6', x, y + 0.36, z, 0.2, 0.24, 0.2, '#3f8f58', v + 1);
    if (s === 'winter') b.add('cone6', x, y + 0.4, z, 0.13, 0.14, 0.13, SNOW, v);
    return;
  }
  b.box(x - 0.015, y, z - 0.015, 0.03, 0.34, 0.03, '#7a5236');
  b.box(x + 0.05, y, z - 0.01, 0.02, 0.3, 0.02, '#c9a26b');
  b.box(x - 0.015, y + 0.2, z - 0.015, 0.08, 0.02, 0.03, '#efe7d4');
  if (s === 'winter') {
    for (const a of [0.6, 2.4, 4.2]) b.add('box', x + Math.cos(a) * 0.04, y + 0.36, z + Math.sin(a) * 0.04, 0.018, 0.14, 0.018, '#6b4a32', a, 0, 0.55);
    b.add(FLAT8, x, y + 0.004, z, 0.2, 1, 0.2, '#c3ccd6');
    return;
  }
  const crown = s === 'spring' ? (v % 2 ? '#f7c1d9' : '#8fd05a') : s === 'autumn' ? ['#e0832f', '#f2b63c', '#d9622b'][v % 3]! : '#6cb84f';
  b.add('ico0', x, y + 0.42, z, 0.26, 0.24, 0.26, crown, v);
  b.add(FLAT8, x, y + 0.004, z, 0.22, 1, 0.22, '#8a6a46');
}

/** "For sale" board: two posts, a white panel with a green header, a house pictogram and a price strip. */
function saleBoard(b: Builder, x: number, z: number, y: number, ry: number) {
  const c = Math.cos(ry);
  const sn = Math.sin(ry);
  const at = (u: number, h: number, w: number): [number, number, number] => [x + u * c + w * sn, y + h, z - u * sn + w * c];
  const put = (t: Template | THREE.BufferGeometry, u: number, h: number, w: number, su: number, sh: number, sw: number, col0: string, rz = 0) => {
    const [px, py, pz] = at(u, h, w);
    b.add(t, px, py, pz, su, sh, sw, col0, ry, 0, rz);
  };
  for (const u of [-0.24, 0.24]) put('box', u, 0.3, 0, 0.04, 0.6, 0.04, '#f4f4f6');
  put('box', 0, 0.49, 0.03, 0.62, 0.34, 0.03, '#f4f4f6');
  put('box', 0, 0.61, 0.05, 0.62, 0.1, 0.015, '#2fae74');
  put('box', -0.14, 0.44, 0.05, 0.14, 0.1, 0.015, '#2fae74');
  put('box', -0.14, 0.52, 0.05, 0.12, 0.12, 0.015, '#2fae74', Math.PI / 4);
  put('box', 0.1, 0.47, 0.05, 0.24, 0.03, 0.015, '#3a3f4a');
  put('box', 0.1, 0.41, 0.05, 0.18, 0.03, 0.015, '#ff8a3d');
  if (season() === 'winter') put('box', 0, 0.67, 0.03, 0.62, 0.02, 0.05, SNOW);
}

/** An empty 4×4 lot: mown lawn and a path (snow, footprints and sled tracks in winter); props from Medium. */
function lot(b: Builder, G: Builder, it: DecorItem, y: number, o: { stakes: boolean; level: number }) {
  const s = season();
  const r = rng(it.v * 7 + it.x * 131 + it.y * 977);
  const midX = it.x + it.w / 2;
  const h = y + 0.004;
  if (s !== 'winter') {
    // mown stripes, a stepping-stone path from the gap in the front rope
    const stripe = s === 'autumn' ? '#c3c178' : s === 'spring' ? '#b9e08f' : '#b6db8c';
    for (let k = 0; k < 4; k++) G.flat(it.x + 0.15 + k * 1, it.y + 0.15, it.x + 0.65 + k * 1, it.y + it.d - 0.15, h, stripe);
    for (let k = 0; k < 6; k++) G.flat(midX - 0.16, it.y + it.d - 0.32 - k * 0.3, midX + 0.16, it.y + it.d - 0.12 - k * 0.3, h + 0.002, s === 'autumn' ? '#cbbd9c' : '#d8cdb6');
    if (s === 'autumn') for (let k = 0; k < 8; k++) G.add(FLAT8, it.x + 0.3 + r() * 3.4, h + 0.003, it.y + 0.3 + r() * 3.4, 0.14, 1, 0.1, ['#e0832f', '#c9472b', '#f2b63c'][k % 3]!, r() * 3);
    if (s === 'spring') for (let k = 0; k < 10; k++) G.add(FLAT8, it.x + 0.3 + r() * 3.4, h + 0.003, it.y + 0.3 + r() * 3.4, 0.07, 1, 0.07, ['#ffffff', '#ffd23f', '#ff9ac6'][k % 3]!, 0);
  } else {
    // snow: soft drifts, a trail of footprints to the middle, sled tracks on some lots
    for (let k = 0; k < 4; k++) G.add(FLAT8, it.x + 0.6 + r() * 2.8, h, it.y + 0.6 + r() * 2.8, 0.8 + r() * 0.9, 1, 0.5 + r() * 0.6, k % 2 ? '#f8fbfd' : '#d3dde8', r() * 3);
    // a trodden path from the gap in the rope, footprints wandering off it
    G.flat(midX - 0.14, it.y + 1.6, midX + 0.14, it.y + it.d - 0.05, h + 0.001, '#d0d9e3');
    const wob = r() * 6;
    for (let k = 0; k < 9; k++) {
      const t = k * 0.24;
      const fx = midX + 0.4 + Math.sin(wob + t * 1.7) * 0.35 + (k % 2 ? 0.07 : -0.07);
      G.add(FLAT8, fx, h + 0.002, it.y + it.d - 0.5 - t, 0.08, 1, 0.12, '#b3bfcc', 0);
    }
    if (it.v % 3 !== 1) {
      const a = 0.5 + r() * 0.6;
      const sx = it.x + 0.6 + r() * 0.6;
      const sz = it.y + 0.7 + r() * 0.8;
      for (let k = 0; k < 4; k++) {
        const aa = a + k * 0.15;
        const px = sx + Math.cos(a) * k * 0.5;
        const pz = sz + Math.sin(a) * k * 0.5;
        for (const off of [-0.07, 0.07]) G.add(FLAT4, px - Math.sin(aa) * off, h + 0.003, pz + Math.cos(aa) * off, 0.52, 1, 0.03, '#c7d1dc', -aa);
      }
    }
  }
  if (o.level < 1) return;
  // low rope fence (an opening in the middle of the +z side)
  const i = 0.1;
  const x0 = it.x + i;
  const z0 = it.y + i;
  const x1 = it.x + it.w - i;
  const z1 = it.y + it.d - i;
  const post = '#b48a5a';
  const rope = '#efe7d4';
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
    b.box(px - 0.025, y, pz - 0.025, 0.05, 0.15, 0.05, post);
    if (s === 'winter') b.box(px - 0.03, y + 0.15, pz - 0.03, 0.06, 0.02, 0.06, SNOW);
  }
  // saplings on two or three of the spots (never on the path or in the sign corners)
  const spots: [number, number][] = [
    [0.8, 1.0],
    [3.1, 0.9],
    [0.9, 2.6],
    [3.2, 2.3],
    [2.0, 0.8],
  ];
  const n = 2 + (it.v % 2);
  for (let k = 0; k < n; k++) {
    const [sx, sz] = spots[(it.v + k * 2) % spots.length]!;
    sapling(b, it.x + sx + (r() - 0.5) * 0.2, it.y + sz + (r() - 0.5) * 0.2, y, it.v + k);
  }
  // a big "for sale" board on every other lot, turned toward the camera
  if (it.v % 2 === 0) saleBoard(b, it.x + 0.75, it.y + 3.45, y, Math.PI / 4);
  if (s === 'winter' && it.v % 4 === 1) snowman(b, it.x + 2.9, it.y + 1.6, y, it.v, 0.9);
  if (s === 'winter' && it.v % 3 === 0) sled(b, it.x + 1.2, it.y + 1.9, y, it.v & 3, it.v);
  if (o.level < 2) return;
  // surveyor stakes with pink tape, tufts of tall grass
  for (const [sx, sz] of [
    [1.5, 1.2],
    [2.6, 1.3],
    [2.4, 2.6],
  ] as const) {
    b.box(it.x + sx - 0.012, y, it.y + sz - 0.012, 0.025, 0.16, 0.025, '#d9b48a');
    b.box(it.x + sx - 0.012, y + 0.13, it.y + sz + 0.01, 0.025, 0.03, 0.05, '#ff5fa2');
  }
  if (s === 'winter') return;
  const tuft = s === 'autumn' ? '#b5a24a' : '#6fae4a';
  for (let k = 0; k < 4; k++) b.add('cone6', it.x + 0.4 + r() * 3.2, y + 0.06, it.y + 0.4 + r() * 3.2, 0.14, 0.12, 0.14, tone(tuft, (r() - 0.5) * 0.15), r() * 3);
}

// ---------------------------------------------------------------- dispatch

/** Draws one decor item. `G` is the ground builder (flat paint), `y` the ground height under it. */
export function drawDecor(B: Batch, G: Builder, it: DecorItem, y: number, o: { stakes?: boolean; level?: number; object?: WorldObject } = {}) {
  const S = B.solid;
  const level = o.level ?? 2;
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
    case 'farmyard':
      return farmyard(G, it, y);
    case 'track':
      return track(G, it, y);
    case 'farmpond':
      return farmPond(S, G, it, y, level);
    case 'parkpath':
      return parkPath(G, it, y);
    case 'pond':
      return pond(S, G, it, level);
    case 'irrigation': {
      if (season() === 'winter') return;
      // a pipe between two crop rows with sprinkler risers
      const z = it.y + it.d / 2 - 0.16;
      S.box(it.x + 0.05, y + 0.02, z - 0.015, it.w - 0.1, 0.03, 0.03, '#7f8791');
      for (let a = 0.5; a < it.w; a += 1.5) {
        S.box(it.x + a - 0.012, y + 0.02, z - 0.012, 0.025, 0.36, 0.025, '#7f8791');
        S.box(it.x + a - 0.04, y + 0.38, z - 0.02, 0.08, 0.025, 0.04, '#3a7be0');
      }
      return;
    }
    case 'barn':
      return barn(S, cx, cz, y, it.rot, it.v);
    case 'silo':
      return silo(S, cx, cz, y, it.v);
    case 'orchard':
      return orchardTree(S, cx, cz, y, it.v);
    case 'harvest':
      return harvest(S, cx, cz, y, it.rot, it.v);
    case 'flowerbed':
      return flowerBed(S, cx, cz, y, it.v);
    case 'seasonal':
      return seasonalProp(S, G, it, y);
    case 'centrepiece':
      return centrepiece(B, it, y, level);
    case 'treelights':
      if (o.object && season() === 'winter' && level >= 1) treeLights(B, o.object, y);
      return;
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
      return lot(S, G, it, y, { stakes: o.stakes ?? false, level });
  }
}

// ---------------------------------------------------------------- chunk hook

/** Decoration of a chunk (computed once per chunk build, see chunk.ts). */
export const chunkDecorItems = (d: ChunkDTO, objects: readonly WorldObject[], statusOf: (cx: number, cy: number) => ChunkStatus) => chunkDecor(WORLD_SEED, d.cx, d.cy, statusOf, objects);

/** Farm items that need bare ground: the field's own crop rows (chunk.ts) are not drawn under them. */
const BARE_FARM = new Set<DecorItem['kind']>(['farmyard', 'track', 'farmpond', 'barn', 'silo', 'orchard', 'harvest']);
export function bareFarmTiles(items: readonly DecorItem[]): Set<number> {
  const out = new Set<number>();
  for (const it of items)
    if (BARE_FARM.has(it.kind))
      for (let y = Math.floor(it.y); y < Math.ceil(it.y + it.d); y++) for (let x = Math.floor(it.x); x < Math.ceil(it.x + it.w); x++) out.add(hash2(x, y));
  return out;
}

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
  items: readonly DecorItem[] = chunkDecorItems(d, objects, statusOf),
) {
  if (!items.length) return;
  const stakes = new Set(d.plots.filter((p) => p.status === 'available').map((p) => hash2(p.x, p.y)));
  const trees = new Map(objects.map((o) => [hash2(o.x, o.y), o]));
  for (const it of items) {
    if (it.tier > level) continue;
    let blocked = false;
    for (let y = Math.floor(it.y); y < Math.ceil(it.y + it.d) && !blocked; y++)
      for (let x = Math.floor(it.x); x < Math.ceil(it.x + it.w) && !blocked; x++) if (occupied.has(hash2(x, y))) blocked = true;
    if (blocked) continue;
    const y = heightAt(Math.floor(it.x + it.w / 2), Math.floor(it.y + it.d / 2));
    drawDecor(B, ground, it, y, {
      stakes: it.kind === 'lot' && stakes.has(hash2(it.x, it.y)),
      level,
      object: it.kind === 'treelights' ? trees.get(hash2(it.x, it.y)) : undefined,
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
    ['lot for sale', 'lot', 4, 4, 0, 2],
    ['barn', 'barn', 1.84, 1.76, 1, 0],
    ['silo', 'silo', 0.7, 0.7, 0, 0],
    ['orchard tree', 'orchard', 0.7, 0.7, 0, 0],
    ['harvest corner', 'harvest', 0.8, 0.8, 0, 1],
    ['farm pond', 'farmpond', 2, 2, 0, 0],
    ['farm track', 'track', 1, 1, 0, 5],
    ['flower bed', 'flowerbed', 0.8, 0.8, 0, 1],
    ['snowman / leaves / picnic', 'seasonal', 0.8, 0.8, 0, 0],
    ['sled / birdhouse', 'seasonal', 0.8, 0.8, 0, 1],
    ['Christmas tree / big bed', 'centrepiece', 1.8, 1.8, 0, 0],
    ['park path', 'parkpath', 1, 1, 0, 15],
  ] as const
).map(([label, kind, w, d, rot, v]) => [label, { kind, x: -w / 2, y: -d / 2, w, d, rot, v, tier: 1 }]);

/** Catalog helper: draws a sample on a small patch of ground. */
export function decorSample(B: Batch, it: DecorItem) {
  const w = season() === 'winter';
  const farmish = it.kind === 'crops' || it.kind === 'track' || it.kind === 'barn' || it.kind === 'silo' || it.kind === 'harvest';
  const lawn = it.kind === 'farmpond' || it.kind === 'orchard' || it.kind === 'flowerbed' || it.kind === 'seasonal' || it.kind === 'centrepiece' || it.kind === 'parkpath' || it.kind === 'lot';
  const ground = farmish
    ? w
      ? '#e5ecf1'
      : '#a8773f'
    : lawn
      ? w
        ? SNOW
        : '#86cc5f'
      : it.kind === 'terrace' || it.kind === 'kiosk' || it.kind === 'planter' || it.kind === 'bikerack' || it.kind === 'pillar'
        ? '#e2d3b6'
        : null;
  if (ground) B.solid.box(it.x - 0.1, -0.03, it.y - 0.1, it.w + 0.2, 0.03, it.d + 0.2, col(ground));
  drawDecor(B, B.solid, it, 0, { level: 2 });
}
