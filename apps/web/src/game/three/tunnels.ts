/**
 * Mountains with road tunnels where streets meet wild land, so roads (and traffic) disappear into a tunnel
 * instead of ending in the void. Built into the wild chunk next to the streets, from the same batches as the
 * rest of the chunk (no extra draw calls, no textures). Purely visual: the shape is a pure function of world
 * coordinates and chunk statuses, so neighbouring chunks join without seams and the ridge moves outward when a
 * territory gets developed.
 */
import * as THREE from 'three';
import { CHUNK_SIZE, WORLD_SEED, type ChunkStatus } from '@parallel/shared';
import { fbm, hashFloat } from '@parallel/game-engine';
import { streetDistance, tunnelMouths, type TunnelMouth } from '@parallel/world-generator';
import { col, tone, type Builder } from './geo';
import { SNOW, getSeason, tree, type Batch } from './models';

/** How far (tiles past the edge of the streets) ambient cars drive into a tunnel before they are recycled. */
export const TUNNEL_RUN = 2.7;

/** Half width of the opening (two lanes) and of the whole concrete portal. */
const OPEN_HW = 1.02;
const PORTAL_HW = 1.4;
const OPEN_H = 0.8;
const PORTAL_H = 1.2;
/** Portal depth along the road (it sticks out of the rock a little toward the street). */
const PORTAL_D0 = -0.16;
const PORTAL_D1 = 0.95;
/** The dark tunnel bore behind the portal swallows cars completely (longest vehicle 1.5). */
const BORE_D = TUNNEL_RUN + 1.1;
/** Mountain band width from the street edge. */
const BAND = 10.5;
const BASE_Y = 0.03;

const GRASS: Record<string, string> = { spring: '#7fbf58', summer: '#6fae4f', autumn: '#a3a94f', winter: SNOW };
const ROCK = '#8f8c86';
const ROCK_DARK = '#76736e';
const ROCK_LIGHT = '#aaa69e';
/** The street-facing cliff mostly sits in shade, so it starts lighter than the sunlit slopes. */
const ROCK_FACE = '#b3aea4';
const CONCRETE = '#cfc9bc';
const CONCRETE_DARK = '#a9a397';
const BORE = '#101218';
const ASPHALT = '#3b4049';

const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

interface Frame {
  m: TunnelMouth;
  /** World point at local (d along the road into the tunnel, u across it). */
  at(d: number, u: number, y: number): number[];
}
const frameOf = (m: TunnelMouth): Frame => ({ m, at: (d, u, y) => [m.x + m.dx * d - m.dy * u, y, m.y + m.dy * d + m.dx * u] });

/** Box in a mouth's local frame (d: into the tunnel, u: across, y: up). */
function lbox(b: Builder, f: Frame, d0: number, d1: number, y0: number, y1: number, u0: number, u1: number, color: THREE.Color | string) {
  const [x, , z] = f.at((d0 + d1) / 2, (u0 + u1) / 2, 0);
  b.add('box', x!, (y0 + y1) / 2, z!, d1 - d0, y1 - y0, u1 - u0, color, Math.atan2(-f.m.dy, f.m.dx));
}

/** Quad whose visible side faces direction n (x, z); winding is fixed up automatically. */
function quadToward(b: Builder, p: number[][], n: [number, number], color: THREE.Color | string) {
  const [a, c, e] = [p[0]!, p[1]!, p[2]!];
  const ux = c[0]! - a[0]!, uy = c[1]! - a[1]!, uz = c[2]! - a[2]!;
  const vx = e[0]! - a[0]!, vy = e[1]! - a[1]!, vz = e[2]! - a[2]!;
  const nx = uy * vz - uz * vy;
  const nz = ux * vy - uy * vx;
  const q = nx * n[0] + nz * n[1] >= 0 ? p : [p[3]!, p[2]!, p[1]!, p[0]!];
  b.quad(q[0]!, q[1]!, q[2]!, q[3]!, color);
}

/** Concrete portal with a dark bore, a short stretch of asphalt and two lamps over the opening. */
function portal(B: Batch, ground: Builder, f: Frame, glow: [number, number, number][]) {
  const S = B.solid;
  // piers and lintel
  lbox(S, f, PORTAL_D0, PORTAL_D1, 0, PORTAL_H, -PORTAL_HW, -OPEN_HW, CONCRETE);
  lbox(S, f, PORTAL_D0, PORTAL_D1, 0, PORTAL_H, OPEN_HW, PORTAL_HW, CONCRETE);
  lbox(S, f, PORTAL_D0, PORTAL_D1, OPEN_H, PORTAL_H, -OPEN_HW, OPEN_HW, CONCRETE);
  // chamfered upper corners read as an arch at this scale
  for (const s of [-1, 1]) {
    const [x, , z] = f.at(PORTAL_D0 / 2 + PORTAL_D1 / 2, s * (OPEN_HW - 0.02), 0);
    S.add('box', x!, OPEN_H, z!, PORTAL_D1 - PORTAL_D0 - 0.02, 0.3, 0.3, CONCRETE, Math.atan2(-f.m.dy, f.m.dx), Math.PI / 4);
  }
  // cornice, base band and a darker inner ring
  lbox(S, f, PORTAL_D0 - 0.06, PORTAL_D1, PORTAL_H, PORTAL_H + 0.08, -PORTAL_HW - 0.06, PORTAL_HW + 0.06, CONCRETE_DARK);
  lbox(S, f, PORTAL_D0 - 0.03, PORTAL_D0 + 0.05, 0, 0.12, -PORTAL_HW - 0.03, -OPEN_HW, CONCRETE_DARK);
  lbox(S, f, PORTAL_D0 - 0.03, PORTAL_D0 + 0.05, 0, 0.12, OPEN_HW, PORTAL_HW + 0.03, CONCRETE_DARK);
  lbox(S, f, PORTAL_D0 - 0.012, PORTAL_D0 + 0.02, OPEN_H + 0.08, OPEN_H + 0.14, -OPEN_HW, OPEN_HW, CONCRETE_DARK);
  // inside: dark walls fading into the black bore that hides the cars
  lbox(S, f, PORTAL_D0 + 0.02, PORTAL_D1, 0, OPEN_H, -OPEN_HW, -OPEN_HW + 0.04, '#4a4d55');
  lbox(S, f, PORTAL_D0 + 0.02, PORTAL_D1, 0, OPEN_H, OPEN_HW - 0.04, OPEN_HW, '#4a4d55');
  lbox(S, f, PORTAL_D1 - 0.02, BORE_D, -0.02, OPEN_H + 0.05, -OPEN_HW - 0.02, OPEN_HW + 0.02, BORE);
  // road surface into the portal (covers the grass under it), with the centre line
  const n: [number, number] = [-f.m.dx, -f.m.dy];
  const flat = (d0: number, d1: number, u0: number, u1: number, y: number, c: string) => {
    const p = [f.at(d0, u0, y), f.at(d0, u1, y), f.at(d1, u1, y), f.at(d1, u0, y)];
    // horizontal: make it face up
    const q = (p[1]![0]! - p[0]![0]!) * (p[2]![2]! - p[0]![2]!) - (p[1]![2]! - p[0]![2]!) * (p[2]![0]! - p[0]![0]!) < 0 ? p : [p[3]!, p[2]!, p[1]!, p[0]!];
    ground.quad(q[0]!, q[1]!, q[2]!, q[3]!, c);
  };
  flat(0, PORTAL_D1, -OPEN_HW, OPEN_HW, 0.04, ASPHALT);
  flat(0, PORTAL_D1 - 0.2, -0.04, 0.04, 0.042, '#c9bf86');
  quadToward(ground, [f.at(-0.004, -PORTAL_HW, 0), f.at(-0.004, PORTAL_HW, 0), f.at(-0.004, PORTAL_HW, 0.045), f.at(-0.004, -PORTAL_HW, 0.045)], n, ASPHALT);
  // lamps over the opening (glow at night with the street lamps)
  for (const s of [-1, 1]) {
    lbox(S, f, PORTAL_D0 - 0.12, PORTAL_D0, OPEN_H + 0.24, OPEN_H + 0.3, s * 0.62 - 0.1, s * 0.62 + 0.1, '#3a3f4a');
    lbox(B.lit, f, PORTAL_D0 - 0.11, PORTAL_D0 - 0.01, OPEN_H + 0.2, OPEN_H + 0.24, s * 0.62 - 0.08, s * 0.62 + 0.08, '#fff4d6');
  }
  const [gx, , gz] = f.at(-0.7, 0, 0);
  glow.push([gx!, gz!, 1.3]);
}

/**
 * Builds the mountain band and tunnel portals of a wild chunk. Returns a predicate telling which tiles the
 * mountain covers (their trees and rocks are skipped), or null when the chunk has no streets next to it.
 */
export function buildMountains(cx: number, cy: number, statusOf: (cx: number, cy: number) => ChunkStatus, B: Batch, ground: Builder, glow: [number, number, number][]): ((x: number, y: number) => boolean) | null {
  const dist = streetDistance(cx, cy, statusOf);
  const X0 = cx * CHUNK_SIZE;
  const Z0 = cy * CHUNK_SIZE;
  // quick reject: no street chunk within the band
  if (!(Math.min(dist(X0, Z0), dist(X0 + CHUNK_SIZE, Z0), dist(X0, Z0 + CHUNK_SIZE), dist(X0 + CHUNK_SIZE, Z0 + CHUNK_SIZE), dist(X0 + CHUNK_SIZE / 2, Z0), dist(X0, Z0 + CHUNK_SIZE / 2), dist(X0 + CHUNK_SIZE, Z0 + CHUNK_SIZE / 2), dist(X0 + CHUNK_SIZE / 2, Z0 + CHUNK_SIZE)) < BAND)) return null;
  // mouths of this chunk and its neighbours: a peak over a tunnel near a seam spills into the next chunk
  const mouths: TunnelMouth[] = [];
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) mouths.push(...tunnelMouths(WORLD_SEED, cx + i, cy + j, statusOf));
  const own = tunnelMouths(WORLD_SEED, cx, cy, statusOf).map(frameOf);

  /** 1 next to a tunnel (across the road), fading out over a few tiles. */
  const nearMouth = (x: number, z: number) => {
    let k = 0;
    for (const m of mouths) {
      const d = (x - m.x) * m.dx + (z - m.y) * m.dy;
      const u = Math.abs(-(x - m.x) * m.dy + (z - m.y) * m.dx);
      if (d < -0.5 || d > 7) continue;
      k = Math.max(k, 1 - smoothstep(PORTAL_HW, 4.5, u));
    }
    return k;
  };
  const N = CHUNK_SIZE + 1;
  const H = new Float32Array(N * N);
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      const x = X0 + i;
      const z = Z0 + j;
      const d = dist(x, z);
      if (d >= BAND) continue;
      const near = nearMouth(x, z);
      const n = fbm(WORLD_SEED + 909, x / 7, z / 7, 2);
      const peak = 1.9 + 1.5 * n + 1.2 * near + 0.5 * hashFloat(x, z, 71);
      const front = 0.32 + 0.12 * n + 1.1 * near;
      const h = (front + (Math.max(front + 0.3, peak) - front) * smoothstep(0, 3.4, d)) * (1 - smoothstep(4.8, BAND, d));
      H[j * N + i] = h;
    }
  const h = (i: number, j: number) => H[j * N + i]!;

  const season = getSeason();
  const grass = GRASS[season]!;
  const winter = season === 'winter';
  const S = B.solid;
  const shade = (a: number[], b: number[], c: number[]) => {
    const ab = new THREE.Vector3(b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!);
    const ac = new THREE.Vector3(c[0]! - a[0]!, c[1]! - a[1]!, c[2]! - a[2]!);
    const ny = ab.cross(ac).normalize().y;
    const y = (a[1]! + b[1]! + c[1]!) / 3 - BASE_Y;
    const j = (hashFloat(Math.floor(a[0]! * 3 + c[0]!), Math.floor(a[2]! * 3 + b[2]!), 5) - 0.5) * 0.12;
    // winter: snow settles on the gentler slopes, steep rock stays bare so the mountain keeps its shape
    if (winter) return ny > 0.8 || y < 0.3 ? tone(SNOW, j * 0.4) : ny > 0.68 ? tone(col(SNOW).clone().lerp(col(ROCK), 0.35), j) : tone(ny < 0.55 ? ROCK_DARK : ROCK, j);
    if (!winter && y > 2.9 && ny > 0.55) return tone(ROCK_LIGHT, j);
    if (y < 0.45 && ny > 0.7) return tone(grass, j);
    if (y < 1.1 && ny > 0.82) return tone(col(grass).clone().lerp(col(ROCK), 0.45), j);
    return tone(ny < 0.55 ? ROCK_DARK : ROCK, j);
  };
  for (let j = 0; j < CHUNK_SIZE; j++)
    for (let i = 0; i < CHUNK_SIZE; i++) {
      const a = h(i, j), b = h(i, j + 1), c = h(i + 1, j + 1), e = h(i + 1, j);
      if (a + b + c + e < 0.02) continue;
      const P = (ii: number, jj: number, hh: number) => [X0 + ii, BASE_Y + hh, Z0 + jj];
      const p0 = P(i, j, a), p1 = P(i, j + 1, b), p2 = P(i + 1, j + 1, c), p3 = P(i + 1, j, e);
      // split along the shorter diagonal-ish (alternating) for a crisper low-poly look
      if ((i + j) % 2 === 0) {
        S.tri(p0, p1, p2, shade(p0, p1, p2));
        S.tri(p0, p2, p3, shade(p0, p2, p3));
      } else {
        S.tri(p0, p1, p3, shade(p0, p1, p3));
        S.tri(p1, p2, p3, shade(p1, p2, p3));
      }
    }

  // rock face along the street edge (down to street level), with gaps for the tunnel openings
  const edges: { fixed: 'x' | 'z'; at: number; i: number; n: [number, number] }[] = [];
  if (dist(X0 - 0.5, Z0 + CHUNK_SIZE / 2) === 0) edges.push({ fixed: 'x', at: X0, i: 0, n: [-1, 0] });
  if (dist(X0 + CHUNK_SIZE + 0.5, Z0 + CHUNK_SIZE / 2) === 0) edges.push({ fixed: 'x', at: X0 + CHUNK_SIZE, i: CHUNK_SIZE, n: [1, 0] });
  if (dist(X0 + CHUNK_SIZE / 2, Z0 - 0.5) === 0) edges.push({ fixed: 'z', at: Z0, i: 0, n: [0, -1] });
  if (dist(X0 + CHUNK_SIZE / 2, Z0 + CHUNK_SIZE + 0.5) === 0) edges.push({ fixed: 'z', at: Z0 + CHUNK_SIZE, i: CHUNK_SIZE, n: [0, 1] });
  for (const E of edges)
    for (let k = 0; k < CHUNK_SIZE; k++) {
      const [h0, h1] = E.fixed === 'x' ? [h(E.i, k), h(E.i, k + 1)] : [h(k, E.i), h(k + 1, E.i)];
      const [x0, z0, x1, z1] = E.fixed === 'x' ? [E.at, Z0 + k, E.at, Z0 + k + 1] : [X0 + k, E.at, X0 + k + 1, E.at];
      const mid = E.fixed === 'x' ? z0 + 0.5 : x0 + 0.5;
      const inOpening = own.some((f) => (E.fixed === 'x' ? f.m.x === E.at && Math.abs(mid - f.m.y) < OPEN_HW : f.m.y === E.at && Math.abs(mid - f.m.x) < OPEN_HW));
      const bottom = inOpening ? PORTAL_H - 0.05 : 0;
      quadToward(S, [[x0, bottom, z0], [x1, bottom, z1], [x1, BASE_Y + h1, z1], [x0, BASE_Y + h0, z0]], E.n, tone(ROCK_FACE, ((k * 7) % 5) * 0.02 - 0.04));
    }

  for (const f of own) portal(B, ground, f, glow);

  // a few pines on the lower slopes, away from the portals
  for (let j = 0; j < CHUNK_SIZE; j++)
    for (let i = 0; i < CHUNK_SIZE; i++) {
      const hc = (h(i, j) + h(i + 1, j) + h(i, j + 1) + h(i + 1, j + 1)) / 4;
      if (hc < 0.35 || hc > 1.9 || hashFloat(X0 + i, Z0 + j, 33) > 0.16 || nearMouth(X0 + i + 0.5, Z0 + j + 0.5) > 0) continue;
      if (Math.max(h(i, j), h(i + 1, j), h(i, j + 1), h(i + 1, j + 1)) - Math.min(h(i, j), h(i + 1, j), h(i, j + 1), h(i + 1, j + 1)) > 0.9) continue;
      tree(S, X0 + i + 0.5, Z0 + j + 0.5, BASE_Y + hc - 0.05, 'pine', Math.floor(hashFloat(X0 + i, Z0 + j, 34) * 4), 0.85);
    }

  return (x, y) => {
    const i = x - X0;
    const j = y - Z0;
    if (i < 0 || j < 0 || i >= CHUNK_SIZE || j >= CHUNK_SIZE) return false;
    return h(i, j) + h(i + 1, j) + h(i, j + 1) + h(i + 1, j + 1) > 0.08;
  };
}

/** Asset catalog preview: one tunnel portal set into a small block of rock, opening toward the camera. */
export function portalPreview(B: Batch) {
  const f = frameOf({ x: 0, y: 1, dx: 0, dy: -1 });
  portal(B, B.solid, f, []);
  for (const s of [-1, 1]) lbox(B.solid, f, 0, BORE_D + 0.1, 0, 1.3, s > 0 ? PORTAL_HW : -2.6, s > 0 ? 2.6 : -PORTAL_HW, ROCK_FACE);
  lbox(B.solid, f, 0, BORE_D + 0.1, PORTAL_H - 0.05, 1.55, -2.6, 2.6, ROCK);
  lbox(B.solid, f, BORE_D, BORE_D + 0.1, 0, PORTAL_H, -PORTAL_HW, PORTAL_HW, ROCK_FACE);
  const [x, , z] = f.at(1.9, 0, 0);
  B.solid.add('dodeca', x!, 1.75, z!, 3.4, 0.9, 3.2, ROCK_LIGHT, 0.4);
  B.solid.add('dodeca', x! - 1.3, 1.4, z! + 0.2, 1.6, 0.8, 1.6, tone(GRASS.summer!, -0.05), 1.1);
}
