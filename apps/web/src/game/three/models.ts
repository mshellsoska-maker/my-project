/** Procedural low-poly models: buildings by style, trees and street props, vehicles. */
import type * as THREE from 'three';
import { Float32BufferAttribute } from 'three';
import { getBuilding } from '@parallel/shared';
import { Builder, col, faceLen, faceRect, rng, tone, type Face, type Template } from './geo';

export const FLOOR = 0.42;

// ---------------- seasons (visual only; derived from server time) ----------------
export type Season = 'spring' | 'summer' | 'autumn' | 'winter';
let SEASON: Season = 'summer';
export const setSeason = (s: Season) => {
  SEASON = s;
};
export const getSeason = () => SEASON;
export function seasonFor(ms: number): Season {
  const m = new Date(ms).getUTCMonth();
  return m === 11 || m < 2 ? 'winter' : m < 5 ? 'spring' : m < 8 ? 'summer' : 'autumn';
}
const CROWNS: Record<Season, string[]> = {
  spring: ['#6cc24f', '#7fd05a', '#f4a6c8', '#f7c1d9', '#5fae4b', '#8ad35f'],
  summer: ['#4f9e45', '#5fae4b', '#3f8f48', '#6cb84f', '#79c05a'],
  autumn: ['#e0832f', '#d9622b', '#f2b63c', '#c9a23a', '#b5472f', '#8fae3f'],
  winter: ['#dfe8ef', '#cfdbe4', '#e8eff4', '#d5e0e8'],
};
export const SNOW = '#eef3f8';

/**
 * The "lit" bucket: also stores a per-vertex `aLight` = (key, mode) for the night shader (nightglow.ts).
 * mode > 0: a window (key picks when it is lit; mode scales how often), mode ≤ 0: a glow in its vertex colour
 * at strength -mode (signs, lamp heads). Primitives added without mark() glow at strength 1.
 */
export class LitBuilder extends Builder {
  aux: number[] = [];
  private k = 0;
  private m = -1;
  mark(key: number, mode: number) {
    this.sync();
    this.k = key;
    this.m = mode;
    return this;
  }
  private sync() {
    const n = this.pos.length / 3;
    for (let i = this.aux.length / 2; i < n; i++) this.aux.push(this.k, this.m);
  }
  override geometry() {
    this.sync();
    const g = super.geometry();
    if (g) g.setAttribute('aLight', new Float32BufferAttribute(this.aux, 2));
    return g;
  }
}

/** One bucket per material: solid (lit by sun), lit (windows/lamps that glow at night), glass, water. */
export interface Batch {
  solid: Builder;
  lit: Builder;
  glass: Builder;
  water: Builder;
  /** Warm light pools on the ground at night: [x, z, radius, colour] (additive decals, see chunk.ts). */
  pools?: [number, number, number, string][];
}
export const newBatch = (): Batch => ({ solid: new Builder(), lit: new LitBuilder(), glass: new Builder(), water: new Builder(), pools: [] });

/** Following lit primitives are a window (occupancy factor > 0) or a glow of the given strength (≤ 0). */
function mark(B: Batch, key: number, mode: number): Builder {
  if (B.lit instanceof LitBuilder) B.lit.mark(key, mode);
  return B.lit;
}
const glowOn = (B: Batch, strength = 1) => mark(B, 0, -strength);

/** Facade detail by quality tier: 0 = simplest (Low), 1 = medium, 2 = everything. Set by the world. */
let DETAIL = 2;
export const setFacadeDetail = (d: number) => {
  DETAIL = d;
};

const ROOFS = ['#c8553d', '#8d5a3b', '#4f6d8f', '#5b7f52', '#7a5c8f', '#b0413e', '#3f4a5c'];
const GLASS_DARK = '#33465e';
const GLASS_DAY = '#5d7d9e';
const FRAME = '#f1ede6';

export function buildingHeight(type: string, level: number, construction: boolean) {
  const def = getBuilding(type);
  const floors = (def?.floors ?? 1) + (def && def.floors > 1 ? Math.min(level, 5) - 1 : 0);
  if (!def) return FLOOR * floors + 0.2;
  if (construction) return Math.max(0.5, floors * FLOOR * 0.55) + 1.6;
  if (def.style === 'garden') return 1.1;
  if (def.style === 'fountain') return 0.9;
  if (def.style === 'statue') return 1.4;
  const roof = def.style === 'house' || def.style === 'cottage' || def.style === 'farm' || def.style === 'greenhouse' ? 0.6 : 0.25;
  return floors * FLOOR + 0.1 + roof + (def.style === 'tower' ? 0.8 : 0);
}

interface Box {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

interface WinOpts {
  perTile?: number;
  w?: number;
  h?: number;
  sill?: boolean;
  skipGround?: boolean;
  /** Share of windows lit in the evening (0.55 = average). */
  litShare?: number;
  glass?: string;
  /** Skip a window (floor, u along the face), e.g. where a door is. */
  skip?: (f: number, u: number) => boolean;
  /** Full-height glass door instead of a window (balconies). */
  tall?: (f: number, i: number) => boolean;
  shutter?: string;
  flowers?: boolean;
  pair?: boolean;
}

/**
 * Window grid on one face; returns the window centres along the face. Every window goes to the lit batch
 * with its own key, so the night shader lights a changing subset. The camera never looks at -x/-z faces
 * (fixed isometric view), so those get nothing.
 */
function windows(B: Batch, face: Face, box: Box, y0: number, floors: number, r: () => number, o: WinOpts = {}): number[] {
  const len = faceLen(face, box);
  const per = o.perTile ?? 1.6;
  const n = Math.max(1, Math.round(len * per));
  const cols = Array.from({ length: n }, (_, i) => ((i + 0.5) / n) * len);
  if (face === '-z' || face === '-x') return cols;
  const ww = o.w ?? Math.min(0.24, (len / n) * 0.55);
  const wh = o.h ?? FLOOR * 0.5;
  const occ = (o.litShare ?? 0.55) / 0.55;
  const S = B.solid;
  for (let f = o.skipGround ? 1 : 0; f < floors; f++) {
    for (let i = 0; i < n; i++) {
      const uc = cols[i]!;
      if (o.skip?.(f, uc)) continue;
      const key = r();
      const tall = o.tall?.(f, i) ?? false;
      const v1 = y0 + f * FLOOR + FLOOR * 0.28 + wh;
      const v0 = tall ? y0 + f * FLOOR + FLOOR * 0.1 : y0 + f * FLOOR + FLOOR * 0.28;
      const day = key < 0.45 ? GLASS_DARK : (o.glass ?? GLASS_DAY);
      const L = mark(B, key, occ);
      if (o.pair && !tall) {
        faceRect(L, face, box, uc - ww / 2, uc - 0.012, v0, v1, day);
        faceRect(L, face, box, uc + 0.012, uc + ww / 2, v0, v1, day);
        faceRect(S, face, box, uc - 0.014, uc + 0.014, v0, v1, FRAME, 0.008);
      } else faceRect(L, face, box, uc - ww / 2, uc + ww / 2, v0, v1, day);
      if (tall) continue;
      if (o.sill !== false) faceRect(S, face, box, uc - ww / 2 - 0.025, uc + ww / 2 + 0.025, v0 - 0.035, v0, FRAME, 0.022);
      if (o.shutter && DETAIL > 0) {
        faceRect(S, face, box, uc - ww / 2 - 0.07, uc - ww / 2 - 0.012, v0, v1, o.shutter, 0.016);
        faceRect(S, face, box, uc + ww / 2 + 0.012, uc + ww / 2 + 0.07, v0, v1, o.shutter, 0.016);
      }
      if (o.flowers && DETAIL > 1 && r() < 0.55) {
        fadd(S, 'box', face, box, uc, 0.04, v0 - 0.06, ww + 0.04, 0.05, 0.07, '#8a5a3c');
        fadd(S, 'box', face, box, uc, 0.04, v0 - 0.025, ww, 0.03, 0.05, pick(FLOWERS, key * 9));
      }
    }
  }
  return cols;
}

function door(B: Batch, face: Face, box: Box, u: number, y0: number, color = '#6b4a35') {
  faceRect(B.solid, face, box, u - 0.11, u + 0.11, y0, y0 + FLOOR * 0.72, color, 0.016);
  faceRect(B.solid, face, box, u - 0.14, u + 0.14, y0 + FLOOR * 0.72, y0 + FLOOR * 0.8, FRAME, 0.02);
  if (DETAIL > 0) faceRect(B.solid, face, box, u + 0.05, u + 0.08, y0 + FLOOR * 0.34, y0 + FLOOR * 0.38, '#d9c27a', 0.022);
}

/** Gable roof with overhang; ridge along the longer side. */
function gable(b: Builder, box: Box, y: number, rise: number, roof: THREE.Color | string, wall: THREE.Color | string) {
  const o = 0.12;
  const t = 0.06;
  let R = typeof roof === 'string' ? col(roof) : roof;
  if (SEASON === 'winter') R = R.clone().lerp(col(SNOW), 0.82);
  const R2 = tone(R, -0.14);
  const alongX = box.x1 - box.x0 >= box.z1 - box.z0;
  const hw = (alongX ? box.z1 - box.z0 : box.x1 - box.x0) / 2;
  const k = rise / hw;
  const ang = Math.atan(k);
  const run = hw + o;
  const slope = run / Math.cos(ang);
  const cy = y + rise - (k * run) / 2 + t / 2;
  if (alongX) {
    const zc = (box.z0 + box.z1) / 2;
    const L = box.x1 - box.x0 + o * 2;
    const xc = (box.x0 + box.x1) / 2;
    b.add('box', xc, cy, zc + run / 2, L, t, slope, R, 0, ang);
    b.add('box', xc, cy, zc - run / 2, L, t, slope, R2, 0, -ang);
    b.add('box', xc, y + rise + t, zc, L, 0.05, 0.09, tone(R, -0.3));
    b.tri([box.x1, y, box.z1], [box.x1, y, box.z0], [box.x1, y + rise, zc], wall);
    b.tri([box.x0, y, box.z0], [box.x0, y, box.z1], [box.x0, y + rise, zc], wall);
  } else {
    const xc = (box.x0 + box.x1) / 2;
    const L = box.z1 - box.z0 + o * 2;
    const zc = (box.z0 + box.z1) / 2;
    b.add('box', xc + run / 2, cy, zc, slope, t, L, R, 0, 0, -ang);
    b.add('box', xc - run / 2, cy, zc, slope, t, L, R2, 0, 0, ang);
    b.add('box', xc, y + rise + t, zc, 0.09, 0.05, L, tone(R, -0.3));
    b.tri([box.x0, y, box.z1], [box.x1, y, box.z1], [xc, y + rise, box.z1], wall);
    b.tri([box.x1, y, box.z0], [box.x0, y, box.z0], [xc, y + rise, box.z0], wall);
  }
}

function parapet(b: Builder, box: Box, y: number, color: THREE.Color | string, h = 0.08, t = 0.06) {
  if (SEASON === 'winter') b.box(box.x0 + t, y, box.z0 + t, box.x1 - box.x0 - 2 * t, 0.03, box.z1 - box.z0 - 2 * t, SNOW);
  b.box(box.x0, y, box.z0, box.x1 - box.x0, h, t, color);
  b.box(box.x0, y, box.z1 - t, box.x1 - box.x0, h, t, color);
  b.box(box.x0, y, box.z0, t, h, box.z1 - box.z0, color);
  b.box(box.x1 - t, y, box.z0, t, h, box.z1 - box.z0, color);
}

// ---------------- facade kit (signs, awnings, canopies, balconies, rooftops) ----------------
const DARK = '#2a2f38';
const FLOWERS = ['#ff6fae', '#ffd23f', '#ff8a3d', '#e04848', '#b04cff'];
const DOORS = ['#6b4a35', '#2f5d8a', '#3f7a4f', '#8a2f2f', '#2a2f38', '#7a5c8f'];
const SHUTTERS = ['#3f6f5a', '#2f5d8a', '#8a4a3a', '#5a6470', '#c9a56a'];
/** Array item by any integer (world coordinates can be negative). */
const pick = <T>(a: readonly T[], i: number): T => a[((Math.floor(i) % a.length) + a.length) % a.length]!;
const FACE_RY: Record<Face, number> = { '+z': 0, '+x': Math.PI / 2, '-z': Math.PI, '-x': -Math.PI / 2 };

/** World x/z of a point on a face: u along it (as faceRect), `out` away from the wall. */
function facePt(face: Face, box: Box, u: number, out: number): [number, number] {
  switch (face) {
    case '+z':
      return [box.x0 + u, box.z1 + out];
    case '-z':
      return [box.x1 - u, box.z0 - out];
    case '+x':
      return [box.x1 + out, box.z1 - u];
    default:
      return [box.x0 - out, box.z0 + u];
  }
}

/** A template in the face's frame: su along the wall, sy up, sd out of it; y is the centre. tilt > 0 droops the outer edge. */
function fadd(b: Builder, t: Template, face: Face, box: Box, u: number, out: number, y: number, su: number, sy: number, sd: number, color: THREE.Color | string, tilt = 0, roll = 0) {
  const [x, z] = facePt(face, box, u, out);
  b.add(t, x, y, z, su, sy, sd, color, FACE_RY[face], tilt, roll);
}

function pool(B: Batch, face: Face, box: Box, u: number, out: number, radius: number, color: string) {
  const [x, z] = facePt(face, box, u, out);
  B.pools?.push([x, z, radius, color]);
}

export type SignIcon = 'shirt' | 'apple' | 'house' | 'wheel' | 'bread' | 'scissors' | 'bag' | 'cup' | 'basket' | 'cross' | 'gear' | 'crate' | 'ring' | 'book';
/** Shop identity: awning/sign colour and an icon made of simple shapes (generic, no real brands). */
const SHOP_LOOK: Record<string, { c: string; icon: SignIcon }> = {
  clothing_store: { c: '#e0527e', icon: 'shirt' },
  grocery: { c: '#3fa34d', icon: 'apple' },
  home_store: { c: '#2f7fd0', icon: 'house' },
  car_dealer: { c: '#d83a3a', icon: 'wheel' },
  bakery: { c: '#d4893a', icon: 'bread' },
  tailor: { c: '#8c5cf0', icon: 'scissors' },
  cafe: { c: '#9a5b34', icon: 'cup' },
  cafe_player: { c: '#17a2a2', icon: 'cup' },
  market: { c: '#e2603a', icon: 'basket' },
  construction_center: { c: '#f2a31d', icon: 'gear' },
};
const SHOP_COLORS = ['#e04848', '#2f9b5c', '#2f7fd0', '#f08a24', '#8c5cf0', '#e0527e', '#17a2a2'];
const MIXED_ICONS: SignIcon[] = ['bag', 'cup', 'cross', 'bread', 'book', 'shirt'];

/** Icon-like geometry centred at (u, y) on a face, size s. Glows softly at night. */
function signIcon(B: Batch, face: Face, box: Box, u: number, y: number, s: number, kind: SignIcon, out: number, accent: string) {
  const L = glowOn(B, 0.9);
  const f = (t: Template, du: number, dy: number, su: number, sy: number, sd: number, c: THREE.Color | string, roll = 0, tilt = 0) =>
    fadd(L, t, face, box, u + du * s, out + sd * s * 0.5, y + dy * s, su * s, sy * s, sd * s, c, tilt, roll);
  const W = '#ffffff';
  switch (kind) {
    case 'shirt':
      f('box', 0, -0.12, 0.5, 0.62, 0.1, W);
      f('box', 0, 0.12, 0.98, 0.2, 0.1, W);
      f('box', 0, 0.2, 0.18, 0.08, 0.14, accent);
      break;
    case 'apple':
      f('ico0', 0, -0.06, 0.7, 0.64, 0.3, '#e8402f');
      f('box', 0, 0.3, 0.07, 0.2, 0.1, '#6b4a2b');
      f('box', 0.15, 0.32, 0.24, 0.1, 0.1, '#5fc04a', 0.5);
      break;
    case 'house':
      f('box', 0, -0.2, 0.6, 0.45, 0.1, W);
      f('box', 0, 0.1, 0.5, 0.5, 0.08, W, Math.PI / 4);
      f('box', 0, -0.28, 0.16, 0.28, 0.14, accent);
      break;
    case 'wheel':
      f('cyl8', 0, 0, 1, 0.12, 1, DARK, 0, Math.PI / 2);
      f('cyl8', 0, 0, 0.46, 0.16, 0.46, '#dfe3e8', 0, Math.PI / 2);
      break;
    case 'bread':
      f('ico0', 0, 0, 1, 0.5, 0.32, '#d99a4e');
      for (let k = -1; k <= 1; k++) f('box', k * 0.24, 0.05, 0.05, 0.24, 0.36, '#f6dcaa', 0.6);
      break;
    case 'scissors':
      f('cyl6', -0.2, -0.28, 0.4, 0.1, 0.4, accent, 0, Math.PI / 2);
      f('cyl6', 0.2, -0.28, 0.4, 0.1, 0.4, accent, 0, Math.PI / 2);
      f('box', -0.06, 0.14, 0.08, 0.8, 0.1, '#e8ecf0', -0.35);
      f('box', 0.06, 0.14, 0.08, 0.8, 0.1, '#e8ecf0', 0.35);
      break;
    case 'bag':
      f('box', 0, -0.12, 0.72, 0.62, 0.1, W);
      f('box', 0, 0.36, 0.36, 0.07, 0.08, W);
      for (const s of [-1, 1]) f('box', s * 0.16, 0.26, 0.07, 0.22, 0.08, W);
      break;
    case 'cup':
      f('cyl8', -0.06, -0.06, 0.56, 0.58, 0.3, W);
      f('box', 0.3, -0.04, 0.16, 0.3, 0.1, W);
      f('box', -0.04, -0.4, 0.92, 0.07, 0.2, W);
      f('box', -0.14, 0.38, 0.05, 0.22, 0.1, W, 0.3);
      f('box', 0.04, 0.4, 0.05, 0.22, 0.1, W, -0.3);
      break;
    case 'basket':
      f('box', 0, -0.18, 0.86, 0.42, 0.12, '#c08a4f');
      f('ico0', -0.22, 0.1, 0.3, 0.3, 0.3, '#e8402f');
      f('ico0', 0.02, 0.14, 0.3, 0.3, 0.3, '#f5a623');
      f('ico0', 0.24, 0.1, 0.28, 0.28, 0.3, '#7cc243');
      break;
    case 'cross':
      f('box', 0, 0, 0.26, 0.82, 0.1, '#ffffff');
      f('box', 0, 0, 0.82, 0.26, 0.1, '#ffffff');
      break;
    case 'gear':
      f('cyl8', 0, 0, 0.8, 0.1, 0.8, W, 0, Math.PI / 2);
      f('cyl8', 0, 0, 0.3, 0.14, 0.3, accent, 0, Math.PI / 2);
      for (let k = 0; k < 6; k++) f('box', Math.cos((k * Math.PI) / 3) * 0.48, Math.sin((k * Math.PI) / 3) * 0.48, 0.2, 0.16, 0.12, W, (k * Math.PI) / 3);
      break;
    case 'crate':
      f('box', 0, 0, 0.78, 0.66, 0.1, '#d9b27a');
      f('box', 0, 0.12, 0.8, 0.07, 0.14, '#8a6a42');
      f('box', 0, 0, 0.1, 0.68, 0.14, '#8a6a42');
      break;
    case 'book':
      f('box', -0.24, 0, 0.46, 0.62, 0.08, W, 0.12);
      f('box', 0.24, 0, 0.46, 0.62, 0.08, W, -0.12);
      f('box', 0, 0, 0.06, 0.66, 0.12, accent);
      break;
    default:
      f('cyl8', 0, 0, 0.9, 0.1, 0.9, W, 0, Math.PI / 2);
      f('cyl8', 0, 0, 0.5, 0.14, 0.5, accent, 0, Math.PI / 2);
  }
}

/** Sign board on a wall: dark frame, glowing panel in the shop colour, icon on the left, "lettering" bars. */
function signBoard(B: Batch, face: Face, box: Box, u: number, y: number, w: number, h: number, c: string, kind: SignIcon | null, out = 0.02) {
  fadd(B.solid, 'box', face, box, u, out + 0.02, y, w + 0.05, h + 0.05, 0.04, DARK);
  fadd(glowOn(B, 0.5), 'box', face, box, u, out + 0.03, y, w, h, 0.04, tone(c, 0.1));
  const iu = kind ? u - w / 2 + h * 0.55 : u - w / 2;
  if (kind && DETAIL > 0) signIcon(B, face, box, iu, y, h * 0.78, kind, out + 0.05, c);
  const bx0 = kind ? iu + h * 0.55 : u - w / 2 + 0.06;
  const bw = u + w / 2 - 0.05 - bx0;
  if (bw > 0.08) {
    fadd(glowOn(B, 1), 'box', face, box, bx0 + bw / 2, out + 0.052, y + h * 0.13, bw, h * 0.18, 0.01, '#ffffff');
    fadd(glowOn(B, 1), 'box', face, box, bx0 + bw * 0.36, out + 0.052, y - h * 0.17, bw * 0.72, h * 0.14, 0.01, '#ffffff');
  }
}

/** Projecting blade sign on a +z wall near its right corner; the panel faces +x so the camera reads it. */
function bladeSign(B: Batch, box: Box, u: number, y: number, c: string, kind: SignIcon) {
  const S = B.solid;
  fadd(S, 'box', '+z', box, u, 0.15, y + 0.16, 0.025, 0.025, 0.3, DARK);
  const [px, pz] = facePt('+z', box, u, 0.17);
  fadd(glowOn(B, 0.55), 'box', '+z', box, u, 0.17, y, 0.03, 0.28, 0.24, tone(c, 0.1));
  const pb = { x0: px - 0.015, x1: px + 0.015, z0: pz - 0.12, z1: pz + 0.12 };
  signIcon(B, '+x', pb, 0.12, y, 0.19, kind, 0.002, c);
}

/** Sloped striped awning over [u0, u1] of a face, with a valance lip that glows softly at night. */
function awning(B: Batch, face: Face, box: Box, u0: number, u1: number, y: number, c: string, depth = 0.28) {
  const S = B.solid;
  const n = Math.max(3, Math.round((u1 - u0) * 4.5));
  const sl = (u1 - u0) / n;
  const tilt = 0.36;
  const dy = (Math.sin(tilt) * depth) / 2;
  const dz = (Math.cos(tilt) * depth) / 2;
  const stripe = '#f6f2ea';
  for (let i = 0; i < n; i++) fadd(S, 'box', face, box, u0 + sl * (i + 0.5), dz, y - dy, sl + 0.002, 0.03, depth, i % 2 ? stripe : c, tilt);
  // valance: a short vertical lip along the front edge
  fadd(glowOn(B, 0.35), 'box', face, box, (u0 + u1) / 2, dz * 2, y - dy * 2 - 0.035, u1 - u0, 0.07, 0.02, tone(c, -0.12));
}

/** Flat entrance canopy with a warm downlight and a light pool in front. */
function canopy(B: Batch, face: Face, box: Box, u: number, y: number, w: number, depth: number, c: THREE.Color | string, groundY?: number) {
  fadd(B.solid, 'box', face, box, u, depth / 2, y + 0.02, w, 0.04, depth, c);
  fadd(glowOn(B, 1.1), 'box', face, box, u, depth / 2, y - 0.002, w * 0.6, 0.01, depth * 0.5, '#fff1d6');
  if (groundY !== undefined && DETAIL > 0)
    for (const s of [-1, 1]) {
      const [x, z] = facePt(face, box, u + s * (w / 2 - 0.03), depth - 0.03);
      B.solid.box(x - 0.015, groundY, z - 0.015, 0.03, y - groundY, 0.03, FRAME);
    }
  pool(B, face, box, u, depth + 0.25, 0.85, '#ffc98a');
}

/** Balcony slab + railing in front of a window column. */
function balcony(B: Batch, face: Face, box: Box, u: number, y: number, w: number, c: THREE.Color | string, rail: THREE.Color | string, plant: boolean) {
  const S = B.solid;
  fadd(S, 'box', face, box, u, 0.1, y, w, 0.035, 0.2, c);
  if (DETAIL === 0) return;
  fadd(S, 'box', face, box, u, 0.195, y + 0.08, w, 0.12, 0.012, rail);
  fadd(S, 'box', face, box, u, 0.195, y + 0.155, w + 0.01, 0.02, 0.025, FRAME);
  if (plant && DETAIL > 1) fadd(S, 'ico0', face, box, u + w * 0.32, 0.09, y + 0.07, 0.09, 0.1, 0.09, '#5fae4b');
}

type RoofItem = 'ac' | 'tank' | 'antenna' | 'solar' | 'access' | 'vent';
/** Rooftop clutter on a flat roof: items go to separate cells so they never overlap. */
function roofKit(B: Batch, box: Box, y: number, r: () => number, items: RoofItem[], body: THREE.Color | string = '#b9b4aa') {
  const S = B.solid;
  const inset = 0.17;
  const W = box.x1 - box.x0 - 2 * inset;
  const D = box.z1 - box.z0 - 2 * inset;
  const nx = Math.max(1, Math.floor(W / 0.5));
  const nz = Math.max(1, Math.floor(D / 0.5));
  const cells = Array.from({ length: nx * nz }, (_, i) => i);
  for (let i = cells.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [cells[i], cells[j]] = [cells[j]!, cells[i]!];
  }
  const n = Math.min(cells.length, DETAIL === 0 ? Math.min(1, items.length) : items.length);
  for (let k = 0; k < n; k++) {
    const c = cells[k]!;
    const cx = box.x0 + inset + ((c % nx) + 0.5) * (W / nx);
    const cz = box.z0 + inset + (Math.floor(c / nx) + 0.5) * (D / nz);
    switch (items[k]) {
      case 'ac':
        S.box(cx - 0.13, y, cz - 0.1, 0.26, 0.14, 0.2, '#d3d7dc');
        S.add('cyl8', cx + 0.04, y + 0.145, cz, 0.13, 0.012, 0.13, '#59606a');
        if (DETAIL > 1) S.box(cx - 0.11, y + 0.03, cz + 0.1, 0.1, 0.08, 0.006, '#a9afb7');
        break;
      case 'tank': {
        const metal = r() < 0.5;
        for (const [lx, lz] of [[-0.1, -0.1], [0.1, -0.1], [-0.1, 0.1], [0.1, 0.1]]) S.box(cx + lx! - 0.012, y, cz + lz! - 0.012, 0.024, 0.18, 0.024, '#5a5f68');
        S.add('cyl12', cx, y + 0.35, cz, 0.32, 0.34, 0.32, metal ? '#aab3bd' : '#8d6a4c');
        if (!metal) S.add('cyl12', cx, y + 0.3, cz, 0.33, 0.02, 0.33, '#5e4634');
        S.add('cone8', cx, y + 0.58, cz, 0.36, 0.12, 0.36, SEASON === 'winter' ? SNOW : metal ? '#8e959e' : '#6e5240');
        break;
      }
      case 'antenna':
        S.box(cx - 0.012, y, cz - 0.012, 0.024, 0.8, 0.024, '#9aa1ab');
        if (DETAIL > 0) {
          S.box(cx - 0.15, y + 0.55, cz - 0.008, 0.3, 0.016, 0.016, '#9aa1ab');
          S.box(cx - 0.1, y + 0.68, cz - 0.008, 0.2, 0.016, 0.016, '#9aa1ab');
        }
        glowOn(B, 1.6).add('ico0', cx, y + 0.82, cz, 0.05, 0.05, 0.05, '#ff4a3a');
        break;
      case 'solar':
        for (let i = 0; i < 2; i++)
          for (let j = 0; j < 2; j++) {
            const px = cx - 0.11 + i * 0.22;
            const pz = cz - 0.1 + j * 0.2;
            S.add('box', px, y + 0.07, pz, 0.2, 0.012, 0.16, '#cfd3d8', 0, -0.4);
            S.add('box', px, y + 0.078, pz, 0.18, 0.012, 0.14, '#2c4370', 0, -0.4);
          }
        break;
      case 'access':
        S.box(cx - 0.17, y, cz - 0.15, 0.34, 0.3, 0.3, body);
        S.box(cx - 0.19, y + 0.3, cz - 0.17, 0.38, 0.03, 0.34, tone(body, -0.2));
        faceRect(S, '+z', { x0: cx - 0.17, z0: cz - 0.15, x1: cx + 0.17, z1: cz + 0.15 }, 0.1, 0.24, 0, 0.24, '#5a6470');
        break;
      default:
        S.add('cyl8', cx, y + 0.1, cz, 0.1, 0.2, 0.1, '#a3aab4');
        S.add('cone8', cx, y + 0.24, cz, 0.16, 0.08, 0.16, '#7f8791');
    }
  }
}

/** Stylised tree / props used both by the world generator objects and by parks. */
export function tree(b: Builder, x: number, z: number, y: number, kind0: string, v: number, s = 1) {
  let kind = kind0;
  const r = rng(v * 7919 + Math.floor(x * 131) + Math.floor(z * 977) + 1);
  const greens = CROWNS[SEASON];
  const g = (k = 0) => tone(greens[Math.floor(r() * greens.length)]!, k);
  if (SEASON === 'winter' && kind === 'pine') kind = 'snowpine';
  if (SEASON === 'winter' && kind === 'flowers') return;
  const trunk = '#7a5236';
  switch (kind) {
    case 'pine':
    case 'snowpine': {
      const h = (0.9 + r() * 0.5) * s;
      b.add('cyl6', x, y + 0.12 * s, z, 0.09 * s, 0.24 * s, 0.09 * s, trunk);
      const c = '#2f7d4a';
      for (let i = 0; i < 3; i++) {
        const w = (0.62 - i * 0.15) * s;
        const yy = y + 0.2 * s + i * h * 0.22 + h * 0.18;
        b.add('cone6', x, yy, z, w, h * 0.42, w, tone(c, i * 0.06), r() * 3);
        if (kind === 'snowpine') b.add('cone6', x, yy + h * 0.08, z, w * 0.62, h * 0.27, w * 0.62, SNOW, r() * 3);
      }
      break;
    }
    case 'palm': {
      let px = x;
      let py = y;
      const lean = (r() - 0.5) * 0.3;
      for (let i = 0; i < 4; i++) {
        b.add('cyl6', px, py + 0.13 * s, z, 0.09 * s, 0.27 * s, 0.09 * s, i % 2 ? '#9b7448' : '#8a663e', 0, 0, lean);
        px -= Math.sin(lean) * 0.26 * s;
        py += 0.26 * s;
      }
      for (let k = 0; k < 6; k++) b.add('box', px, py, z, 0.55 * s, 0.03, 0.14 * s, g(), (k / 6) * Math.PI * 2, 0, -0.35);
      break;
    }
    case 'bush':
      b.add('ico0', x, y + 0.14 * s, z, 0.42 * s, 0.3 * s, 0.42 * s, g(), r() * 3);
      b.add('ico0', x + 0.14 * s, y + 0.1 * s, z + 0.08 * s, 0.26 * s, 0.2 * s, 0.26 * s, g(0.1), r() * 3);
      break;
    case 'flowers': {
      const fl = ['#ff6fae', '#ffd23f', '#ffffff', '#ff8a3d', '#b04cff'];
      for (let k = 0; k < 6; k++) {
        const fx = x + (r() - 0.5) * 0.7;
        const fz = z + (r() - 0.5) * 0.7;
        b.add('box', fx, y + 0.04, fz, 0.02, 0.08, 0.02, '#4f9e45');
        b.add('octa', fx, y + 0.09, fz, 0.07, 0.05, 0.07, fl[Math.floor(r() * fl.length)]!);
      }
      break;
    }
    case 'rock':
      b.add('dodeca', x, y + 0.1, z, 0.5 * s, 0.32 * s, 0.42 * s, tone('#9a9893', (r() - 0.5) * 0.2), r() * 3);
      break;
    case 'cactus':
      b.add('cyl8', x, y + 0.3 * s, z, 0.14 * s, 0.6 * s, 0.14 * s, '#4c9a5a');
      b.add('cyl8', x + 0.12 * s, y + 0.35 * s, z, 0.09 * s, 0.25 * s, 0.09 * s, '#4c9a5a');
      b.add('cyl8', x - 0.1 * s, y + 0.42 * s, z, 0.08 * s, 0.2 * s, 0.08 * s, '#5aa866');
      break;
    case 'streettree':
      b.box(x - 0.2, y, z - 0.2, 0.4, 0.05, 0.4, '#6a5444');
      b.add('cyl6', x, y + 0.25, z, 0.07, 0.4, 0.07, trunk);
      b.add('ico1', x, y + 0.62, z, 0.5, 0.48, 0.5, g(), r() * 3);
      break;
    default: {
      // oak
      const h = (0.35 + r() * 0.15) * s;
      b.add('cyl6', x, y + h / 2, z, 0.1 * s, h, 0.1 * s, trunk);
      b.add('ico1', x, y + h + 0.28 * s, z, 0.72 * s, 0.6 * s, 0.72 * s, g(), r() * 3);
      b.add('ico0', x + 0.18 * s, y + h + 0.42 * s, z - 0.1 * s, 0.42 * s, 0.38 * s, 0.42 * s, g(0.08), r() * 3);
      b.add('ico0', x - 0.16 * s, y + h + 0.2 * s, z + 0.14 * s, 0.4 * s, 0.32 * s, 0.4 * s, g(-0.05), r() * 3);
    }
  }
}

export function lamp(B: Batch, x: number, z: number, y: number, dir: number) {
  B.solid.add('cyl6', x, y + 0.45, z, 0.04, 0.9, 0.04, '#3a3f4a');
  B.solid.add('cyl6', x, y + 0.03, z, 0.09, 0.06, 0.09, '#3a3f4a');
  const ax = Math.cos(dir) * 0.14;
  const az = Math.sin(dir) * 0.14;
  B.solid.add('box', x + ax / 2, y + 0.9, z + az / 2, Math.abs(ax) + 0.03, 0.03, Math.abs(az) + 0.03, '#3a3f4a');
  B.solid.add('box', x + ax, y + 0.885, z + az, 0.13, 0.04, 0.13, '#3a3f4a');
  glowOn(B, 1.3).add('box', x + ax, y + 0.855, z + az, 0.1, 0.025, 0.1, '#fff4d6');
}

export function bench(b: Builder, x: number, z: number, y: number, alongX: boolean) {
  const [sx, sz] = alongX ? [0.5, 0.16] : [0.16, 0.5];
  b.box(x - sx / 2, y + 0.1, z - sz / 2, sx, 0.03, sz, '#a8774a');
  if (alongX) b.box(x - sx / 2, y + 0.13, z + sz / 2 - 0.03, sx, 0.12, 0.03, '#a8774a');
  else b.box(x + sx / 2 - 0.03, y + 0.13, z - sz / 2, 0.03, 0.12, sz, '#a8774a');
  b.box(x - sx / 2 + 0.03, y, z - sz / 2 + 0.02, 0.03, 0.1, sz - 0.04, '#3a3f4a');
  b.box(x + sx / 2 - 0.06, y, z - sz / 2 + 0.02, 0.03, 0.1, sz - 0.04, '#3a3f4a');
}

function fountainModel(B: Batch, cx: number, cz: number, y: number, r0: number) {
  B.solid.add('cyl12', cx, y + 0.09, cz, r0 * 2, 0.18, r0 * 2, '#d9d2c4');
  B.water.add('cyl12', cx, y + 0.15, cz, r0 * 1.8, 0.04, r0 * 1.8, '#7fd3f0');
  B.solid.add('cyl8', cx, y + 0.35, cz, 0.12, 0.5, 0.12, '#e8e2d6');
  B.solid.add('cyl12', cx, y + 0.6, cz, r0 * 0.7, 0.06, r0 * 0.7, '#e8e2d6');
  B.water.add('cone8', cx, y + 0.72, cz, 0.16, 0.22, 0.16, '#cfefff');
}

/**
 * Bakes one building. Coordinates are world tiles (x→X, y→Z). Returns the picking box height.
 * Faces toward +x/+z are the ones the camera sees, so doors, shopfronts and signs go there.
 * Everything is deterministic per (type, variant, level, position): the same building always looks the same.
 */
export function building(B: Batch, type: string, variant: number, level: number, construction: boolean, bx: number, bz: number, y0 = 0.03) {
  const def = getBuilding(type);
  const w = def?.w ?? 2;
  const d = def?.d ?? 2;
  const style = def?.style ?? 'house';
  const floors = (def?.floors ?? 1) + (def && def.floors > 1 ? Math.min(level, 5) - 1 : 0);
  const r = rng(variant * 977 + type.length * 31 + level * 7 + bx * 13 + bz * 17);
  const palette = def?.palette ?? ['#dddddd'];
  const wall = col(palette[variant % palette.length]!);
  const inset = style === 'garden' || style === 'fountain' || style === 'statue' ? 0.04 : 0.14;
  const box: Box = { x0: bx + inset, z0: bz + inset, x1: bx + w - inset, z1: bz + d - inset };
  const S = B.solid;
  const lenZ = box.x1 - box.x0;
  const lenX = box.z1 - box.z0;

  if (construction) {
    const h = Math.max(0.5, floors * FLOOR * 0.55);
    S.box(box.x0, y0, box.z0, box.x1 - box.x0, 0.08, box.z1 - box.z0, '#b9b2a6');
    S.box(box.x0 + 0.1, y0 + 0.08, box.z0 + 0.1, box.x1 - box.x0 - 0.2, h * 0.5, box.z1 - box.z0 - 0.2, '#cdbd9c');
    const pole = '#e0a526';
    for (let x = box.x0; x <= box.x1 + 0.01; x += (box.x1 - box.x0) / Math.max(2, w * 2))
      for (const z of [box.z0, box.z1]) S.box(x - 0.02, y0, z - 0.02, 0.04, h, 0.04, pole);
    for (let z = box.z0; z <= box.z1 + 0.01; z += (box.z1 - box.z0) / Math.max(2, d * 2))
      for (const x of [box.x0, box.x1]) S.box(x - 0.02, y0, z - 0.02, 0.04, h, 0.04, pole);
    for (let yy = 0.3; yy < h; yy += 0.3) {
      S.box(box.x0, y0 + yy, box.z1 - 0.02, box.x1 - box.x0, 0.03, 0.05, '#c98f1a');
      S.box(box.x1 - 0.02, y0 + yy, box.z0, 0.05, 0.03, box.z1 - box.z0, '#c98f1a');
    }
    // crane
    const cx = box.x0 + 0.25;
    const cz = box.z0 + 0.25;
    const ch = h + 1.5;
    S.box(cx - 0.06, y0, cz - 0.06, 0.12, ch, 0.12, '#f2b51d');
    S.box(cx - 0.5, y0 + ch, cz - 0.05, 2.2, 0.08, 0.1, '#f2b51d');
    S.box(cx - 0.55, y0 + ch - 0.12, cz - 0.1, 0.3, 0.14, 0.2, '#7d8794');
    S.box(cx - 0.12, y0 + ch - 0.2, cz - 0.1, 0.24, 0.2, 0.2, '#e8e2d6');
    S.box(cx + 1.4, y0 + ch - 0.9, cz - 0.005, 0.01, 0.9, 0.01, '#333');
    S.box(cx + 1.33, y0 + ch - 1.0, cz - 0.07, 0.14, 0.1, 0.14, '#c0392b');
    // a red warning light on the jib tip
    glowOn(B, 1.6).add('ico0', cx + 1.66, y0 + ch + 0.12, cz, 0.06, 0.06, 0.06, '#ff4a3a');
    mark(B, 0, -1);
    return buildingHeight(type, level, true);
  }

  const H = floors * FLOOR + 0.1;
  switch (style) {
    case 'garden': {
      S.box(box.x0, y0, box.z0, box.x1 - box.x0, 0.03, box.z1 - box.z0, '#86c85f');
      S.box(box.x0, y0 + 0.03, (box.z0 + box.z1) / 2 - 0.12, box.x1 - box.x0, 0.01, 0.24, '#e3d3b0');
      for (let k = 0; k < 4; k++) tree(S, box.x0 + 0.4 + r() * (box.x1 - box.x0 - 0.8), box.z0 + 0.35 + (k % 2) * (box.z1 - box.z0 - 0.7), y0, k % 3 === 0 ? 'bush' : 'oak', variant + k, 0.85);
      tree(S, (box.x0 + box.x1) / 2, (box.z0 + box.z1) / 2 + 0.3, y0, 'flowers', variant);
      break;
    }
    case 'fountain': {
      S.box(box.x0, y0, box.z0, box.x1 - box.x0, 0.03, box.z1 - box.z0, '#e6dcc8');
      const cx = (box.x0 + box.x1) / 2;
      const cz = (box.z0 + box.z1) / 2;
      fountainModel(B, cx, cz, y0, Math.min(w, d) * 0.38);
      B.pools?.push([cx, cz, Math.min(w, d) * 0.6, '#7fd8ff']);
      break;
    }
    case 'statue': {
      const cx = (box.x0 + box.x1) / 2;
      const cz = (box.z0 + box.z1) / 2;
      S.box(box.x0, y0, box.z0, box.x1 - box.x0, 0.03, box.z1 - box.z0, '#e6dcc8');
      S.box(cx - 0.3, y0, cz - 0.3, 0.6, 0.1, 0.6, '#cfc7b8');
      S.box(cx - 0.2, y0 + 0.1, cz - 0.2, 0.4, 0.45, 0.4, '#ddd5c6');
      const gold = '#d4a93c';
      S.add('cyl8', cx, y0 + 0.75, cz, 0.12, 0.35, 0.1, gold);
      S.add('ico1', cx, y0 + 1.0, cz, 0.14, 0.15, 0.14, gold);
      S.box(cx + 0.05, y0 + 0.85, cz - 0.02, 0.05, 0.35, 0.05, gold);
      S.add('octa', cx + 0.075, y0 + 1.25, cz, 0.1, 0.14, 0.1, '#ffe08a');
      // floodlights at the plinth corners
      for (const [sx, sz] of [[0.28, 0.28], [-0.28, 0.28], [0.28, -0.28]]) glowOn(B, 1.2).add('box', cx + sx! - 0.03, y0 + 0.11, cz + sz! - 0.03, 0.06, 0.03, 0.06, '#fff1d0');
      B.pools?.push([cx, cz, 0.95, '#ffd59a']);
      break;
    }
    case 'house':
    case 'cottage':
    case 'farm': {
      const wl = style === 'farm' ? col('#b8473a') : wall;
      S.box(box.x0 - 0.03, y0, box.z0 - 0.03, box.x1 - box.x0 + 0.06, 0.08, box.z1 - box.z0 + 0.06, '#9b958c');
      S.box(box.x0, y0 + 0.08, box.z0, box.x1 - box.x0, H - 0.08, box.z1 - box.z0, wl);
      const roof = style === 'farm' ? '#5b4334' : ROOFS[(variant + level) % ROOFS.length]!;
      gable(S, box, y0 + H, 0.5, roof, wl);
      if (style === 'farm') {
        windows(B, '+z', box, y0 + 0.05, floors, r, { perTile: 1.3, litShare: 0.6, skip: (f, u) => f === 0 && Math.abs(u - lenZ / 2) < 0.4 });
        windows(B, '+x', box, y0 + 0.05, floors, r, { perTile: 1.3, litShare: 0.6 });
        const u = lenZ / 2;
        faceRect(S, '+z', box, u - 0.25, u + 0.25, y0 + 0.08, y0 + 0.55, '#f1ede6', 0.014);
        faceRect(S, '+z', box, u - 0.21, u + 0.21, y0 + 0.08, y0 + 0.5, '#7c3328', 0.018);
        if (DETAIL > 0) {
          // white X braces on the barn doors
          fadd(S, 'box', '+z', box, u, 0.022, y0 + 0.29, 0.5, 0.035, 0.01, '#f1ede6', 0, 0.75);
          fadd(S, 'box', '+z', box, u, 0.022, y0 + 0.29, 0.5, 0.035, 0.01, '#f1ede6', 0, -0.75);
        }
        fadd(glowOn(B, 1.2), 'box', '+z', box, u, 0.04, y0 + 0.62, 0.1, 0.05, 0.06, '#ffe2a8');
        pool(B, '+z', box, u, 0.5, 0.9, '#ffbf70');
        S.add('cyl12', box.x1 + 0.05, y0 + 0.8, box.z0 + 0.3, 0.45, 1.6, 0.45, '#cfd4da');
        S.add('cap', box.x1 + 0.05, y0 + 1.6, box.z0 + 0.3, 0.47, 0.4, 0.47, '#8e959e');
      } else {
        const du = lenZ * (r() < 0.5 ? 0.3 : 0.7);
        const shutter = r() < 0.65 ? pick(SHUTTERS, variant + bx) : undefined;
        windows(B, '+z', box, y0 + 0.05, floors, r, { perTile: 1.3, litShare: 0.7, shutter, flowers: true, skip: (f, u) => f === 0 && Math.abs(u - du) < 0.3 });
        windows(B, '+x', box, y0 + 0.05, floors, r, { perTile: 1.3, litShare: 0.7, shutter, flowers: true });
        door(B, '+z', box, du, y0 + 0.08, pick(DOORS, variant + bz));
        S.box(box.x0 + du - 0.2, y0, box.z1, 0.4, 0.06, 0.18, '#b0aaa0');
        // porch roof on two posts, a porch light and its warm pool
        const py = y0 + 0.08 + FLOOR * 0.88;
        if (DETAIL > 0) {
          fadd(S, 'box', '+z', box, du, 0.15, py, 0.5, 0.035, 0.32, tone(col(roof), -0.05), 0.18);
          for (const s of [-1, 1]) fadd(S, 'box', '+z', box, du + s * 0.22, 0.27, (y0 + py) / 2, 0.03, py - y0, 0.03, FRAME);
        }
        fadd(glowOn(B, 1.3), 'box', '+z', box, du + 0.17, 0.025, y0 + 0.08 + FLOOR * 0.58, 0.04, 0.06, 0.04, '#ffd89a');
        pool(B, '+z', box, du, 0.45, 0.75, '#ffb866');
        // chimney with a cap, on the side away from the door
        const chx = box.x0 + lenZ * (du < lenZ / 2 ? 0.72 : 0.22);
        S.box(chx, y0 + H + 0.1, box.z0 + 0.2, 0.14, 0.5, 0.14, '#8a5a44');
        S.box(chx - 0.02, y0 + H + 0.6, box.z0 + 0.18, 0.18, 0.04, 0.18, SEASON === 'winter' ? SNOW : '#5e3d2f');
        if (style === 'cottage' && DETAIL > 0) {
          // a second, slimmer chimney and a bench by the door
          S.box(box.x0 + lenZ * 0.5, y0 + H + 0.1, box.z0 + 0.16, 0.1, 0.42, 0.1, '#9a6a52');
          bench(S, box.x0 + du + (du < lenZ / 2 ? 0.45 : -0.45), box.z1 + 0.12, y0, true);
        }
        // little front garden and a mailbox
        tree(S, box.x1 + 0.02, box.z1 + 0.02, y0, 'bush', variant, 0.7);
        if (DETAIL > 1) {
          const mx = box.x0 + du + (du < lenZ / 2 ? -0.32 : 0.32);
          S.box(mx - 0.01, y0, box.z1 + 0.06, 0.02, 0.2, 0.02, '#5a5f68');
          S.box(mx - 0.04, y0 + 0.2, box.z1 + 0.02, 0.08, 0.06, 0.1, pick(DOORS, variant + 2));
        }
      }
      break;
    }
    case 'greenhouse': {
      S.box(box.x0, y0, box.z0, box.x1 - box.x0, 0.12, box.z1 - box.z0, '#d9d4c7');
      for (let k = 0; k < 3; k++) {
        const z = box.z0 + 0.25 + k * ((box.z1 - box.z0 - 0.5) / 2);
        S.box(box.x0 + 0.15, y0 + 0.12, z - 0.06, box.x1 - box.x0 - 0.3, 0.06, 0.12, '#6a4f3a');
        for (let x = box.x0 + 0.25; x < box.x1 - 0.2; x += 0.22) S.add('ico0', x, y0 + 0.24, z, 0.14, 0.14, 0.14, '#4caf50', x);
        // grow lights: pink-violet strips that glow through the glass at night
        glowOn(B, 0.9).box(box.x0 + 0.2, y0 + H * 0.7, z - 0.02, box.x1 - box.x0 - 0.4, 0.02, 0.04, '#ff7ad9');
      }
      B.glass.box(box.x0, y0 + 0.12, box.z0, box.x1 - box.x0, H * 0.8, box.z1 - box.z0, '#cdf3ea');
      gable(B.glass, box, y0 + 0.12 + H * 0.8, 0.45, '#e2fbf4', '#cdf3ea');
      B.pools?.push([(box.x0 + box.x1) / 2, (box.z0 + box.z1) / 2, 1.5, '#d77cff']);
      break;
    }
    case 'shop':
    case 'cafe':
    case 'market': {
      const look = SHOP_LOOK[type] ?? { c: pick(SHOP_COLORS, variant + bx + bz), icon: style === 'cafe' ? 'cup' : style === 'market' ? 'basket' : 'bag' };
      const aw = look.c;
      const showroom = type === 'car_dealer';
      S.box(box.x0, y0, box.z0, lenZ, H, lenX, wall);
      S.box(box.x0 - 0.02, y0 + H - 0.06, box.z0 - 0.02, lenZ + 0.04, 0.08, lenX + 0.04, tone(wall, -0.25));
      parapet(S, box, y0 + H, tone(wall, -0.15));
      roofKit(B, box, y0 + H, r, showroom ? ['ac', 'solar', 'ac'] : r() < 0.5 ? ['ac', 'vent'] : ['ac', 'solar']);
      // storefronts on both visible faces: lit while the shop is open (most close late at night)
      const sfH = showroom ? FLOOR * 1.55 : FLOOR * 0.82;
      const du = lenZ * (variant % 2 ? 0.28 : 0.5);
      for (const f of ['+z', '+x'] as Face[]) {
        const len = faceLen(f, box);
        mark(B, r(), 1.6);
        faceRect(B.lit, f, box, 0.12, len - 0.12, y0 + 0.07, y0 + sfH, '#3d5873', 0.012);
        faceRect(S, f, box, 0.1, len - 0.1, y0, y0 + 0.07, tone(aw, -0.45), 0.016);
        const nm = Math.max(1, Math.round(len * 1.5));
        for (let i = 0; i <= nm; i++) {
          const u = 0.12 + (i / nm) * (len - 0.24);
          if (f === '+z' && Math.abs(u - du) < 0.16) continue;
          faceRect(S, f, box, u - 0.015, u + 0.015, y0 + 0.07, y0 + sfH, DARK, 0.02);
        }
        faceRect(S, f, box, 0.1, len - 0.1, y0 + sfH, y0 + sfH + 0.03, DARK, 0.02);
        awning(B, f, box, 0.08, len - 0.08, y0 + sfH + 0.12, aw, showroom ? 0.24 : 0.28);
        pool(B, f, box, len / 2, 0.6, Math.min(1.4, 0.45 + len * 0.35), '#ffc27a');
      }
      // glass door with a dark frame and a step
      faceRect(S, '+z', box, du - 0.14, du + 0.14, y0 + 0.07, y0 + FLOOR * 0.8, DARK, 0.022);
      mark(B, r(), 1.6);
      faceRect(B.lit, '+z', box, du - 0.11, du + 0.11, y0 + 0.08, y0 + FLOOR * 0.76, '#5b7d9e', 0.028);
      faceRect(S, '+z', box, du + 0.06, du + 0.08, y0 + FLOOR * 0.3, y0 + FLOOR * 0.5, '#d9dde2', 0.032);
      S.box(box.x0 + du - 0.18, y0, box.z1, 0.36, 0.04, 0.12, '#b0aaa0');
      if (floors > 1 && !showroom) {
        const glass = r() < 0.5 ? GLASS_DAY : '#6f8fb0';
        windows(B, '+z', box, y0 + 0.05, floors, r, { skipGround: true, flowers: true, glass, skip: (_, u) => u > lenZ - 0.3 });
        windows(B, '+x', box, y0 + 0.05, floors, r, { skipGround: true, flowers: true, glass });
      }
      // main sign standing on the parapet + a blade sign at the corner (multi-floor shops)
      const sw = Math.min(lenZ * 0.66, 1.3);
      for (const s of [-1, 1]) fadd(S, 'box', '+z', box, lenZ / 2 + s * sw * 0.35, -0.04, y0 + H + 0.06, 0.03, 0.12, 0.03, DARK);
      signBoard(B, '+z', box, lenZ / 2, y0 + H + 0.2, sw, 0.26, aw, look.icon, -0.08);
      if (lenX > 2) signBoard(B, '+x', box, lenX / 2, y0 + H + 0.2, Math.min(lenX * 0.5, 1.1), 0.24, aw, look.icon, -0.08);
      if (floors > 1 && !showroom && DETAIL > 0) bladeSign(B, box, lenZ - 0.1, y0 + FLOOR * 1.55, aw, look.icon);
      if (style === 'cafe') {
        for (let k = 0; k < 2; k++) {
          const tx = box.x0 + 0.35 + k * 0.6;
          const tz = box.z1 + 0.42;
          S.add('cyl6', tx, y0 + 0.12, tz, 0.03, 0.24, 0.03, '#3a3f4a');
          S.add('cyl8', tx, y0 + 0.25, tz, 0.22, 0.02, 0.22, '#f4f4f6');
          S.add('cyl6', tx, y0 + 0.4, tz, 0.02, 0.32, 0.02, '#3a3f4a');
          S.add('cone8', tx, y0 + 0.6, tz, 0.5, 0.14, 0.5, k ? aw : '#f6f2ea');
        }
        if (DETAIL > 1) {
          // string lights along the awning edge on the +x side
          const nb = Math.max(4, Math.round(lenX * 4));
          for (let i = 0; i < nb; i++) fadd(glowOn(B, 1.4), 'ico0', '+x', box, 0.15 + (i / (nb - 1)) * (lenX - 0.3), 0.3, y0 + sfH - 0.05 - (i % 2) * 0.025, 0.045, 0.045, 0.045, '#ffd27a');
        }
      } else if (style === 'market' && DETAIL > 0) {
        // produce crates in front of the stalls
        const fruit = ['#e8402f', '#f5a623', '#7cc243', '#ffd23f', '#8c4fd0'];
        const nc = Math.max(2, Math.floor(lenZ / 0.6));
        for (let i = 0; i < nc; i++) {
          const u = 0.35 + (i / Math.max(1, nc - 1)) * (lenZ - 0.7);
          if (Math.abs(u - du) < 0.3) continue;
          fadd(S, 'box', '+z', box, u, 0.2, y0 + 0.08, 0.34, 0.16, 0.22, '#b07d48');
          for (let k = 0; k < 3; k++) fadd(S, 'ico0', '+z', box, u - 0.1 + k * 0.1, 0.2, y0 + 0.19, 0.1, 0.08, 0.14, pick(fruit, i + k + variant));
        }
      } else if (showroom && DETAIL > 0) {
        // a car on display in front and two flags
        const [cx, cz] = facePt('+z', box, lenZ * 0.62, 0.32);
        S.box(cx - 0.42, y0, cz - 0.24, 0.84, 0.04, 0.48, '#d9dde2');
        S.box(cx - 0.34, y0 + 0.09, cz - 0.17, 0.68, 0.14, 0.34, aw);
        S.box(cx - 0.18, y0 + 0.23, cz - 0.15, 0.36, 0.12, 0.3, '#2b3d52');
        for (const ox of [-0.21, 0.21]) for (const oz of [-0.17, 0.17]) S.add('cyl8', cx + ox, y0 + 0.11, cz + oz, 0.15, 0.06, 0.15, '#1d2027', 0, Math.PI / 2);
        for (const fz of [0.25, lenX - 0.25]) {
          const [fx, fzz] = facePt('+x', box, fz, 0.22);
          S.box(fx - 0.012, y0, fzz - 0.012, 0.024, 1.0, 0.024, '#d0d4da');
          S.box(fx - 0.005, y0 + 0.72, fzz, 0.01, 0.26, 0.2, fz < 1 ? aw : '#f6f2ea');
        }
      }
      break;
    }
    case 'industrial':
    case 'warehouse': {
      S.box(box.x0, y0, box.z0, box.x1 - box.x0, H, box.z1 - box.z0, wall);
      for (let u = 0.1; u < box.x1 - box.x0; u += 0.16) faceRect(S, '+z', box, u, u + 0.02, y0, y0 + H, tone(wall, -0.1), 0.006);
      for (let u = 0.1; u < box.z1 - box.z0; u += 0.16) faceRect(S, '+x', box, u, u + 0.02, y0, y0 + H, tone(wall, -0.1), 0.006);
      // roller doors with a work lamp over each + small windows
      const dn = Math.max(1, Math.floor((box.x1 - box.x0) / 0.9));
      const stripe = SHOP_LOOK[type]?.c ?? (style === 'industrial' ? '#e2b13c' : '#3a6ea5');
      for (let i = 0; i < dn; i++) {
        const u = ((i + 0.5) / dn) * (box.x1 - box.x0);
        faceRect(S, '+z', box, u - 0.24, u + 0.24, y0, y0 + 0.5, '#8e959e', 0.014);
        for (let k = 1; k < 6; k++) faceRect(S, '+z', box, u - 0.24, u + 0.24, y0 + k * 0.083, y0 + k * 0.083 + 0.01, '#6f767f', 0.016);
        faceRect(S, '+z', box, u - 0.28, u + 0.28, y0 + 0.5, y0 + 0.54, stripe, 0.018);
        fadd(glowOn(B, 1.2), 'box', '+z', box, u, 0.05, y0 + 0.6, 0.12, 0.03, 0.07, '#fff2d0');
        pool(B, '+z', box, u, 0.45, 0.8, '#ffe2b0');
      }
      windows(B, '+x', box, y0 + H - FLOOR - 0.05, 1, r, { perTile: 1.2, sill: false, litShare: 0.4 });
      // company sign on the side
      signBoard(B, '+x', box, lenX / 2, y0 + 0.34, Math.min(lenX * 0.55, 1.2), 0.24, stripe, style === 'industrial' ? 'gear' : SHOP_LOOK[type]?.icon ?? 'crate', 0);
      if (style === 'industrial') {
        const n = Math.max(2, Math.round(box.x1 - box.x0));
        const sw = (box.x1 - box.x0) / n;
        for (let i = 0; i < n; i++) {
          const x0 = box.x0 + i * sw;
          const top = y0 + H;
          S.tri([x0, top, box.z1], [x0 + sw, top, box.z1], [x0 + sw, top + 0.3, box.z1], '#9aa1ab');
          S.tri([x0 + sw, top, box.z0], [x0, top, box.z0], [x0 + sw, top + 0.3, box.z0], '#9aa1ab');
          S.quad([x0, top, box.z1], [x0 + sw, top + 0.3, box.z1], [x0 + sw, top + 0.3, box.z0], [x0, top, box.z0], '#a3aab4');
          mark(B, r(), 0.8).quad([x0 + sw, top, box.z0], [x0 + sw, top + 0.3, box.z0], [x0 + sw, top + 0.3, box.z1], [x0 + sw, top, box.z1], '#7fb3d8');
        }
        S.flat(box.x0, box.z0, box.x1, box.z1, y0 + H + 0.001, '#8d949e');
        const cx = box.x1 - 0.35;
        const cz = box.z0 + 0.35;
        S.add('cyl12', cx, y0 + H + 0.7, cz, 0.24, 1.4, 0.24, '#b55a46');
        S.add('cyl12', cx, y0 + H + 1.25, cz, 0.25, 0.1, 0.25, '#f2f2f2');
        S.add('cyl12', cx, y0 + H + 0.85, cz, 0.25, 0.1, 0.25, '#f2f2f2');
        glowOn(B, 1.6).add('ico0', cx, y0 + H + 1.43, cz, 0.06, 0.06, 0.06, '#ff4a3a');
      } else {
        S.box(box.x0 - 0.04, y0 + H, box.z0 - 0.04, box.x1 - box.x0 + 0.08, 0.06, box.z1 - box.z0 + 0.08, '#8d949e');
        roofKit(B, box, y0 + H + 0.06, r, ['vent', 'ac', 'solar', 'vent'], '#a7aeb8');
        S.box(box.x0 + 0.1, y0, box.z1, box.x1 - box.x0 - 0.2, 0.14, 0.22, '#9b958c');
        for (let k = 0; k < 3; k++) S.box(box.x0 + 0.2 + k * 0.28, y0 + 0.14, box.z1 + 0.04, 0.22, 0.16, 0.16, k % 2 ? '#b0835a' : '#c49a6c');
      }
      break;
    }
    case 'station': {
      S.box(box.x0 + 0.2, y0, box.z0 + 0.2, box.x1 - box.x0 - 0.4, H, box.z1 - box.z0 - 0.4, wall);
      const inner = { x0: box.x0 + 0.2, z0: box.z0 + 0.2, x1: box.x1 - 0.2, z1: box.z1 - 0.2 };
      windows(B, '+z', inner, y0 + 0.05, floors, r, { perTile: 2, litShare: 1 });
      windows(B, '+x', inner, y0 + 0.05, floors, r, { perTile: 2, litShare: 1 });
      const o = 0.05;
      S.box(box.x0 - o, y0 + H + 0.08, box.z0 - o, box.x1 - box.x0 + 2 * o, 0.08, box.z1 - box.z0 + 2 * o, '#3d7fc4');
      glowOn(B, 0.9).box(box.x0 + 0.1, y0 + H + 0.07, box.z0 + 0.1, box.x1 - box.x0 - 0.2, 0.01, box.z1 - box.z0 - 0.2, '#fff1d6');
      for (const [x, z] of [[box.x0, box.z0], [box.x1 - 0.06, box.z0], [box.x0, box.z1 - 0.06], [box.x1 - 0.06, box.z1 - 0.06]]) S.box(x!, y0, z!, 0.06, H + 0.08, 0.06, '#e6e8ec');
      S.add('cyl12', (box.x0 + box.x1) / 2, y0 + H + 0.35, box.z1 - 0.1, 0.36, 0.04, 0.36, '#f4f4f6', 0, Math.PI / 2);
      glowOn(B, 1).add('cyl12', (box.x0 + box.x1) / 2, y0 + H + 0.35, box.z1 - 0.07, 0.3, 0.02, 0.3, '#fffbe8', 0, Math.PI / 2);
      B.pools?.push([(box.x0 + box.x1) / 2, (box.z0 + box.z1) / 2, Math.min(lenZ, lenX) * 0.75, '#ffd9a0']);
      break;
    }
    default: {
      // apartment, tower, office, civic, bank
      const glass = style === 'tower' || style === 'office';
      const civic = style === 'civic' || style === 'bank';
      const homes = def?.category === 'residential';
      if (glass) {
        // stone podium (lit lobby) + glass shaft with floor bands
        S.box(box.x0 - 0.04, y0, box.z0 - 0.04, lenZ + 0.08, FLOOR, lenX + 0.08, '#d8d2c6');
        mark(B, r(), 2.2);
        faceRect(B.lit, '+z', { ...box, z1: box.z1 + 0.04 }, 0.2, lenZ - 0.2, y0 + 0.05, y0 + FLOOR * 0.8, '#3d5873');
        faceRect(B.lit, '+x', { ...box, x1: box.x1 + 0.04 }, 0.2, lenX - 0.2, y0 + 0.05, y0 + FLOOR * 0.8, '#3d5873');
        const pod = { x0: box.x0 - 0.04, z0: box.z0 - 0.04, x1: box.x1 + 0.04, z1: box.z1 + 0.04 };
        canopy(B, '+z', pod, (lenZ + 0.08) / 2, y0 + FLOOR * 0.86, Math.min(1, lenZ * 0.45), 0.38, '#eef0f2');
        if (!homes) signBoard(B, '+x', pod, (lenX + 0.08) / 2, y0 + FLOOR * 0.92 + 0.06, Math.min(lenX * 0.55, 1.1), 0.2, pick(SHOP_COLORS, variant + 2), 'ring', 0);
        const tierH = style === 'tower' ? H * 0.72 : H;
        const shaft = tone(wall, -0.05);
        S.box(box.x0, y0 + FLOOR, box.z0, lenZ, tierH - FLOOR, lenX, shaft);
        const fins = !homes && r() < 0.5;
        const occ = homes ? 1.1 : 0.85;
        // the lighter panels are glass too (sky reflections), so dark ones never read as "lit" at night
        const panel = col(GLASS_DAY).clone().lerp(wall, 0.3);
        const rows = Math.round(tierH / FLOOR);
        for (const fc of ['+z', '+x'] as Face[]) {
          const len = faceLen(fc, box);
          const n = Math.max(2, Math.round(len * 3));
          for (let f = 1; f < rows; f++) {
            const yy = y0 + f * FLOOR;
            for (let i = 0; i < n; i++) {
              const key = r();
              faceRect(mark(B, key, occ), fc, box, (i / n) * len + 0.025, ((i + 1) / n) * len - 0.025, yy + 0.06, yy + FLOOR - 0.05, key < 0.5 ? '#2c4563' : panel);
            }
            // residential towers: a continuous balcony band on every other floor
            if (homes && f % 2 === 0) balcony(B, fc, box, len / 2, yy + 0.02, len - 0.1, '#eef0f2', tone(wall, 0.35), false);
          }
          if (fins && DETAIL > 0) for (let i = 1; i < n; i++) fadd(S, 'box', fc, box, (i / n) * len, 0.04, y0 + (FLOOR + tierH) / 2, 0.035, tierH - FLOOR, 0.08, tone(wall, -0.3));
        }
        let top = y0 + tierH;
        if (style === 'tower') {
          const t2 = { x0: box.x0 + 0.25, z0: box.z0 + 0.25, x1: box.x1 - 0.25, z1: box.z1 - 0.25 };
          const h2 = H * 0.28 + 0.8;
          S.box(t2.x0, top, t2.z0, t2.x1 - t2.x0, h2, t2.z1 - t2.z0, tone(wall, -0.1));
          parapet(S, box, top, '#7f8c99', 0.06, 0.04);
          roofKit(B, { x0: box.x0, z0: box.z0, x1: box.x1, z1: t2.z0 + 0.1 }, top, r, ['ac', 'ac']);
          for (let f = 0; f < Math.round(h2 / FLOOR); f++)
            for (const fc of ['+z', '+x'] as Face[]) {
              const len = faceLen(fc, t2);
              const key = r();
              faceRect(mark(B, key, occ), fc, t2, 0.04, len - 0.04, top + f * FLOOR + 0.06, top + (f + 1) * FLOOR - 0.05, key < 0.6 ? '#2c4563' : panel);
            }
          top += h2;
          S.box((t2.x0 + t2.x1) / 2 - 0.02, top, (t2.z0 + t2.z1) / 2 - 0.02, 0.04, 0.7, 0.04, '#d0d4da');
          glowOn(B, 1.6).add('ico0', (t2.x0 + t2.x1) / 2, top + 0.72, (t2.z0 + t2.z1) / 2, 0.08, 0.08, 0.08, '#ff5a5a');
          parapet(S, t2, top, '#7f8c99', 0.06, 0.04);
          roofKit(B, t2, top, r, ['access', 'ac']);
        } else {
          parapet(S, box, top, '#7f8c99');
          roofKit(B, box, top, r, r() < 0.5 ? ['access', 'ac', 'solar', 'ac', 'antenna'] : ['access', 'solar', 'solar', 'ac']);
        }
        break;
      }
      S.box(box.x0, y0, box.z0, lenZ, H, lenX, wall);
      S.box(box.x0 - 0.02, y0, box.z0 - 0.02, lenZ + 0.04, FLOOR * 0.25, lenX + 0.04, tone(wall, -0.22));
      S.box(box.x0 - 0.04, y0 + H - 0.05, box.z0 - 0.04, lenZ + 0.08, 0.07, lenX + 0.08, tone(wall, 0.35));
      parapet(S, box, y0 + H + 0.02, tone(wall, -0.18));
      if (civic) {
        for (const fc of ['+z', '+x'] as Face[]) windows(B, fc, box, y0, floors, r, { perTile: 1.4, skipGround: true, litShare: 0.35 });
        // columns + pediment + steps on the +z facade
        const len = lenZ;
        S.box(box.x0 - 0.05, y0, box.z1, len + 0.1, 0.05, 0.3, '#e9e3d8');
        S.box(box.x0 + 0.05, y0 + 0.05, box.z1, len - 0.1, 0.05, 0.2, '#e9e3d8');
        const nc = Math.max(4, Math.round(len * 2.2));
        for (let i = 0; i < nc; i++) S.add('cyl8', box.x0 + 0.12 + (i / (nc - 1)) * (len - 0.24), y0 + 0.1 + (H - 0.15) / 2, box.z1 + 0.15, 0.09, H - 0.15, 0.09, '#f4efe6');
        const pc = style === 'bank' ? '#e2c46e' : '#efe8da';
        S.box(box.x0 - 0.05, y0 + H - 0.05, box.z1 - 0.02, len + 0.1, 0.1, 0.3, pc);
        S.tri([box.x0 - 0.05, y0 + H + 0.05, box.z1 + 0.28], [box.x1 + 0.05, y0 + H + 0.05, box.z1 + 0.28], [(box.x0 + box.x1) / 2, y0 + H + 0.45, box.z1 + 0.28], pc);
        door(B, '+z', box, len / 2, y0 + 0.1, '#5a3d2b');
        // lanterns either side of the door, warm pools on the steps
        for (const s of [-1, 1]) {
          fadd(S, 'box', '+z', box, len / 2 + s * 0.3, 0.03, y0 + 0.36, 0.05, 0.12, 0.05, DARK);
          fadd(glowOn(B, 1.3), 'box', '+z', box, len / 2 + s * 0.3, 0.035, y0 + 0.37, 0.035, 0.08, 0.045, '#ffe2a8');
        }
        pool(B, '+z', box, len / 2, 0.5, 1.1, '#ffd08a');
        if (style === 'civic') {
          const cx = (box.x0 + box.x1) / 2;
          const cz = (box.z0 + box.z1) / 2;
          S.add('cyl12', cx, y0 + H + 0.15, cz, 0.7, 0.3, 0.7, tone(wall, 0.2));
          S.add('cap', cx, y0 + H + 0.3, cz, 0.7, 0.55, 0.7, '#5a8fb8');
          S.box(cx - 0.01, y0 + H + 0.55, cz - 0.01, 0.02, 0.6, 0.02, '#666');
          S.box(cx + 0.01, y0 + H + 0.95, cz - 0.005, 0.25, 0.15, 0.01, '#3a8fe0');
        } else {
          glowOn(B, 0.45).box(box.x0 + 0.2, y0 + H + 0.06, box.z1 - 0.1, len - 0.4, 0.14, 0.05, '#e2bf55');
          roofKit(B, box, y0 + H + 0.02, r, ['ac', 'ac']);
        }
        break;
      }
      // apartments: window rhythm, balconies, entrance canopy, optional shops on the ground floor, rooftop
      const rhythm = r();
      const wo: WinOpts = rhythm < 0.4 ? { perTile: 1.8 } : rhythm < 0.75 ? { perTile: 1.2, pair: true, w: 0.3 } : { perTile: 1.5, h: FLOOR * 0.6, w: 0.2 };
      const mixed = floors >= 3 && r() < 0.55;
      const balc = r();
      const balcCol = (i: number, n: number) => (balc < 0.35 ? i % 2 === variant % 2 : balc < 0.7 ? i === 0 || i === n - 1 : false);
      const du = lenZ / 2;
      const rail = r() < 0.5 ? '#f1ede6' : tone(wall, -0.35);
      for (const fc of ['+z', '+x'] as Face[]) {
        const len = faceLen(fc, box);
        const n = Math.max(1, Math.round(len * (wo.perTile ?? 1.6)));
        const shopFloor = fc === '+x' && mixed;
        const cols = windows(B, fc, box, y0, floors, r, {
          ...wo,
          skipGround: shopFloor,
          skip: (f, u) => fc === '+z' && f === 0 && Math.abs(u - du) < 0.36,
          tall: (f, i) => f > 0 && balcCol(i, n),
        });
        for (let f = 1; f < floors; f++) for (let i = 0; i < n; i++) if (balcCol(i, n)) balcony(B, fc, box, cols[i]!, y0 + f * FLOOR + 0.02, Math.min(0.42, len / n - 0.06), '#e8e4dc', rail, r() < 0.3);
        if (shopFloor) {
          const sc = pick(SHOP_COLORS, variant + bz);
          const ic = pick(MIXED_ICONS, variant + bx);
          mark(B, r(), 1.6);
          faceRect(B.lit, fc, box, 0.14, len - 0.14, y0 + FLOOR * 0.25, y0 + FLOOR * 0.82, '#3d5873', 0.026);
          for (let i = 0; i <= 3; i++) faceRect(S, fc, box, 0.14 + (i / 3) * (len - 0.28) - 0.015, 0.14 + (i / 3) * (len - 0.28) + 0.015, y0 + FLOOR * 0.25, y0 + FLOOR * 0.82, DARK, 0.03);
          awning(B, fc, box, 0.1, len - 0.1, y0 + FLOOR * 0.92, sc, 0.26);
          signBoard(B, fc, box, len / 2, y0 + FLOOR * 1.12, Math.min(len * 0.5, 0.9), 0.13, sc, ic, 0);
          pool(B, fc, box, len / 2, 0.6, Math.min(1.3, 0.4 + len * 0.3), '#ffc27a');
        }
      }
      // entrance: glass door (stairwell light mostly on), canopy with a downlight, house number
      mark(B, r(), 2.5);
      faceRect(B.lit, '+z', box, du - 0.16, du + 0.16, y0 + 0.02, y0 + FLOOR * 0.75, '#4b6c8c', 0.03);
      faceRect(S, '+z', box, du - 0.012, du + 0.012, y0 + 0.02, y0 + FLOOR * 0.75, DARK, 0.034);
      canopy(B, '+z', box, du, y0 + FLOOR * 0.86, 0.56, 0.3, tone(wall, -0.32));
      if (DETAIL > 0) fadd(glowOn(B, 0.8), 'box', '+z', box, du + 0.25, 0.015, y0 + FLOOR * 0.6, 0.08, 0.06, 0.01, '#dfe9ff');
      roofKit(B, box, y0 + H + 0.02, r, r() < 0.6 ? ['tank', 'access', 'ac', 'ac', 'antenna'] : ['access', 'ac', 'tank', 'solar']);
    }
  }
  mark(B, 0, -1);
  return buildingHeight(type, level, false);
}

// ---------------- vehicles ----------------
const CAR_COLORS = ['#e04848', '#f5c542', '#3a7be0', '#f4f4f6', '#2a2f38', '#3ac0a0', '#ff8a3d', '#8c5cf0'];

/** Car / bus models along +x, centred at origin, wheels on y=0. Returns [solid, lights]. */
export function vehicle(kind: 'car' | 'bus' | 'van', colorIdx: number): [THREE.BufferGeometry, THREE.BufferGeometry] {
  const S = new Builder();
  const L = new Builder();
  const body = col(CAR_COLORS[colorIdx % CAR_COLORS.length]!);
  const glass = '#2b3d52';
  const wheel = (x: number, z: number, r = 0.075) => {
    S.add('cyl8', x, r, z, r * 2, 0.06, r * 2, '#1d2027', 0, Math.PI / 2);
    S.add('cyl8', x, r, z + (z > 0 ? 0.031 : -0.031), r * 1.1, 0.005, r * 1.1, '#9aa1ab', 0, Math.PI / 2);
  };
  if (kind === 'bus') {
    const len = 1.5;
    S.box(-len / 2, 0.06, -0.2, len, 0.42, 0.4, '#f5c542');
    S.box(-len / 2, 0.06, -0.205, len, 0.08, 0.41, '#2a2f38');
    S.box(-len / 2 + 0.05, 0.26, -0.208, len - 0.18, 0.15, 0.416, glass);
    S.box(len / 2 - 0.1, 0.22, -0.18, 0.105, 0.2, 0.36, glass);
    S.box(-len / 2 + 0.02, 0.48, -0.18, len - 0.04, 0.04, 0.36, '#e8e4dc');
    for (const x of [-0.5, 0.45]) for (const z of [-0.18, 0.18]) wheel(x, z, 0.08);
    L.box(len / 2 - 0.01, 0.12, -0.17, 0.02, 0.05, 0.07, '#fff6d8');
    L.box(len / 2 - 0.01, 0.12, 0.1, 0.02, 0.05, 0.07, '#fff6d8');
    L.box(-len / 2 - 0.01, 0.12, -0.17, 0.02, 0.05, 0.06, '#ff3a26');
    L.box(-len / 2 - 0.01, 0.12, 0.11, 0.02, 0.05, 0.06, '#ff3a26');
  } else {
    const len = kind === 'van' ? 0.72 : 0.68;
    S.box(-len / 2, 0.06, -0.17, len, 0.15, 0.34, body);
    if (kind === 'van') {
      S.box(-len / 2, 0.21, -0.165, len * 0.78, 0.17, 0.33, body);
      S.box(-len / 2 + len * 0.78 - 0.06, 0.24, -0.16, 0.08, 0.12, 0.32, glass);
    } else {
      S.add('box', -0.04, 0.27, 0, 0.36, 0.13, 0.3, glass);
      S.add('box', -0.04, 0.335, 0, 0.3, 0.02, 0.28, body);
    }
    S.box(len / 2 - 0.02, 0.09, -0.15, 0.03, 0.05, 0.3, '#2a2f38');
    L.box(-len / 2 - 0.01, 0.12, -0.15, 0.02, 0.04, 0.07, '#ff3a26');
    L.box(-len / 2 - 0.01, 0.12, 0.08, 0.02, 0.04, 0.07, '#ff3a26');
    for (const x of [-len / 2 + 0.13, len / 2 - 0.13]) for (const z of [-0.16, 0.16]) wheel(x, z);
    L.box(len / 2 - 0.005, 0.15, -0.14, 0.02, 0.04, 0.07, '#fff6d8');
    L.box(len / 2 - 0.005, 0.15, 0.07, 0.02, 0.04, 0.07, '#fff6d8');
  }
  return [S.geometry()!, L.geometry()!];
}
