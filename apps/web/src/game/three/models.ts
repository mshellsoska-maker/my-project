/** Procedural low-poly models: buildings by style, trees and street props, vehicles. */
import type * as THREE from 'three';
import { getBuilding } from '@parallel/shared';
import { Builder, col, faceLen, faceRect, rng, tone, type Face } from './geo';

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

/** One bucket per material: solid (lit by sun), lit (windows/lamps that glow at night), glass, water. */
export interface Batch {
  solid: Builder;
  lit: Builder;
  glass: Builder;
  water: Builder;
}
export const newBatch = (): Batch => ({ solid: new Builder(), lit: new Builder(), glass: new Builder(), water: new Builder() });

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

/** Window grid on one face. Lit windows go to the glowing batch with a share chosen per building. */
function windows(B: Batch, face: Face, box: Box, y0: number, floors: number, r: () => number, o: { perTile?: number; w?: number; h?: number; sill?: boolean; skipGround?: boolean; litShare?: number; glass?: string } = {}) {
  const len = faceLen(face, box);
  const per = o.perTile ?? 1.6;
  const n = Math.max(1, Math.round(len * per));
  const ww = o.w ?? Math.min(0.24, (len / n) * 0.55);
  const wh = o.h ?? FLOOR * 0.5;
  const lit = o.litShare ?? 0.55;
  for (let f = o.skipGround ? 1 : 0; f < floors; f++) {
    const v0 = y0 + f * FLOOR + FLOOR * 0.28;
    for (let i = 0; i < n; i++) {
      const uc = ((i + 0.5) / n) * len;
      const on = r() < lit;
      faceRect(on ? B.lit : B.solid, face, box, uc - ww / 2, uc + ww / 2, v0, v0 + wh, on ? GLASS_DARK : (o.glass ?? GLASS_DAY));
      if (o.sill !== false) faceRect(B.solid, face, box, uc - ww / 2 - 0.025, uc + ww / 2 + 0.025, v0 - 0.035, v0, FRAME, 0.022);
    }
  }
}

function door(B: Batch, face: Face, box: Box, u: number, y0: number, color = '#6b4a35') {
  faceRect(B.solid, face, box, u - 0.11, u + 0.11, y0, y0 + FLOOR * 0.72, color, 0.016);
  faceRect(B.solid, face, box, u - 0.14, u + 0.14, y0 + FLOOR * 0.72, y0 + FLOOR * 0.8, FRAME, 0.02);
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

function roofStuff(b: Builder, box: Box, y: number, r: () => number, n = 2) {
  for (let k = 0; k < n; k++) {
    const w = 0.18 + r() * 0.12;
    const x = box.x0 + 0.15 + r() * (box.x1 - box.x0 - 0.3 - w);
    const z = box.z0 + 0.15 + r() * (box.z1 - box.z0 - 0.3 - w);
    b.box(x, y, z, w, 0.12, w * 0.8, '#c3c8cf');
    b.box(x + 0.03, y + 0.12, z + 0.03, w - 0.06, 0.015, w * 0.8 - 0.06, '#8e959e');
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
  B.lit.add('box', x + ax, y + 0.855, z + az, 0.1, 0.025, 0.1, '#fff4d6');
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
 * Faces toward +x/+z are the ones the camera sees, so doors and shopfronts go there.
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
      fountainModel(B, (box.x0 + box.x1) / 2, (box.z0 + box.z1) / 2, y0, Math.min(w, d) * 0.38);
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
      windows(B, '+z', box, y0 + 0.05, floors, r, { perTile: 1.3, litShare: 0.6 });
      windows(B, '+x', box, y0 + 0.05, floors, r, { perTile: 1.3, litShare: 0.6 });
      windows(B, '-z', box, y0 + 0.05, floors, r, { perTile: 1.3 });
      windows(B, '-x', box, y0 + 0.05, floors, r, { perTile: 1.3 });
      if (style === 'farm') {
        faceRect(S, '+z', box, (box.x1 - box.x0) / 2 - 0.25, (box.x1 - box.x0) / 2 + 0.25, y0 + 0.08, y0 + 0.55, '#f1ede6', 0.014);
        faceRect(S, '+z', box, (box.x1 - box.x0) / 2 - 0.21, (box.x1 - box.x0) / 2 + 0.21, y0 + 0.08, y0 + 0.5, '#7c3328', 0.018);
        S.add('cyl12', box.x1 + 0.05, y0 + 0.8, box.z0 + 0.3, 0.45, 1.6, 0.45, '#cfd4da');
        S.add('cap', box.x1 + 0.05, y0 + 1.6, box.z0 + 0.3, 0.47, 0.4, 0.47, '#8e959e');
      } else {
        const u = (box.x1 - box.x0) * 0.3;
        door(B, '+z', box, u, y0 + 0.08);
        S.box(box.x0 + u - 0.2, y0, box.z1, 0.4, 0.06, 0.18, '#b0aaa0');
        // chimney
        S.box(box.x0 + (box.x1 - box.x0) * 0.7, y0 + H + 0.1, box.z0 + 0.2, 0.14, 0.5, 0.14, '#8a5a44');
        // little front garden
        tree(S, box.x1 + 0.02, box.z1 + 0.02, y0, 'bush', variant, 0.7);
      }
      break;
    }
    case 'greenhouse': {
      S.box(box.x0, y0, box.z0, box.x1 - box.x0, 0.12, box.z1 - box.z0, '#d9d4c7');
      for (let k = 0; k < 3; k++) {
        const z = box.z0 + 0.25 + k * ((box.z1 - box.z0 - 0.5) / 2);
        S.box(box.x0 + 0.15, y0 + 0.12, z - 0.06, box.x1 - box.x0 - 0.3, 0.06, 0.12, '#6a4f3a');
        for (let x = box.x0 + 0.25; x < box.x1 - 0.2; x += 0.22) S.add('ico0', x, y0 + 0.24, z, 0.14, 0.14, 0.14, '#4caf50', x);
      }
      B.glass.box(box.x0, y0 + 0.12, box.z0, box.x1 - box.x0, H * 0.8, box.z1 - box.z0, '#cdf3ea');
      gable(B.glass, box, y0 + 0.12 + H * 0.8, 0.45, '#e2fbf4', '#cdf3ea');
      break;
    }
    case 'shop':
    case 'cafe':
    case 'market': {
      S.box(box.x0, y0, box.z0, box.x1 - box.x0, H, box.z1 - box.z0, wall);
      S.box(box.x0 - 0.02, y0 + H - 0.06, box.z0 - 0.02, box.x1 - box.x0 + 0.04, 0.08, box.z1 - box.z0 + 0.04, tone(wall, -0.25));
      parapet(S, box, y0 + H, tone(wall, -0.15));
      roofStuff(S, box, y0 + H, r, 1 + Math.floor(r() * 2));
      // shopfronts on both visible faces
      for (const f of ['+z', '+x'] as Face[]) {
        const len = faceLen(f, box);
        faceRect(B.lit, f, box, 0.12, len - 0.12, y0 + 0.06, y0 + FLOOR * 0.82, '#3d5873', 0.012);
        for (let u = 0.12; u <= len - 0.1; u += (len - 0.24) / Math.max(1, Math.round(len * 1.5))) faceRect(S, f, box, u - 0.015, u + 0.015, y0 + 0.06, y0 + FLOOR * 0.82, '#2a2f38', 0.02);
      }
      if (floors > 1) {
        windows(B, '+z', box, y0 + 0.05, floors, r, { skipGround: true });
        windows(B, '+x', box, y0 + 0.05, floors, r, { skipGround: true });
      }
      // awnings with stripes
      const aw = ['#e04848', '#2f9b5c', '#2f7fd0', '#f08a24', '#8c5cf0'][variant % 5]!;
      const ay = y0 + FLOOR * 0.92;
      const n = Math.max(3, Math.round((box.x1 - box.x0) * 4));
      const sl = (box.x1 - box.x0 - 0.1) / n;
      for (let i = 0; i < n; i++) S.add('box', box.x0 + 0.05 + sl * (i + 0.5), ay, box.z1 + 0.13, sl, 0.03, 0.3, i % 2 ? '#f6f2ea' : aw, 0, -0.45);
      const m = Math.max(3, Math.round((box.z1 - box.z0) * 4));
      const sm = (box.z1 - box.z0 - 0.1) / m;
      for (let i = 0; i < m; i++) S.add('box', box.x1 + 0.13, ay, box.z0 + 0.05 + sm * (i + 0.5), 0.3, 0.03, sm, i % 2 ? '#f6f2ea' : aw, 0, 0, 0.45);
      // glowing sign
      B.lit.box(box.x0 + (box.x1 - box.x0) * 0.25, y0 + H + 0.08, box.z1 - 0.06, (box.x1 - box.x0) * 0.5, 0.16, 0.05, '#ffffff');
      S.box(box.x0 + (box.x1 - box.x0) * 0.25 - 0.02, y0 + H + 0.06, box.z1 - 0.08, (box.x1 - box.x0) * 0.5 + 0.04, 0.2, 0.03, aw);
      if (style === 'cafe') {
        for (let k = 0; k < 2; k++) {
          const tx = box.x0 + 0.35 + k * 0.6;
          const tz = box.z1 + 0.42;
          S.add('cyl6', tx, y0 + 0.12, tz, 0.03, 0.24, 0.03, '#3a3f4a');
          S.add('cyl8', tx, y0 + 0.25, tz, 0.22, 0.02, 0.22, '#f4f4f6');
          S.add('cyl6', tx, y0 + 0.4, tz, 0.02, 0.32, 0.02, '#3a3f4a');
          S.add('cone8', tx, y0 + 0.6, tz, 0.5, 0.14, 0.5, k ? aw : '#f6f2ea');
        }
      }
      break;
    }
    case 'industrial':
    case 'warehouse': {
      S.box(box.x0, y0, box.z0, box.x1 - box.x0, H, box.z1 - box.z0, wall);
      for (let u = 0.1; u < box.x1 - box.x0; u += 0.16) faceRect(S, '+z', box, u, u + 0.02, y0, y0 + H, tone(wall, -0.1), 0.006);
      for (let u = 0.1; u < box.z1 - box.z0; u += 0.16) faceRect(S, '+x', box, u, u + 0.02, y0, y0 + H, tone(wall, -0.1), 0.006);
      // roller doors + small windows
      const dn = Math.max(1, Math.floor((box.x1 - box.x0) / 0.9));
      for (let i = 0; i < dn; i++) {
        const u = ((i + 0.5) / dn) * (box.x1 - box.x0);
        faceRect(S, '+z', box, u - 0.24, u + 0.24, y0, y0 + 0.5, '#8e959e', 0.014);
        for (let k = 1; k < 6; k++) faceRect(S, '+z', box, u - 0.24, u + 0.24, y0 + k * 0.083, y0 + k * 0.083 + 0.01, '#6f767f', 0.016);
      }
      windows(B, '+x', box, y0 + H - FLOOR - 0.05, 1, r, { perTile: 1.2, sill: false, litShare: 0.4 });
      if (style === 'industrial') {
        const n = Math.max(2, Math.round(box.x1 - box.x0));
        const sw = (box.x1 - box.x0) / n;
        for (let i = 0; i < n; i++) {
          const x0 = box.x0 + i * sw;
          const top = y0 + H;
          S.tri([x0, top, box.z1], [x0 + sw, top, box.z1], [x0 + sw, top + 0.3, box.z1], '#9aa1ab');
          S.tri([x0 + sw, top, box.z0], [x0, top, box.z0], [x0 + sw, top + 0.3, box.z0], '#9aa1ab');
          S.quad([x0, top, box.z1], [x0 + sw, top + 0.3, box.z1], [x0 + sw, top + 0.3, box.z0], [x0, top, box.z0], '#a3aab4');
          B.lit.quad([x0 + sw, top, box.z0], [x0 + sw, top + 0.3, box.z0], [x0 + sw, top + 0.3, box.z1], [x0 + sw, top, box.z1], '#7fb3d8');
        }
        S.flat(box.x0, box.z0, box.x1, box.z1, y0 + H + 0.001, '#8d949e');
        const cx = box.x1 - 0.35;
        const cz = box.z0 + 0.35;
        S.add('cyl12', cx, y0 + H + 0.7, cz, 0.24, 1.4, 0.24, '#b55a46');
        S.add('cyl12', cx, y0 + H + 1.25, cz, 0.25, 0.1, 0.25, '#f2f2f2');
        S.add('cyl12', cx, y0 + H + 0.85, cz, 0.25, 0.1, 0.25, '#f2f2f2');
      } else {
        S.box(box.x0 - 0.04, y0 + H, box.z0 - 0.04, box.x1 - box.x0 + 0.08, 0.06, box.z1 - box.z0 + 0.08, '#8d949e');
        roofStuff(S, box, y0 + H + 0.06, r, 2);
        S.box(box.x0 + 0.1, y0, box.z1, box.x1 - box.x0 - 0.2, 0.14, 0.22, '#9b958c');
        for (let k = 0; k < 3; k++) S.box(box.x0 + 0.2 + k * 0.28, y0 + 0.14, box.z1 + 0.04, 0.22, 0.16, 0.16, k % 2 ? '#b0835a' : '#c49a6c');
      }
      break;
    }
    case 'station': {
      S.box(box.x0 + 0.2, y0, box.z0 + 0.2, box.x1 - box.x0 - 0.4, H, box.z1 - box.z0 - 0.4, wall);
      const inner = { x0: box.x0 + 0.2, z0: box.z0 + 0.2, x1: box.x1 - 0.2, z1: box.z1 - 0.2 };
      windows(B, '+z', inner, y0 + 0.05, floors, r, { perTile: 2, litShare: 0.8 });
      windows(B, '+x', inner, y0 + 0.05, floors, r, { perTile: 2, litShare: 0.8 });
      const o = 0.05;
      S.box(box.x0 - o, y0 + H + 0.08, box.z0 - o, box.x1 - box.x0 + 2 * o, 0.08, box.z1 - box.z0 + 2 * o, '#3d7fc4');
      for (const [x, z] of [[box.x0, box.z0], [box.x1 - 0.06, box.z0], [box.x0, box.z1 - 0.06], [box.x1 - 0.06, box.z1 - 0.06]]) S.box(x!, y0, z!, 0.06, H + 0.08, 0.06, '#e6e8ec');
      S.add('cyl12', (box.x0 + box.x1) / 2, y0 + H + 0.35, box.z1 - 0.1, 0.36, 0.04, 0.36, '#f4f4f6', 0, Math.PI / 2);
      B.lit.add('cyl12', (box.x0 + box.x1) / 2, y0 + H + 0.35, box.z1 - 0.07, 0.3, 0.02, 0.3, '#fffbe8', 0, Math.PI / 2);
      break;
    }
    default: {
      // apartment, tower, office, civic, bank
      const glass = style === 'tower' || style === 'office';
      const civic = style === 'civic' || style === 'bank';
      if (glass) {
        // stone podium + glass shaft with floor bands
        S.box(box.x0 - 0.04, y0, box.z0 - 0.04, box.x1 - box.x0 + 0.08, FLOOR, box.z1 - box.z0 + 0.08, '#d8d2c6');
        faceRect(B.lit, '+z', { ...box, z1: box.z1 + 0.04 }, 0.2, box.x1 - box.x0 - 0.2, y0 + 0.05, y0 + FLOOR * 0.8, '#3d5873');
        faceRect(B.lit, '+x', { ...box, x1: box.x1 + 0.04 }, 0.2, box.z1 - box.z0 - 0.2, y0 + 0.05, y0 + FLOOR * 0.8, '#3d5873');
        const tierH = style === 'tower' ? H * 0.72 : H;
        S.box(box.x0, y0 + FLOOR, box.z0, box.x1 - box.x0, tierH - FLOOR, box.z1 - box.z0, tone(wall, -0.05));
        for (let f = 1; f < Math.round(tierH / FLOOR); f++) {
          const yy = y0 + f * FLOOR;
          for (const fc of ['+z', '+x', '-z', '-x'] as Face[]) {
            const len = faceLen(fc, box);
            const n = Math.max(2, Math.round(len * 3));
            for (let i = 0; i < n; i++) {
              const on = r() < 0.5;
              faceRect(on ? B.lit : S, fc, box, (i / n) * len + 0.025, ((i + 1) / n) * len - 0.025, yy + 0.06, yy + FLOOR - 0.05, on ? '#2c4563' : tone(wall, 0.25));
            }
          }
        }
        let top = y0 + tierH;
        if (style === 'tower') {
          const t2 = { x0: box.x0 + 0.25, z0: box.z0 + 0.25, x1: box.x1 - 0.25, z1: box.z1 - 0.25 };
          const h2 = H * 0.28 + 0.8;
          S.box(t2.x0, top, t2.z0, t2.x1 - t2.x0, h2, t2.z1 - t2.z0, tone(wall, -0.1));
          for (let f = 0; f < Math.round(h2 / FLOOR); f++)
            for (const fc of ['+z', '+x'] as Face[]) {
              const len = faceLen(fc, t2);
              const on = r() < 0.6;
              faceRect(on ? B.lit : S, fc, t2, 0.04, len - 0.04, top + f * FLOOR + 0.06, top + (f + 1) * FLOOR - 0.05, on ? '#2c4563' : tone(wall, 0.25));
            }
          top += h2;
          S.box((t2.x0 + t2.x1) / 2 - 0.02, top, (t2.z0 + t2.z1) / 2 - 0.02, 0.04, 0.7, 0.04, '#d0d4da');
          B.lit.add('ico0', (t2.x0 + t2.x1) / 2, top + 0.72, (t2.z0 + t2.z1) / 2, 0.08, 0.08, 0.08, '#ff5a5a');
          parapet(S, t2, top, '#7f8c99', 0.06, 0.04);
        } else {
          parapet(S, box, top, '#7f8c99');
          roofStuff(S, box, top, r, 2);
        }
        break;
      }
      S.box(box.x0, y0, box.z0, box.x1 - box.x0, H, box.z1 - box.z0, wall);
      S.box(box.x0 - 0.02, y0, box.z0 - 0.02, box.x1 - box.x0 + 0.04, FLOOR * 0.25, box.z1 - box.z0 + 0.04, tone(wall, -0.22));
      S.box(box.x0 - 0.04, y0 + H - 0.05, box.z0 - 0.04, box.x1 - box.x0 + 0.08, 0.07, box.z1 - box.z0 + 0.08, tone(wall, 0.35));
      parapet(S, box, y0 + H + 0.02, tone(wall, -0.18));
      const perTile = civic ? 1.4 : 1.8;
      for (const fc of ['+z', '+x', '-z', '-x'] as Face[]) windows(B, fc, box, y0, floors, r, { perTile, skipGround: fc === '+z' || civic, litShare: civic ? 0.35 : 0.55 });
      if (!civic) {
        // ground floor of the facade: entrance + shop windows
        const u = (box.x1 - box.x0) / 2;
        faceRect(B.lit, '+z', box, u - 0.16, u + 0.16, y0 + 0.02, y0 + FLOOR * 0.75, '#3d5873', 0.014);
        S.add('box', box.x0 + u, y0 + FLOOR * 0.85, box.z1 + 0.12, 0.5, 0.04, 0.26, tone(wall, -0.3), 0, -0.15);
        // balconies on the side
        for (let f = 1; f < floors; f++) S.box(box.x1, y0 + f * FLOOR + 0.04, box.z0 + 0.25, 0.14, 0.03, Math.min(0.6, box.z1 - box.z0 - 0.5), '#e8e4dc');
        roofStuff(S, box, y0 + H, r, 2 + Math.floor(r() * 2));
        S.add('cyl8', box.x0 + 0.35, y0 + H + 0.22, box.z0 + 0.35, 0.28, 0.32, 0.28, '#9b6b4a');
        S.add('cone8', box.x0 + 0.35, y0 + H + 0.44, box.z0 + 0.35, 0.3, 0.12, 0.3, '#7a5236');
      } else {
        // columns + pediment + steps on the +z facade
        const len = box.x1 - box.x0;
        S.box(box.x0 - 0.05, y0, box.z1, len + 0.1, 0.05, 0.3, '#e9e3d8');
        S.box(box.x0 + 0.05, y0 + 0.05, box.z1, len - 0.1, 0.05, 0.2, '#e9e3d8');
        const nc = Math.max(4, Math.round(len * 2.2));
        for (let i = 0; i < nc; i++) S.add('cyl8', box.x0 + 0.12 + (i / (nc - 1)) * (len - 0.24), y0 + 0.1 + (H - 0.15) / 2, box.z1 + 0.15, 0.09, H - 0.15, 0.09, '#f4efe6');
        const pc = style === 'bank' ? '#e2c46e' : '#efe8da';
        S.box(box.x0 - 0.05, y0 + H - 0.05, box.z1 - 0.02, len + 0.1, 0.1, 0.3, pc);
        S.tri([box.x0 - 0.05, y0 + H + 0.05, box.z1 + 0.28], [box.x1 + 0.05, y0 + H + 0.05, box.z1 + 0.28], [(box.x0 + box.x1) / 2, y0 + H + 0.45, box.z1 + 0.28], pc);
        door(B, '+z', box, len / 2, y0 + 0.1, '#5a3d2b');
        if (style === 'civic') {
          const cx = (box.x0 + box.x1) / 2;
          const cz = (box.z0 + box.z1) / 2;
          S.add('cyl12', cx, y0 + H + 0.15, cz, 0.7, 0.3, 0.7, tone(wall, 0.2));
          S.add('cap', cx, y0 + H + 0.3, cz, 0.7, 0.55, 0.7, '#5a8fb8');
          S.box(cx - 0.01, y0 + H + 0.55, cz - 0.01, 0.02, 0.6, 0.02, '#666');
          S.box(cx + 0.01, y0 + H + 0.95, cz - 0.005, 0.25, 0.15, 0.01, '#3a8fe0');
        } else {
          S.box(box.x0 + 0.2, y0 + H + 0.06, box.z1 - 0.1, len - 0.4, 0.14, 0.05, '#c9a54a');
        }
      }
    }
  }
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
    S.box(-len / 2 - 0.01, 0.12, -0.15, 0.02, 0.04, 0.07, '#c0392b');
    S.box(-len / 2 - 0.01, 0.12, 0.08, 0.02, 0.04, 0.07, '#c0392b');
    for (const x of [-len / 2 + 0.13, len / 2 - 0.13]) for (const z of [-0.16, 0.16]) wheel(x, z);
    L.box(len / 2 - 0.005, 0.15, -0.14, 0.02, 0.04, 0.07, '#fff6d8');
    L.box(len / 2 - 0.005, 0.15, 0.07, 0.02, 0.04, 0.07, '#fff6d8');
  }
  return [S.geometry()!, L.geometry()!];
}
