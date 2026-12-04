/**
 * Streets: paved sidewalks with curbs, road markings (stop lines, bike lanes, parking and bus bays), street
 * furniture (traffic signals, hydrants, bins, bus shelters, benches, newspaper boxes, bike racks, parked cars)
 * and the global traffic-signal clock that ambient traffic obeys.
 *
 * Everything static is baked into the chunk's existing batches (no extra draw calls). The only extra mesh per
 * chunk is the signal lenses, drawn with one shared shader whose two uniforms switch red/yellow/green.
 */
import * as THREE from 'three';
import { GRID_PERIOD } from '@parallel/shared';
import { BUS_STOP_AT, hasBusStop, roadLane, type StreetKind } from '@parallel/world-generator';
import { Builder, col, tone, type Template } from './geo';
import { SNOW, type Batch, type Season } from './models';

const mod = (a: number, n: number) => ((a % n) + n) % n;

// ---------------------------------------------------------------- traffic signals (global clock)
/** Signal states: 0 red, 1 yellow, 2 green. */
export const RED = 0;
export const YELLOW = 1;
export const GREEN = 2;
const GREEN_S = 10;
const YELLOW_S = 2.5;
const ALL_RED_S = 0.8;
const HALF = GREEN_S + YELLOW_S + ALL_RED_S;
/** Current state for traffic moving along X and along Y. Updated once per frame by `updateSignals`. */
export const signals = { x: GREEN, y: RED };

let sigMat: THREE.ShaderMaterial | null = null;
/** One material for all signal lenses: vertex colour r = axis (0 x, 1 y), g = slot (0 red, .5 yellow, 1 green). */
export function signalMaterial(): THREE.ShaderMaterial {
  if (sigMat) return sigMat;
  sigMat = new THREE.ShaderMaterial({
    fog: true,
    side: THREE.DoubleSide,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { sx: { value: GREEN }, sy: { value: RED } }]),
    vertexShader: /* glsl */ `
      attribute vec3 color;
      varying vec3 vC;
      #include <fog_pars_vertex>
      void main() {
        vC = color;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      uniform float sx;
      uniform float sy;
      varying vec3 vC;
      #include <fog_pars_fragment>
      void main() {
        float slot = floor(vC.g * 2.0 + 0.5);
        float state = 2.0 - (vC.r > 0.5 ? sy : sx);
        vec3 c = slot < 0.5 ? vec3(1.0, 0.16, 0.1) : slot < 1.5 ? vec3(1.0, 0.72, 0.08) : vec3(0.15, 1.0, 0.42);
        float on = step(abs(slot - state), 0.1);
        gl_FragColor = vec4(mix(c * 0.16 + 0.03, c * 1.25, on), 1.0);
        #include <fog_fragment>
        #include <colorspace_fragment>
      }`,
  });
  return sigMat;
}

/** Advance the global signal cycle (X green → yellow → all red → Y green → …). Allocation-free. */
export function updateSignals(nowMs: number) {
  const t = mod(nowMs / 1000, HALF * 2);
  const phase = t < HALF ? t : t - HALF;
  const active = phase < GREEN_S ? GREEN : phase < GREEN_S + YELLOW_S ? YELLOW : RED;
  signals.x = t < HALF ? active : RED;
  signals.y = t < HALF ? RED : active;
  if (sigMat) {
    sigMat.uniforms.sx!.value = signals.x;
    sigMat.uniforms.sy!.value = signals.y;
  }
}

/**
 * Distance from a vehicle's front to the next stop line ahead on its axis, or Infinity when the next junction
 * lies outside [base, base + span). Stop lines sit just before the crosswalks: at offset 0 for traffic in +dir
 * and offset 4 for traffic in −dir (crosswalks are at offsets 0 and 3, the junction at 1–2).
 */
export function stopLineAhead(front: number, dir: number, base: number, span: number): number {
  if (dir > 0) {
    const sl = Math.ceil(front / GRID_PERIOD) * GRID_PERIOD;
    return sl >= base && sl < base + span ? sl - front : Infinity;
  }
  const sl = Math.floor((front - 4) / GRID_PERIOD) * GRID_PERIOD + 4;
  return sl >= base && sl < base + span ? front - sl : Infinity;
}

/** Is this along-road position (walkers) right before a crosswalk they should not enter now? */
export function beforeCrosswalk(p: number, dir: number): boolean {
  const m = mod(p, GRID_PERIOD);
  return dir > 0 ? m > 0.5 && m < 0.98 : m > 3.02 && m < 3.5;
}

// ---------------------------------------------------------------- ground: sidewalks and road markings
const PAVER = '#c3bcb0';
const JOINT = '#9f988d';
const CURB = '#e2e4e7';
const CURB_SIDE = '#a9adb3';
const CURB_W = 0.09;
const CURB_UP = 0.012;
const LEAF = ['#d9822b', '#c9612a', '#e8b23a'];

/** Road neighbour bits for a sidewalk tile. */
export const ROAD_PX = 1;
export const ROAD_NX = 2;
export const ROAD_PZ = 4;
export const ROAD_NZ = 8;

/**
 * A sidewalk tile: joints, four pavers with subtle tone changes, and a raised granite curb on every side that
 * faces a road (it also forms the step down to the road). Warm stone stays distinct from snow and grass.
 */
export function sidewalkTile(g: Builder, x: number, z: number, h: number, roads: number, season: Season, hv: number) {
  let x0 = x;
  let x1 = x + 1;
  let z0 = z;
  let z1 = z + 1;
  if (roads & ROAD_NX) x0 += CURB_W;
  if (roads & ROAD_PX) x1 -= CURB_W;
  if (roads & ROAD_NZ) z0 += CURB_W;
  if (roads & ROAD_PZ) z1 -= CURB_W;
  const base = col(season === 'winter' ? '#bdb8b0' : PAVER);
  g.flat(x0, z0, x1, z1, h, JOINT);
  // two pavers per tile, split across the walking direction
  const gap = 0.022;
  const splitX = !(roads & (ROAD_PX | ROAD_NX)) || (roads & (ROAD_PZ | ROAD_NZ)) !== 0;
  for (let k = 0; k < 2; k++) {
    const r = (hv >>> (k * 4)) & 15;
    let c = tone(base, (r / 15 - 0.5) * 0.08);
    if (season === 'autumn' && r === 3) c = col(LEAF[(hv >>> 20) % 3]!);
    if (splitX) {
      const mx = (x0 + x1) / 2;
      g.flat(k ? mx + gap / 2 : x0 + gap / 2, z0 + gap / 2, k ? x1 - gap / 2 : mx - gap / 2, z1 - gap / 2, h + 0.003, c);
    } else {
      const mz = (z0 + z1) / 2;
      g.flat(x0 + gap / 2, k ? mz + gap / 2 : z0 + gap / 2, x1 - gap / 2, k ? z1 - gap / 2 : mz - gap / 2, h + 0.003, c);
    }
  }
  // winter: a ridge of swept snow along the inner (building) edge
  if (season === 'winter') {
    const y = h + 0.02;
    if (!(roads & (ROAD_PX | ROAD_NX)) && roads & ROAD_PZ) g.flat(x, z, x + 1, z + 0.1, y, SNOW);
    if (!(roads & (ROAD_PX | ROAD_NX)) && roads & ROAD_NZ) g.flat(x, z + 0.9, x + 1, z + 1, y, SNOW);
    if (!(roads & (ROAD_PZ | ROAD_NZ)) && roads & ROAD_PX) g.flat(x, z, x + 0.1, z + 1, y, SNOW);
    if (!(roads & (ROAD_PZ | ROAD_NZ)) && roads & ROAD_NX) g.flat(x + 0.9, z, x + 1, z + 1, y, SNOW);
  }
  // curbs: top + the face down to the road
  const top = h + CURB_UP;
  if (roads & ROAD_PX) {
    g.flat(x + 1 - CURB_W, z0, x + 1, z1, top, CURB);
    g.quad([x + 1, 0, z1], [x + 1, 0, z0], [x + 1, top, z0], [x + 1, top, z1], CURB_SIDE);
  }
  if (roads & ROAD_NX) {
    g.flat(x, z0, x + CURB_W, z1, top, CURB);
    g.quad([x, 0, z0], [x, 0, z1], [x, top, z1], [x, top, z0], CURB_SIDE);
  }
  if (roads & ROAD_PZ) {
    g.flat(x, z + 1 - CURB_W, x + 1, z + 1, top, CURB);
    g.quad([x, 0, z + 1], [x + 1, 0, z + 1], [x + 1, top, z + 1], [x, top, z + 1], CURB_SIDE);
  }
  if (roads & ROAD_NZ) {
    g.flat(x, z, x + 1, z + CURB_W, top, CURB);
    g.quad([x + 1, 0, z], [x, 0, z], [x, top, z], [x + 1, top, z], CURB_SIDE);
  }
}

const WHITE = '#eef0f2';
const BIKE = '#4f8a68';
const BUS_YELLOW = '#f2c94c';

/**
 * Extra paint on a straight road tile: stop lines before crosswalks, a green bike lane along the outer edge of
 * roads along X, parking bays (white ticks) and bus bays (yellow) along roads along Y.
 */
export function roadMarkings(g: Builder, x: number, z: number) {
  const rl = roadLane(x, z);
  if (rl.xRoad === rl.yRoad) return;
  const alongX = rl.xRoad;
  const lane = alongX ? rl.xLane : rl.yLane;
  const m = mod(alongX ? x : z, GRID_PERIOD);
  if (m < 4) return; // crosswalks and the junction
  // along/across → world rectangle
  const rect = (a0: number, a1: number, c0: number, c1: number, y: number, color: string) => (alongX ? g.flat(x + a0, z + c0, x + a1, z + c1, y, color) : g.flat(x + c0, z + a0, x + c1, z + a1, y, color));
  // outer edge (curb side) of this lane: lane 0 has the curb at across 0, lane 1 at across 1
  const edge = (w0: number, w1: number, y: number, color: string) => (lane === 0 ? rect(0, 1, w0, w1, y, color) : rect(0, 1, 1 - w1, 1 - w0, y, color));
  if (alongX) {
    edge(0, 0.27, 0.003, BIKE);
    edge(0.27, 0.3, 0.005, WHITE);
    if (m === 9) {
      // tiny bicycle glyph
      const c = lane === 0 ? 0.135 : 0.865;
      rect(0.34, 0.44, c - 0.05, c + 0.05, 0.006, WHITE);
      rect(0.56, 0.66, c - 0.05, c + 0.05, 0.006, WHITE);
      rect(0.42, 0.58, c - 0.012, c + 0.012, 0.007, WHITE);
    }
  } else if (m >= 5 && m <= 13) {
    const side = lane;
    const stop = hasBusStop(Math.floor((alongX ? z : x) / GRID_PERIOD), Math.floor((alongX ? x : z) / GRID_PERIOD), side);
    if (stop && Math.abs(m - BUS_STOP_AT) <= 1) {
      // bus bay: yellow box along the curb with "bus" bars in the middle
      edge(0.38, 0.42, 0.005, BUS_YELLOW);
      if (m !== BUS_STOP_AT) {
        const a = m < BUS_STOP_AT ? 0 : 0.96;
        if (lane === 0) rect(a, a + 0.04, 0, 0.42, 0.005, BUS_YELLOW);
        else rect(a, a + 0.04, 0.58, 1, 0.005, BUS_YELLOW);
      } else
        for (const a of [0.3, 0.47, 0.64]) {
          if (lane === 0) rect(a, a + 0.06, 0.12, 0.3, 0.005, BUS_YELLOW);
          else rect(a, a + 0.06, 0.7, 0.88, 0.005, BUS_YELLOW);
        }
    } else {
      edge(0.38, 0.41, 0.005, WHITE);
      if (lane === 0) rect(0, 0.035, 0, 0.4, 0.005, WHITE);
      else rect(0, 0.035, 0.6, 1, 0.005, WHITE);
    }
  }
  // stop line before the crosswalk, across the inbound lane: +dir traffic (x lane 1 / y lane 0) at m 15, −dir at m 4
  const plus = alongX ? lane === 1 : lane === 0;
  if (plus && m === 15) rect(0.86, 0.95, 0.02, 0.98, 0.007, WHITE);
  if (!plus && m === 4) rect(0.05, 0.14, 0.02, 0.98, 0.007, WHITE);
}

// ---------------------------------------------------------------- furniture
/** Local frame of a sidewalk tile: centre, ground height and unit vector pointing at the road. */
interface Frame {
  x: number;
  z: number;
  y: number;
  rx: number;
  rz: number;
}

/** Template in local coords: u along the road, w toward the road, y up (centre). */
function put(b: Builder, f: Frame, t: Template, u: number, y: number, w: number, su: number, sy: number, sw: number, color: THREE.Color | string, ry = 0, rx = 0, rz = 0) {
  if (f.rx !== 0) b.add(t, f.x + w * f.rx, f.y + y, f.z + u, sw, sy, su, color, ry, rx, rz);
  else b.add(t, f.x + u, f.y + y, f.z + w * f.rz, su, sy, sw, color, ry, rx, rz);
}
/** Box by its bottom centre in local coords. */
const lbox = (b: Builder, f: Frame, u: number, y0: number, w: number, su: number, sy: number, sw: number, color: THREE.Color | string) => put(b, f, 'box', u, y0 + sy / 2, w, su, sy, sw, color);

function hydrant(B: Batch, f: Frame, winter: boolean) {
  const S = B.solid;
  const red = '#d8423a';
  put(S, f, 'cyl6', 0, 0.13, 0.3, 0.11, 0.22, 0.11, red);
  put(S, f, 'cone6', 0, 0.265, 0.3, 0.12, 0.07, 0.12, winter ? SNOW : '#b8332d');
  lbox(S, f, 0, 0.12, 0.3, 0.17, 0.04, 0.04, '#b8332d');
  lbox(S, f, 0, 0, 0.3, 0.15, 0.025, 0.15, '#9b2d27');
}

function bin(B: Batch, f: Frame, v: number, winter: boolean) {
  const S = B.solid;
  const body = v === 0 ? '#3f6f58' : '#45607f';
  const u = 0.12;
  put(S, f, 'cyl6', u, 0.13, 0.3, 0.17, 0.26, 0.17, body);
  put(S, f, 'cyl6', u, 0.275, 0.3, 0.19, 0.03, 0.19, winter ? SNOW : '#2c3a33');
  if (v === 1) {
    // a recycling bin next to it
    lbox(S, f, -0.12, 0, 0.32, 0.16, 0.24, 0.14, '#3a7be0');
    lbox(S, f, -0.12, 0.24, 0.32, 0.17, 0.03, 0.15, winter ? SNOW : '#2c5fb0');
  }
}

function newsbox(B: Batch, f: Frame, v: number, winter: boolean) {
  const S = B.solid;
  const c = ['#2f7de0', '#e04848', '#f5c542'][v % 3]!;
  for (const [u, cc] of [
    [-0.09, c],
    [0.09, v === 2 ? '#3ac0a0' : '#f4f4f6'],
  ] as const) {
    lbox(S, f, u, 0, 0.3, 0.15, 0.27, 0.13, cc);
    lbox(S, f, u, 0, 0.3, 0.155, 0.06, 0.135, '#3a3f4a');
    lbox(S, f, u, 0.15, 0.366, 0.11, 0.07, 0.005, '#e9eef3');
    lbox(S, f, u, 0.27, 0.3, 0.16, 0.02, 0.14, winter ? SNOW : tone(cc, -0.25));
  }
}

function bikeRack(B: Batch, f: Frame, withBike: boolean) {
  const S = B.solid;
  const metal = '#8d96a3';
  for (const u of [-0.18, 0.18]) {
    lbox(S, f, u, 0, 0.2, 0.025, 0.2, 0.025, metal);
    lbox(S, f, u, 0, 0.42, 0.025, 0.2, 0.025, metal);
    lbox(S, f, u, 0.18, 0.31, 0.025, 0.025, 0.245, metal);
  }
  if (withBike) {
    const m = new THREE.Matrix4().makeRotationY(f.rx !== 0 ? 0 : Math.PI / 2);
    m.setPosition(f.x + (f.rx !== 0 ? 0.3 * f.rx : 0.13), f.y, f.z + (f.rx !== 0 ? 0.13 : 0.3 * f.rz));
    bake(S, bikeGeo(1, false), m);
  }
}

function streetBench(B: Batch, f: Frame, winter: boolean) {
  const S = B.solid;
  const wood = '#a8774a';
  const metal = '#3a3f4a';
  // faces the road; backrest on the building side
  lbox(S, f, 0, 0.1, 0.18, 0.56, 0.035, 0.17, wood);
  if (winter) lbox(S, f, 0, 0.135, 0.18, 0.5, 0.015, 0.14, SNOW);
  put(S, f, 'box', 0, 0.2, 0.09, 0.56, 0.12, 0.03, wood, 0, 0, 0);
  for (const u of [-0.24, 0.24]) lbox(S, f, u, 0, 0.14, 0.035, 0.1, 0.12, metal);
}

/** Bus shelter: glass back and side, dark roof, bench, a glowing ad panel and a stop sign at the curb. */
function busStop(B: Batch, f: Frame, winter: boolean) {
  const S = B.solid;
  const frame = '#39424f';
  const L = 0.92;
  const w0 = 0.05;
  const w1 = 0.4;
  for (const u of [-L / 2 + 0.02, L / 2 - 0.02]) for (const w of [w0 + 0.02, w1 - 0.02]) lbox(S, f, u, 0, w, 0.03, 0.52, 0.03, frame);
  lbox(S, f, 0, 0.52, (w0 + w1) / 2, L + 0.06, 0.035, w1 - w0 + 0.08, '#2f6fb3');
  lbox(S, f, 0, 0.555, (w0 + w1) / 2, L + 0.02, 0.02, w1 - w0 + 0.04, winter ? SNOW : '#dfe6ee');
  if (winter) lbox(S, f, 0, 0.575, (w0 + w1) / 2, L - 0.04, 0.025, w1 - w0, SNOW);
  lbox(B.glass, f, 0, 0.08, w0 + 0.02, L - 0.06, 0.42, 0.015, '#9fd3f2');
  lbox(B.glass, f, -L / 2 + 0.02, 0.08, (w0 + w1) / 2, 0.015, 0.42, w1 - w0 - 0.06, '#9fd3f2');
  // ad panel at the other end (glows at night)
  lbox(S, f, L / 2 - 0.02, 0.06, (w0 + w1) / 2, 0.05, 0.42, 0.26, frame);
  lbox(B.lit, f, L / 2 - 0.02, 0.1, (w0 + w1) / 2, 0.06, 0.34, 0.2, '#ffd27a');
  // bench
  lbox(S, f, -0.05, 0.12, 0.08, 0.56, 0.03, 0.12, '#a8774a');
  lbox(S, f, -0.3, 0, 0.08, 0.03, 0.12, 0.08, frame);
  lbox(S, f, 0.2, 0, 0.08, 0.03, 0.12, 0.08, frame);
  // stop sign at the curb
  lbox(S, f, -0.38, 0, 0.44, 0.03, 0.72, 0.03, frame);
  lbox(S, f, -0.38, 0.66, 0.44, 0.025, 0.16, 0.16, '#2f7de0');
}

/**
 * Traffic signal on an intersection corner: pole at the corner nearest the junction, one head per axis with
 * lenses on both faces. Lenses go to `sig` (signal shader) or, for previews, to the lit batch.
 */
function signal(B: Batch, sig: Builder | null, cx: number, cz: number, y: number, corner: number, winter: boolean) {
  const S = B.solid;
  const dx = corner & 1 ? -1 : 1;
  const dz = corner & 2 ? -1 : 1;
  const px = cx + dx * 0.36;
  const pz = cz + dz * 0.36;
  const dark = '#2b3038';
  S.add('cyl6', px, y + 0.5, pz, 0.045, 1, 0.045, dark);
  // a short arm over each road; the head for X traffic hangs over the road on the z side, for Y on the x side
  S.box(dx > 0 ? px : px - 0.22, y + 0.92, pz - 0.015, 0.22, 0.03, 0.03, dark);
  S.box(px - 0.015, y + 0.92, dz > 0 ? pz : pz - 0.22, 0.03, 0.03, 0.22, dark);
  const heads: [number, number, 0 | 1][] = [
    [px, pz + dz * 0.2, 0],
    [px + dx * 0.2, pz, 1],
  ];
  const slotColor = ['#ff4a3a', '#ffc23a', '#3aff7a'];
  for (const [hx, hz, axis] of heads) {
    const alongX = axis === 0;
    const sx = alongX ? 0.06 : 0.1;
    const sz = alongX ? 0.1 : 0.06;
    S.box(hx - sx / 2, y + 0.63, hz - sz / 2, sx, 0.28, sz, '#1f232a');
    if (winter) S.box(hx - sx / 2, y + 0.91, hz - sz / 2, sx, 0.02, sz, SNOW);
    for (let k = 0; k < 3; k++) {
      const ly = y + 0.87 - k * 0.083;
      const lx = alongX ? 0.075 : 0.06;
      const lz = alongX ? 0.06 : 0.075;
      if (sig) lens(sig, hx, ly, hz, alongX, new THREE.Color(axis, k === 0 ? 0 : k === 1 ? 0.5 : 1, 0));
      else B.lit.add('box', hx, ly, hz, lx, 0.055, lz, k === 2 ? slotColor[2]! : tone(slotColor[k]!, -0.6));
    }
  }
}

/** A lens on both faces of a signal head (two quads instead of a box). */
function lens(b: Builder, x: number, y: number, z: number, alongX: boolean, c: THREE.Color) {
  const r = 0.034;
  const e = 0.036;
  for (const s of [-1, 1]) {
    if (alongX) {
      const xx = x + s * e;
      const a = [xx, y - r, z - s * r];
      const bb = [xx, y - r, z + s * r];
      b.quad(a, bb, [xx, y + r, z + s * r], [xx, y + r, z - s * r], c);
    } else {
      const zz = z + s * e;
      b.quad([x + s * r, y - r, zz], [x - s * r, y - r, zz], [x - s * r, y + r, zz], [x + s * r, y + r, zz], c);
    }
  }
}

// ---------------------------------------------------------------- vehicles & bikes for streets
const PARKED_COLORS = ['#e04848', '#f5c542', '#3a7be0', '#f4f4f6', '#2a2f38', '#3ac0a0', '#ff8a3d', '#8c5cf0'];
const parkedCache = new Map<number, THREE.BufferGeometry>();
/** A lean parked car (≈ 90 triangles, box wheels) along +x, matching the look of the moving cars. */
function parkedGeo(v: number): THREE.BufferGeometry {
  let g = parkedCache.get(v);
  if (g) return g;
  const b = new Builder();
  const body = PARKED_COLORS[v % PARKED_COLORS.length]!;
  const glass = '#2b3d52';
  const van = v % 4 === 3;
  const len = van ? 0.72 : 0.68;
  for (const wx of [-len / 2 + 0.13, len / 2 - 0.13]) b.box(wx - 0.075, 0, -0.165, 0.15, 0.15, 0.33, '#1d2027');
  b.box(-len / 2, 0.06, -0.17, len, 0.15, 0.34, body);
  if (van) {
    b.box(-len / 2, 0.21, -0.165, len * 0.78, 0.17, 0.33, body);
    b.box(-len / 2 + len * 0.78 - 0.06, 0.24, -0.16, 0.08, 0.12, 0.32, glass);
  } else {
    b.box(-0.22, 0.21, -0.15, 0.36, 0.13, 0.3, glass);
    b.box(-0.19, 0.335, -0.14, 0.3, 0.02, 0.28, body);
  }
  g = b.geometry()!;
  parkedCache.set(v, g);
  return g;
}

/** Bake a vertex-coloured geometry into a builder with a transform. */
function bake(b: Builder, g: THREE.BufferGeometry, m: THREE.Matrix4) {
  const p = g.attributes.position!;
  const n = g.attributes.normal!;
  const c = g.attributes.color!;
  const nm = new THREE.Matrix3().getNormalMatrix(m);
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).applyMatrix4(m);
    b.pos.push(v.x, v.y, v.z);
    v.fromBufferAttribute(n, i).applyMatrix3(nm).normalize();
    b.nor.push(v.x, v.y, v.z);
    b.col.push(c.getX(i), c.getY(i), c.getZ(i));
  }
}

/** Parked car on the curb side of the road next to this sidewalk tile, facing the traffic of that lane. */
function parkedCar(B: Batch, f: Frame, v: number, winter: boolean) {
  const S = B.solid;
  // y-roads: lane 0 (road on +x of the sidewalk) drives +z, lane 1 drives −z
  const heading = f.rx !== 0 ? (f.rx > 0 ? -Math.PI / 2 : Math.PI / 2) : f.rz > 0 ? Math.PI : 0;
  const m = new THREE.Matrix4().makeRotationY(heading);
  const off = 0.72;
  m.setPosition(f.x + f.rx * off, 0, f.z + f.rz * off);
  bake(S, parkedGeo(v), m);
  if (winter) {
    const isVan = v % 4 === 3;
    put(S, f, 'box', 0, isVan ? 0.39 : 0.355, off, isVan ? 0.5 : 0.28, 0.025, isVan ? 0.3 : 0.26, SNOW);
  }
  // parking meter at the curb
  if (v % 2 === 0) {
    lbox(S, f, 0.42, 0, 0.4, 0.025, 0.3, 0.025, '#4a515c');
    lbox(S, f, 0.42, 0.3, 0.4, 0.06, 0.09, 0.05, '#5a6472');
    lbox(S, f, 0.42, 0.33, 0.43, 0.04, 0.03, 0.005, '#bfe3ff');
  }
}

const BIKE_COLORS = ['#e04848', '#2f7de0', '#3ac0a0', '#f5c542'];
const RIDER_TOPS = ['#ff8a3d', '#4f6d8f', '#f4f4f6', '#8c5cf0'];
const bikeCache = new Map<string, THREE.BufferGeometry>();

/**
 * Bicycle along +x, origin on the ground at its centre; optionally with a generic rider (ambient decoration:
 * no name, no stats).
 */
export function bikeGeo(v: number, rider: boolean): THREE.BufferGeometry {
  const key = `${v}:${rider}`;
  let g = bikeCache.get(key);
  if (g) return g;
  const b = new Builder();
  const frame = BIKE_COLORS[v % BIKE_COLORS.length]!;
  const r = 0.095;
  for (const wx of [-0.17, 0.17]) {
    b.add('cyl8', wx, r, 0, r * 2, 0.022, r * 2, '#1d2027', 0, Math.PI / 2);
  }
  // frame: chain stay, down tube, top tube, seat post, fork, bars
  b.add('box', -0.085, r + 0.01, 0, 0.17, 0.018, 0.018, frame);
  b.add('box', 0.0, r + 0.09, 0, 0.26, 0.02, 0.02, frame, 0, 0, -0.55);
  b.add('box', 0.0, r + 0.17, 0, 0.2, 0.02, 0.02, frame);
  b.add('box', -0.08, r + 0.1, 0, 0.02, 0.2, 0.02, frame, 0, 0, 0.25);
  b.add('box', 0.15, r + 0.1, 0, 0.02, 0.2, 0.02, frame, 0, 0, 0.3);
  b.add('box', -0.11, r + 0.21, 0, 0.08, 0.02, 0.04, '#2a2f38');
  b.add('box', 0.12, r + 0.21, 0, 0.02, 0.02, 0.16, '#2a2f38');
  if (rider) {
    const top = RIDER_TOPS[v % RIDER_TOPS.length]!;
    const skin = ['#f1c7a5', '#c98e62', '#8d5a3b', '#e0ac7e'][v % 4]!;
    for (const z of [-0.045, 0.045]) {
      b.add('box', -0.05, r + 0.23, z, 0.14, 0.06, 0.06, '#2a3550', 0, 0, -0.25);
      b.add('box', 0.0, r + 0.12, z, 0.05, 0.17, 0.055, '#2a3550', 0, 0, 0.2);
      b.add('box', 0.02, r + 0.03, z + (z > 0 ? 0.01 : -0.01), 0.08, 0.035, 0.05, '#1f2430');
    }
    b.add('box', -0.05, r + 0.36, 0, 0.12, 0.22, 0.15, top, 0, 0, -0.35);
    for (const z of [-0.08, 0.08]) b.add('box', 0.05, r + 0.34, z, 0.16, 0.045, 0.045, top, 0, 0, 0.45);
    b.add('box', 0.0, r + 0.51, 0, 0.11, 0.11, 0.11, skin);
    b.add('box', 0.0, r + 0.575, 0, 0.13, 0.04, 0.12, ['#3ac0a0', '#f5c542', '#e04848', '#4f6d8f'][(v + 1) % 4]!);
  }
  g = b.geometry()!;
  // shared by every cyclist and the catalog thumbnail: never disposed
  g.userData.shared = true;
  g.userData.cached = true;
  bikeCache.set(key, g);
  return g;
}
export const BIKE_VARIANTS = BIKE_COLORS.length;

// ---------------------------------------------------------------- entry point
export interface StreetCtx {
  B: Batch;
  /** Builder for signal lenses (signal shader); null bakes static green lenses into the lit batch. */
  sig: Builder | null;
  season: Season;
}

/**
 * Bake one piece of street furniture. (x, z) is the tile's min corner, y its top; (rx, rz) points at the road
 * the tile borders (ignored for signals, whose corner is in `v`).
 */
export function streetFurniture(ctx: StreetCtx, kind: StreetKind, x: number, z: number, y: number, rx: number, rz: number, v: number, hv: number) {
  const f: Frame = { x: x + 0.5, z: z + 0.5, y, rx, rz };
  const winter = ctx.season === 'winter';
  switch (kind) {
    case 'signal':
      return signal(ctx.B, ctx.sig, f.x, f.z, y, v, winter);
    case 'hydrant':
      return hydrant(ctx.B, f, winter);
    case 'bin':
      return bin(ctx.B, f, v, winter);
    case 'newsbox':
      return newsbox(ctx.B, f, v, winter);
    case 'bikerack':
      return bikeRack(ctx.B, f, hv % 3 === 0);
    case 'streetbench':
      return streetBench(ctx.B, f, winter);
    case 'busstop':
      return busStop(ctx.B, f, winter);
    case 'parking':
      return parkedCar(ctx.B, f, v, winter);
  }
}

/** Catalog preview of one street item on a patch of sidewalk (road toward +x). */
export function streetPreview(kind: StreetKind, season: Season = 'summer') {
  return (B: Batch) => {
    const g = B.solid;
    const y = 0.07;
    if (kind === 'signal') {
      sidewalkTile(g, -0.5, -0.5, y, ROAD_PX | ROAD_PZ, season, 12345);
      g.flat(0.5, -0.5, 1.5, 1.5, 0, '#4b515c');
      g.flat(-0.5, 0.5, 0.5, 1.5, 0, '#4b515c');
      streetFurniture({ B, sig: null, season }, kind, -0.5, -0.5, y, 0, 0, 0, 0);
      return;
    }
    for (let k = -1; k <= 1; k++) sidewalkTile(g, -0.5, k - 0.5, y, ROAD_PX, season, 777 + k * 31);
    if (kind === 'parking' || kind === 'busstop') g.flat(0.5, -1.5, 1.5, 1.5, 0, '#4b515c');
    streetFurniture({ B, sig: null, season }, kind, -0.5, -0.5, y, 1, 0, kind === 'newsbox' ? 0 : kind === 'parking' ? 2 : 1, 1);
  };
}
