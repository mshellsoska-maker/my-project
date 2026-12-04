/**
 * Block decoration (visual only): fences, driveways, parked cars, sheds, playgrounds, cafe terraces, kiosks,
 * containers, crops… placed deterministically inside street blocks so every district looks lived-in.
 *
 * Pure and deterministic. Nothing here is gameplay: the server never reads it, it adds nothing to chunk data
 * (tiles, objects, lots), and the client may drop any item (quality tiers, buildings on lots).
 * Every item is an axis-aligned rectangle in world tiles that stays inside one block's interior, off building
 * footprints, water and the generator's own objects (trees, benches, fountains).
 */
import { Rng, hash32 } from '@parallel/game-engine';
import { BLOCK_SIZE, BLOCK_START, CHUNK_SIZE, GRID_PERIOD, getBuilding } from '@parallel/shared';
import { chunkLots, generateChunk, isNovaChunk, parkPathAt, type StatusLookup, type WorldObject } from './chunk';
import { novaBlocksNow, type NovaBlock } from './nova';

export type DecorKind =
  // ground-level (flat) items
  | 'driveway'
  | 'path'
  | 'parking'
  | 'paving'
  | 'loadingbay'
  | 'crops'
  | 'farmyard'
  | 'track'
  | 'farmpond'
  | 'parkpath'
  | 'pond'
  // linear items (thin rectangles along a tile edge)
  | 'fence'
  | 'hedge'
  | 'chainfence'
  | 'farmfence'
  | 'irrigation'
  // props
  | 'car'
  | 'truck'
  | 'shed'
  | 'mailbox'
  | 'gardenbed'
  | 'tree'
  | 'playground'
  | 'bench'
  | 'terrace'
  | 'kiosk'
  | 'planter'
  | 'bikerack'
  | 'pillar'
  | 'containers'
  | 'pallets'
  | 'forklift'
  | 'tractor'
  | 'haybales'
  | 'scarecrow'
  | 'barn'
  | 'silo'
  | 'orchard'
  | 'harvest'
  | 'flowerbed'
  | 'seasonal'
  | 'centrepiece'
  // string lights in a generator tree (park / plaza); drawn on the tree's tile in winter only
  | 'treelights'
  // a 4×4 lot (plot) — the client fences it only if no building stands on it
  | 'lot';

/**
 * One decoration. (x, y) is the min corner and (w, d) the size of its rectangle, in world tiles (y = world Z).
 * rot is a quarter-turn facing: 0 = +x, 1 = +y, 2 = −x, 3 = −y (cars/trucks face along it; terraces, kiosks,
 * benches face it). v is a free variant number. tier: 0 = flat ground marks (always drawn), 1 = main props,
 * 2 = small details (High quality only).
 */
export interface DecorItem {
  kind: DecorKind;
  x: number;
  y: number;
  w: number;
  d: number;
  rot: number;
  v: number;
  tier: 0 | 1 | 2;
}

/** Kinds that are flat paint/paving on the ground (other items may stand on them). */
export const FLAT_DECOR: ReadonlySet<DecorKind> = new Set(['driveway', 'path', 'parking', 'paving', 'loadingbay', 'crops', 'farmyard', 'track', 'farmpond', 'parkpath', 'pond', 'lot']);
/** Kinds that run along tile edges. */
export const LINEAR_DECOR: ReadonlySet<DecorKind> = new Set(['fence', 'hedge', 'chainfence', 'farmfence', 'irrigation']);
/** Kinds that lie on a park pond (water tiles): the frozen-pond rink and its marks. */
export const POND_DECOR: ReadonlySet<DecorKind> = new Set(['pond']);
/** Kinds drawn on a generator object's tile (they decorate it). */
export const ON_OBJECT_DECOR: ReadonlySet<DecorKind> = new Set(['treelights']);

const N = BLOCK_SIZE;
const DIRS: readonly [number, number][] = [
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1],
];

type BClass = 'house' | 'apt' | 'cafe' | 'shop' | 'civic' | 'ind' | 'farm';
interface Bld {
  x: number;
  y: number;
  w: number;
  d: number;
  cls: BClass;
}

function classify(style: string | undefined): BClass {
  switch (style) {
    case 'house':
    case 'cottage':
      return 'house';
    case 'apartment':
    case 'tower':
      return 'apt';
    case 'cafe':
      return 'cafe';
    case 'shop':
    case 'market':
      return 'shop';
    case 'warehouse':
    case 'industrial':
      return 'ind';
    case 'greenhouse':
    case 'farm':
      return 'farm';
    default:
      return 'civic';
  }
}

class Ctx {
  readonly bld = new Int16Array(N * N).fill(-1);
  readonly blocked = new Uint8Array(N * N);
  readonly used = new Uint8Array(N * N);
  readonly owner = new Int16Array(N * N).fill(-1);
  readonly blds: Bld[] = [];
  /** Perimeter tiles where a fence must leave a gap (driveway / path / parking exits). */
  readonly gaps = new Set<number>();
  /** Generator object kinds by block-local tile index (trees, benches…). */
  readonly objs = new Map<number, string>();
  constructor(
    readonly x0: number,
    readonly y0: number,
    readonly rng: Rng,
    readonly out: DecorItem[],
  ) {}
  static i(ox: number, oy: number) {
    return oy * N + ox;
  }
  inside(ox: number, oy: number) {
    return ox >= 0 && oy >= 0 && ox < N && oy < N;
  }
  /** Open ground: inside, no building, water, generator object or earlier decor. */
  free(ox: number, oy: number) {
    if (!this.inside(ox, oy)) return false;
    const i = Ctx.i(ox, oy);
    return this.bld[i]! < 0 && !this.blocked[i] && !this.used[i];
  }
  rectFree(ox: number, oy: number, w: number, d: number, pred: (x: number, y: number) => boolean = (x, y) => this.free(x, y)) {
    for (let y = oy; y < oy + d; y++) for (let x = ox; x < ox + w; x++) if (!pred(x, y)) return false;
    return true;
  }
  use(ox: number, oy: number, w = 1, d = 1) {
    for (let y = oy; y < oy + d; y++) for (let x = ox; x < ox + w; x++) if (this.inside(x, y)) this.used[Ctx.i(x, y)] = 1;
  }
  push(kind: DecorKind, ox: number, oy: number, w: number, d: number, rot: number, v: number, tier: 0 | 1 | 2) {
    this.out.push({
      kind,
      x: this.x0 + ox,
      y: this.y0 + oy,
      w,
      d,
      rot,
      v,
      tier,
    });
  }
  /** Centred prop of size (w, d) on tile (ox, oy). */
  prop(kind: DecorKind, ox: number, oy: number, w: number, d: number, rot: number, v: number, tier: 0 | 1 | 2) {
    const [pw, pd] = rot % 2 ? [d, w] : [w, d];
    this.push(kind, ox + (1 - pw) / 2, oy + (1 - pd) / 2, pw, pd, rot, v, tier);
    this.use(ox, oy);
  }
  /** Distance from a tile to the nearest block edge. */
  edgeDist(ox: number, oy: number) {
    return Math.min(ox, oy, N - 1 - ox, N - 1 - oy);
  }
  /** Outward direction(s) of a perimeter tile (rot index), or -1. */
  outward(ox: number, oy: number) {
    if (oy === N - 1) return 1;
    if (ox === N - 1) return 0;
    if (oy === 0) return 3;
    if (ox === 0) return 2;
    return -1;
  }
  /** Random pick among the best-scored candidates (score ≥ 0). */
  pick<T>(cands: T[], score: (c: T) => number): T | null {
    let best = -Infinity;
    let out: T[] = [];
    for (const c of cands) {
      const s = score(c);
      if (s < 0) continue;
      if (s > best + 1e-9) {
        best = s;
        out = [c];
      } else if (Math.abs(s - best) <= 1e-9) out.push(c);
    }
    return out.length ? out[Math.floor(this.rng.next() * out.length)]! : null;
  }
  tiles(pred: (x: number, y: number) => boolean) {
    const out: [number, number][] = [];
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (pred(x, y)) out.push([x, y]);
    return out;
  }
  /** The row of tiles right in front of building face `dir`. */
  faceTiles(b: Bld, dir: number): [number, number][] {
    const out: [number, number][] = [];
    if (dir === 0) for (let y = b.y; y < b.y + b.d; y++) out.push([b.x + b.w, y]);
    if (dir === 2) for (let y = b.y; y < b.y + b.d; y++) out.push([b.x - 1, y]);
    if (dir === 1) for (let x = b.x; x < b.x + b.w; x++) out.push([x, b.y + b.d]);
    if (dir === 3) for (let x = b.x; x < b.x + b.w; x++) out.push([x, b.y - 1]);
    return out;
  }
}

// ------------------------------------------------------------------ shared placements

/** Runs of a boolean edge predicate along one line → linear items. */
function edgeRuns(c: Ctx, kind: DecorKind, v: number, tier: 0 | 1 | 2, alongX: boolean, line: number, offset: number, thick: number, on: (k: number) => boolean) {
  let start = -1;
  for (let k = 0; k <= N; k++) {
    const ok = k < N && on(k);
    if (ok && start < 0) start = k;
    if (!ok && start >= 0) {
      if (k - start >= 1) {
        if (alongX) c.push(kind, start, line + offset - thick / 2, k - start, thick, 0, v, tier);
        else c.push(kind, line + offset - thick / 2, start, thick, k - start, 1, v, tier);
      }
      start = -1;
    }
  }
}

/** A fence/hedge around the block perimeter on tiles matching `on`, leaving gaps (and the corners' sides consistent). */
function perimeter(c: Ctx, kind: DecorKind, v: number, tier: 0 | 1 | 2, on: (ox: number, oy: number) => boolean, inset = 0.1, thick = 0.08) {
  const ok = (ox: number, oy: number) => on(ox, oy) && c.bld[Ctx.i(ox, oy)]! < 0 && !c.gaps.has(Ctx.i(ox, oy));
  edgeRuns(c, kind, v, tier, true, 0, inset, thick, (k) => ok(k, 0));
  edgeRuns(c, kind, v, tier, true, N, -inset, thick, (k) => ok(k, N - 1));
  edgeRuns(c, kind, v, tier, false, 0, inset, thick, (k) => ok(0, k));
  edgeRuns(c, kind, v, tier, false, N, -inset, thick, (k) => ok(N - 1, k));
}

/** Parking: asphalt strip + cars on most slots. Cars stand across the strip's short side. */
function parking(c: Ctx, ox: number, oy: number, w: number, d: number, fill: number) {
  c.push('parking', ox, oy, w, d, w > d ? 1 : 0, 0, 0);
  c.use(ox, oy, w, d);
  for (let y = oy; y < oy + d; y++)
    for (let x = ox; x < ox + w; x++) {
      if (!c.rng.chance(fill)) continue;
      const along = w > d ? 1 : 0;
      const face = along + (c.rng.chance(0.5) ? 2 : 0);
      const [cw, cd] = along ? [0.34, 0.68] : [0.68, 0.34];
      c.push('car', x + (1 - cw) / 2, y + (1 - cd) / 2, cw, cd, face, c.rng.int(0, 7), 1);
    }
}

/** Longest run (2..maxLen) of tiles matching pred along the block perimeter; returns [ox, oy, w, d]. */
function edgeStrip(c: Ctx, pred: (x: number, y: number) => boolean, maxLen: number): [number, number, number, number] | null {
  const cands: [number, number, number, number][] = [];
  const lines: [boolean, number][] = [
    [true, N - 1],
    [false, N - 1],
    [true, 0],
    [false, 0],
  ];
  for (const [alongX, line] of lines) {
    let start = -1;
    for (let k = 0; k <= N; k++) {
      const [x, y] = alongX ? [k, line] : [line, k];
      const ok = k < N && pred(x, y);
      if (ok && start < 0) start = k;
      if ((!ok || k - start >= maxLen) && start >= 0) {
        const len = Math.min(k - start, maxLen);
        if (len >= 2) cands.push(alongX ? [start, line, len, 1] : [line, start, 1, len]);
        start = ok ? k : -1;
      }
    }
  }
  return c.pick(cands, (s) => s[2] * s[3]);
}

/** Any free rectangle of size w×d (or d×w), scored by `score`. */
function freeRect(c: Ctx, w: number, d: number, score: (ox: number, oy: number, w: number, d: number) => number, pred?: (x: number, y: number) => boolean) {
  const cands: [number, number, number, number][] = [];
  for (const [ww, dd] of w === d
    ? [[w, d]]
    : [
        [w, d],
        [d, w],
      ])
    for (let oy = 0; oy + dd! <= N; oy++) for (let ox = 0; ox + ww! <= N; ox++) if (c.rectFree(ox, oy, ww!, dd!, pred)) cands.push([ox, oy, ww!, dd!]);
  return c.pick(cands, (r) => score(...r));
}

const touchesEdge = (ox: number, oy: number, w: number, d: number) => (ox === 0 || oy === 0 || ox + w === N || oy + d === N ? 1 : 0);

// ------------------------------------------------------------------ residential

function residential(c: Ctx) {
  const { rng } = c;
  // parcels: every open tile belongs to the nearest building (Chebyshev distance to its footprint)
  for (let oy = 0; oy < N; oy++)
    for (let ox = 0; ox < N; ox++) {
      const i = Ctx.i(ox, oy);
      if (c.bld[i]! >= 0) continue;
      let best = Infinity;
      c.blds.forEach((b, k) => {
        const dd = Math.max(b.x - ox, ox - (b.x + b.w - 1), 0, b.y - oy, oy - (b.y + b.d - 1));
        if (dd < best) {
          best = dd;
          c.owner[i] = k;
        }
      });
    }
  const ownedBy = (k: number) => (x: number, y: number) => c.free(x, y) && c.owner[Ctx.i(x, y)] === k;
  const houses = c.blds.map((b, k) => [b, k] as const).filter(([b]) => b.cls === 'house');
  const apts = c.blds.map((b, k) => [b, k] as const).filter(([b]) => b.cls === 'apt');

  // driveways (+ parked car, mailbox) and front paths to the nearest street
  for (const [b, k] of houses) {
    const own = ownedBy(k);
    let best: { dir: number; len: number; lane: number } | null = null;
    for (const dir of [1, 0, 3, 2]) {
      const [dx, dy] = DIRS[dir]!;
      // the lane next to the door side: 2nd column for ±y, 2nd row for ±x
      const lane = dy !== 0 ? b.x + b.w - 1 : b.y + b.d - 1;
      let x = dx > 0 ? b.x + b.w : dx < 0 ? b.x - 1 : lane;
      let y = dy > 0 ? b.y + b.d : dy < 0 ? b.y - 1 : lane;
      let len = 0;
      while (own(x, y)) {
        len++;
        x += dx;
        y += dy;
      }
      if (len < 1 || len > 3 || c.inside(x, y)) continue; // must reach the block edge
      if (!best || len < best.len) best = { dir, len, lane };
    }
    if (best) {
      const { dir, len, lane } = best;
      const [dx, dy] = DIRS[dir]!;
      const sx = dx > 0 ? b.x + b.w : dx < 0 ? b.x - len : lane;
      const sy = dy > 0 ? b.y + b.d : dy < 0 ? b.y - len : lane;
      const [w, d] = dx !== 0 ? [len, 1] : [1, len];
      if (dx !== 0) c.push('driveway', sx, sy + 0.2, w, 0.6, dir, 0, 0);
      else c.push('driveway', sx + 0.2, sy, 0.6, d, dir, 0, 0);
      c.use(sx, sy, w, d);
      const endX = dx > 0 ? sx + len - 1 : dx < 0 ? sx : sx;
      const endY = dy > 0 ? sy + len - 1 : dy < 0 ? sy : sy;
      c.gaps.add(Ctx.i(endX, endY));
      // the car stands at the house end, nose to the street
      if (rng.chance(0.7)) {
        const nx = dx > 0 ? sx : dx < 0 ? sx + len - 1 : sx;
        const ny = dy > 0 ? sy : dy < 0 ? sy + len - 1 : sy;
        const [cw, cd] = dx !== 0 ? [0.68, 0.34] : [0.34, 0.68];
        c.push('car', nx + (1 - cw) / 2 + dx * 0.1, ny + (1 - cd) / 2 + dy * 0.1, cw, cd, dir, rng.int(0, 7), 1);
      }
      // mailbox beside the driveway mouth
      const mx = dx !== 0 ? endX + (dx > 0 ? 0.75 : 0.15) : endX + 0.04;
      const my = dy !== 0 ? endY + (dy > 0 ? 0.75 : 0.15) : endY + 0.04;
      c.push('mailbox', mx, my, 0.1, 0.1, dir, rng.int(0, 3), 2);
    }
    // a narrow stone path from the front door (+y face, first column) if it reaches the street
    const px = b.x;
    let len = 0;
    while (own(px, b.y + b.d + len)) len++;
    if (len >= 1 && !c.inside(px, b.y + b.d + len) && !(best && best.dir === 1 && best.lane === px)) {
      c.push('path', px + 0.52, b.y + b.d, 0.28, len, 1, 0, 0);
      c.use(px, b.y + b.d, 1, len);
      c.gaps.add(Ctx.i(px, N - 1));
    }
  }

  // apartment parking along the street
  for (const [, k] of apts) {
    const s = edgeStrip(c, ownedBy(k), 4);
    if (!s || !rng.chance(0.85)) continue;
    parking(c, s[0], s[1], s[2], s[3], 0.7);
    for (let y = s[1]; y < s[1] + s[3]; y++) for (let x = s[0]; x < s[0] + s[2]; x++) c.gaps.add(Ctx.i(x, y));
  }
  // shops/cafes on the ground floor of residential towers get their terrace
  commerceFronts(c, false);

  // a small playground: in a courtyard (apartments) or, sometimes, a big backyard
  const nonHouse = (x: number, y: number) => c.free(x, y) && c.blds[c.owner[Ctx.i(x, y)]!]?.cls !== 'house';
  const pg =
    (apts.length ? freeRect(c, 2, 2, () => rng.next(), nonHouse) : null) ?? (rng.chance(0.3) ? freeRect(c, 2, 2, (ox, oy) => Math.min(c.edgeDist(ox, oy), 2) + rng.next()) : null);
  if (pg) {
    c.push('playground', pg[0] + 0.1, pg[1] + 0.1, 1.8, 1.8, rng.int(0, 1), rng.int(0, 3), 1);
    c.use(pg[0], pg[1], 2, 2);
    // a bench facing it
    const around: [number, number, number][] = [
      [pg[0], pg[1] + 2, 3],
      [pg[0] + 1, pg[1] + 2, 3],
      [pg[0] + 2, pg[1], 2],
      [pg[0] + 2, pg[1] + 1, 2],
      [pg[0] - 1, pg[1], 0],
      [pg[0], pg[1] - 1, 1],
    ];
    const bs = c.pick(around, ([x, y]) => (c.free(x, y) ? 1 : -1));
    if (bs) c.prop('bench', bs[0], bs[1], 0.5, 0.16, bs[2], 0, 2);
  }

  // backyards: shed, tree, garden bed — away from the street
  for (const [, k] of houses) {
    const own = ownedBy(k);
    const yard = () => c.tiles(own);
    const back = (t: [number, number]) => c.edgeDist(t[0], t[1]) + rng.next() * 0.5;
    if (rng.chance(0.5)) {
      const t = c.pick(yard(), back);
      if (t) c.prop('shed', t[0], t[1], 0.66, 0.56, rng.chance(0.5) ? 0 : 1, rng.int(0, 3), 1);
    }
    if (rng.chance(0.6)) {
      const t = c.pick(yard(), back);
      if (t) c.prop('tree', t[0], t[1], 0.6, 0.6, 0, rng.int(0, 3), 1);
    }
    if (rng.chance(0.6)) {
      const t = c.pick(yard(), () => rng.next());
      if (t) c.prop('gardenbed', t[0], t[1], 0.72, 0.44, rng.chance(0.5) ? 0 : 1, rng.int(0, 3), 2);
    }
  }
  // courtyards: a couple of trees and a bench
  for (const [, k] of apts) {
    for (let n = 0; n < 2; n++) {
      const t = c.pick(c.tiles(ownedBy(k)), (p) => c.edgeDist(p[0], p[1]) + rng.next());
      if (t) c.prop('tree', t[0], t[1], 0.6, 0.6, 0, rng.int(0, 3), 1);
    }
  }

  // property lines between houses (and between a house and anything else)
  const isHouse = (k: number) => k >= 0 && c.blds[k]!.cls === 'house';
  const lineOk = (a: [number, number], b: [number, number]) => {
    if (!c.inside(...a) || !c.inside(...b)) return false;
    const ia = Ctx.i(...a);
    const ib = Ctx.i(...b);
    if (c.bld[ia]! >= 0 || c.bld[ib]! >= 0) return false;
    const oa = c.owner[ia]!;
    const ob = c.owner[ib]!;
    return oa !== ob && (isHouse(oa) || isHouse(ob));
  };
  const style = rng.int(0, 2); // 0 white picket, 1 wooden, 2 hedge
  const inner: DecorKind = style === 2 ? 'hedge' : 'fence';
  for (let line = 1; line < N; line++) {
    edgeRuns(c, inner, style, 1, false, line, 0, inner === 'hedge' ? 0.22 : 0.07, (k) => lineOk([line - 1, k], [line, k]));
    edgeRuns(c, inner, style, 1, true, line, 0, inner === 'hedge' ? 0.22 : 0.07, (k) => lineOk([k, line - 1], [k, line]));
  }
  // front fences / hedges along the sidewalk
  const front = rng.int(0, 2);
  const fk: DecorKind = front === 2 ? 'hedge' : 'fence';
  perimeter(c, fk, front, 1, (x, y) => isHouse(c.owner[Ctx.i(x, y)]!), fk === 'hedge' ? 0.16 : 0.1, fk === 'hedge' ? 0.22 : 0.07);
  if (rng.chance(0.6)) perimeter(c, 'hedge', 2, 1, (x, y) => c.owner[Ctx.i(x, y)]! >= 0 && c.blds[c.owner[Ctx.i(x, y)]!]!.cls === 'apt', 0.16, 0.22);
}

// ------------------------------------------------------------------ commerce / civic / plaza

/** Terraces in front of cafes, bike racks and planters along shop fronts. */
function commerceFronts(c: Ctx, full: boolean) {
  const { rng } = c;
  for (const b of c.blds) {
    if (b.cls !== 'cafe' && !(full && b.cls === 'shop' && b.w >= 4)) continue;
    for (const dir of [1, 0, 3, 2]) {
      const t = c.faceTiles(b, dir).filter(([x, y]) => c.free(x, y));
      if (t.length < 2) continue;
      // contiguous run from the first tile
      const run = t.slice(0, Math.min(t.length, 3));
      const xs = run.map((p) => p[0]);
      const ys = run.map((p) => p[1]);
      const ox = Math.min(...xs);
      const oy = Math.min(...ys);
      const w = Math.max(...xs) - ox + 1;
      const d = Math.max(...ys) - oy + 1;
      if (w * d !== run.length) continue;
      c.push('terrace', ox, oy, w, d, dir, rng.int(0, 3), 1);
      c.use(ox, oy, w, d);
      break;
    }
  }
  if (!full) return;
  let racks = 0;
  let planters = 0;
  for (const b of c.blds) {
    for (const dir of [1, 0]) {
      for (const [x, y] of c.faceTiles(b, dir)) {
        if (!c.free(x, y)) continue;
        const r = rng.next();
        if (r < 0.22 && racks < 2 && (b.cls === 'shop' || b.cls === 'civic')) {
          c.prop('bikerack', x, y, 0.7, 0.3, dir + 1, rng.int(0, 2), 2);
          racks++;
        } else if (r < 0.6 && planters < 5) {
          c.prop('planter', x, y, 0.8, 0.34, dir + 1, rng.int(0, 3), 1);
          planters++;
        }
      }
    }
  }
}

function commerce(c: Ctx, kind: NovaBlock['kind']) {
  const { rng } = c;
  commerceFronts(c, true);
  // a small car park, preferably on the street
  if (rng.chance(kind === 'plaza' ? 0.25 : 0.8)) {
    const r = freeRect(c, 3, 2, (ox, oy, w, d) => touchesEdge(ox, oy, w, d) * 2 + rng.next());
    if (r) parking(c, r[0], r[1], r[2], r[3], 0.65);
  }
  // kiosks and an advertising pillar by the sidewalk
  const edgeFree = () => c.tiles((x, y) => c.free(x, y) && c.edgeDist(x, y) === 0);
  for (let n = 0; n < (kind === 'plaza' ? 2 : 1 + rng.int(0, 1)); n++) {
    const t = c.pick(edgeFree(), () => rng.next());
    if (t) c.prop('kiosk', t[0], t[1], 0.72, 0.56, c.outward(t[0], t[1]), rng.int(0, 3), 1);
  }
  const p = c.pick(edgeFree(), () => rng.next());
  if (p) c.prop('pillar', p[0], p[1], 0.32, 0.32, 0, rng.int(0, 3), 2);
  // a couple more benches on squares
  if (kind === 'plaza') {
    for (let n = 0; n < 2; n++) {
      const t = c.pick(
        c.tiles((x, y) => c.free(x, y) && c.edgeDist(x, y) >= 2),
        () => rng.next(),
      );
      if (t) c.prop('bench', t[0], t[1], 0.5, 0.16, rng.int(0, 1), 0, 2);
    }
  }
  // paving inlays on the biggest open areas (flat: may lie under trees)
  const open = (x: number, y: number) => c.inside(x, y) && c.bld[Ctx.i(x, y)]! < 0 && !c.used[Ctx.i(x, y)];
  for (let n = 0; n < 3; n++) {
    let best: [number, number, number, number] | null = null;
    for (const [w, d] of [
      [4, 4],
      [3, 4],
      [4, 3],
      [3, 3],
      [2, 4],
      [4, 2],
      [2, 3],
      [3, 2],
    ] as const) {
      best = freeRect(c, w, d, () => rng.next(), open);
      if (best) break;
    }
    if (!best) break;
    const [px, py, pw, pd] = best;
    c.push('paving', px, py, pw, pd, 0, rng.int(0, 2), 0);
    // big squares get a tree in a round planter in the middle (if no generator object is in the way)
    if (pw >= 3 && pd >= 3) {
      const tx = px + Math.floor((pw - 1) / 2);
      const ty = py + Math.floor((pd - 1) / 2);
      const tw = pw % 2 ? 1 : 2;
      const td = pd % 2 ? 1 : 2;
      if (c.rectFree(tx, ty, tw, td)) c.push('tree', px + pw / 2 - 0.35, py + pd / 2 - 0.35, 0.7, 0.7, 0, 4 + rng.int(0, 3), 1);
    }
    c.use(px, py, pw, pd);
  }
}

// ------------------------------------------------------------------ industrial

function industrial(c: Ctx) {
  const { rng } = c;
  // loading bays in front of warehouses / factories, a truck backed up to some of them
  const bays: [number, number][] = [];
  for (const b of c.blds) {
    if (b.cls !== 'ind' && b.cls !== 'shop') continue;
    for (const dir of [1, 0, 3, 2]) {
      const t = c.faceTiles(b, dir);
      if (!t.every(([x, y]) => c.free(x, y))) continue;
      const ox = Math.min(...t.map((p) => p[0]));
      const oy = Math.min(...t.map((p) => p[1]));
      const w = dir % 2 ? b.w : 1;
      const d = dir % 2 ? 1 : b.d;
      c.push('loadingbay', ox, oy, w, d, dir, 0, 0);
      c.use(ox, oy, w, d);
      bays.push(...t);
      for (const [x, y] of t) c.gaps.add(Ctx.i(x, y));
      // truck: needs the bay tile and the tile beyond it
      const [dx, dy] = DIRS[dir]!;
      const mid = t[Math.floor(t.length / 2) - (rng.chance(0.5) ? 1 : 0)] ?? t[0]!;
      if (rng.chance(0.75) && c.free(mid[0] + dx, mid[1] + dy)) {
        const tx = Math.min(mid[0], mid[0] + dx);
        const ty = Math.min(mid[1], mid[1] + dy);
        const [tw, td] = dx !== 0 ? [1.76, 0.44] : [0.44, 1.76];
        c.push('truck', tx + (dx !== 0 ? 0.12 : 0.28), ty + (dy !== 0 ? 0.12 : 0.28), tw, td, dir, rng.int(0, 3), 1);
        c.use(mid[0] + dx, mid[1] + dy);
        c.gaps.add(Ctx.i(mid[0] + dx, mid[1] + dy));
      }
      break;
    }
  }
  // forklift next to a bay
  const fk = c.pick(
    c.tiles((x, y) => c.free(x, y) && bays.some(([bx, by]) => Math.abs(bx - x) + Math.abs(by - y) === 1)),
    () => rng.next(),
  );
  if (fk) c.prop('forklift', fk[0], fk[1], 0.5, 0.3, rng.int(0, 3), 0, 1);
  // container stacks and pallet piles in the yard
  for (let n = 0; n < 3; n++) {
    const r = freeRect(c, 2, 1, (ox, oy) => (c.edgeDist(ox, oy) === 0 ? 1 + rng.next() : rng.next()));
    if (!r) break;
    c.push('containers', r[0] + 0.05, r[1] + 0.1, r[2] - 0.1, r[3] - 0.2, r[2] > r[3] ? 0 : 1, rng.int(0, 7), 1);
    c.use(r[0], r[1], r[2], r[3]);
  }
  for (let n = 0; n < 4; n++) {
    const t = c.pick(
      c.tiles((x, y) => c.free(x, y)),
      () => rng.next(),
    );
    if (t) c.prop('pallets', t[0], t[1], 0.8, 0.8, 0, rng.int(0, 3), n < 2 ? 1 : 2);
  }
  // chain-link fence around the yard with gates in the middle of each side
  const gate = (k: number) => k === 5 || k === 6;
  perimeter(c, 'chainfence', 0, 1, (x, y) => !(y === 0 || y === N - 1 ? gate(x) : gate(y)), 0.08, 0.05);
}

// ------------------------------------------------------------------ farm

/** Bitmask of 4-neighbours (bit = DIRS index) for which `on` holds: lets paths and tracks join up. */
function links(ox: number, oy: number, on: (x: number, y: number) => boolean) {
  let m = 0;
  DIRS.forEach(([dx, dy], k) => {
    if (on(ox + dx, oy + dy)) m |= 1 << k;
  });
  return m;
}

const FARM_GATE = (x: number, y: number) => (y === 0 || y === N - 1 ? x === 5 || x === 6 : x === 0 || x === N - 1 ? y === 5 || y === 6 : false);

function farm(c: Ctx) {
  const { rng } = c;
  // farmyard: a barn and a silo on a gravel yard in a block corner, the tractor parked in front
  const corner = (ox: number, oy: number, w: number, d: number) => (ox === 0 || ox + w === N ? 1 : 0) + (oy === 0 || oy + d === N ? 1 : 0);
  const yard = freeRect(c, 3, 3, (ox, oy, w, d) => corner(ox, oy, w, d) * 2 + rng.next());
  const apron: [number, number][] = [];
  if (yard) {
    const [ox, oy] = yard;
    c.push('farmyard', ox, oy, 3, 3, 0, rng.int(0, 3), 0);
    const dx = ox + 3 === N ? 1 : 0;
    const dy = oy + 3 === N ? 1 : 0;
    const bx = ox + dx;
    const by = oy + dy;
    // the barn door faces the free row of the yard
    c.push('barn', bx + 0.08, by + 0.12, 1.84, 1.76, dy ? 3 : 1, rng.int(0, 3), 1);
    c.use(bx, by, 2, 2);
    const sx = dx ? ox : ox + 2;
    const sy = dy ? oy + 2 : oy;
    c.prop('silo', sx, sy, 0.7, 0.7, 0, rng.int(0, 1), 1);
    for (let y = oy; y < oy + 3; y++) for (let x = ox; x < ox + 3; x++) if (c.free(x, y)) apron.push([x, y]);
    const t = apron[rng.int(0, apron.length - 1)];
    if (t) c.prop('tractor', t[0], t[1], 0.7, 0.42, rng.int(0, 3), rng.int(0, 1), 1);
    for (const [x, y] of apron) c.use(x, y);
  }
  // a dirt track from the yard to the nearest gate in the fence (breadth-first over open farmland)
  if (apron.length) {
    const prev = new Int16Array(N * N).fill(-2);
    const q: number[] = [];
    for (const [x, y] of apron) {
      prev[Ctx.i(x, y)] = -1;
      q.push(Ctx.i(x, y));
    }
    let end = -1;
    for (let h = 0; h < q.length && end < 0; h++) {
      const i = q[h]!;
      const x = i % N;
      const y = (i - x) / N;
      if (FARM_GATE(x, y) && prev[i] !== -1) {
        end = i;
        break;
      }
      for (const [ddx, ddy] of DIRS) {
        const nx = x + ddx;
        const ny = y + ddy;
        if (!c.free(nx, ny) || prev[Ctx.i(nx, ny)] !== -2) continue;
        prev[Ctx.i(nx, ny)] = i;
        q.push(Ctx.i(nx, ny));
      }
    }
    const track = new Set<number>();
    for (let i = end; i >= 0 && prev[i] !== -1; i = prev[i]!) track.add(i);
    const onTrack = (x: number, y: number) => track.has(Ctx.i(x, y)) || apron.some(([ax, ay]) => ax === x && ay === y);
    // outside the block: the track runs on through its gate to the sidewalk
    const isTrack = (x: number, y: number) => {
      if (c.inside(x, y)) return onTrack(x, y);
      const ix = Math.min(N - 1, Math.max(0, x));
      const iy = Math.min(N - 1, Math.max(0, y));
      return FARM_GATE(ix, iy) && onTrack(ix, iy);
    };
    for (const i of track) {
      const x = i % N;
      const y = (i - x) / N;
      c.push('track', x, y, 1, 1, 0, links(x, y, isTrack), 0);
      c.use(x, y);
    }
  }
  // a small pond (frozen in winter) away from the fence
  const pond = freeRect(c, 2, 2, (ox, oy, w, d) => (Math.min(c.edgeDist(ox, oy), c.edgeDist(ox + w - 1, oy + d - 1)) >= 1 ? rng.next() : -1));
  if (pond) {
    c.push('farmpond', pond[0], pond[1], pond[2], pond[3], 0, rng.int(0, 3), 0);
    c.use(pond[0], pond[1], pond[2], pond[3]);
  }
  // an orchard row along the fence
  for (const len of [5, 4, 3]) {
    const r = freeRect(c, len, 1, (ox, oy, w, d) => (touchesEdge(ox, oy, w, d) ? 1 + rng.next() : -1));
    if (!r) continue;
    const fruit = rng.int(0, 3);
    for (let y = r[1]; y < r[1] + r[3]; y++) for (let x = r[0]; x < r[0] + r[2]; x++) c.prop('orchard', x, y, 0.7, 0.7, 0, fruit, 1);
    break;
  }
  if (!yard) {
    const t1 = c.pick(
      c.tiles((x, y) => c.free(x, y) && c.edgeDist(x, y) <= 1),
      () => rng.next(),
    );
    if (t1) c.prop('tractor', t1[0], t1[1], 0.7, 0.42, rng.int(0, 3), rng.int(0, 1), 1);
  }
  // hay by the yard, harvest crates / pumpkins by the greenhouses and the barn
  const near = (x: number, y: number, pts: [number, number][]) => pts.some(([px, py]) => Math.max(Math.abs(px - x), Math.abs(py - y)) <= 1);
  for (let n = 0; n < 3; n++) {
    const t = c.pick(
      c.tiles((x, y) => c.free(x, y)),
      ([x, y]) => (yard && near(x, y, apron) ? 2 : 0) + rng.next(),
    );
    if (t) c.prop('haybales', t[0], t[1], 0.9, 0.9, 0, rng.int(0, 3), 1);
  }
  const fronts = c.blds.flatMap((b) => [...c.faceTiles(b, 1), ...c.faceTiles(b, 0)]);
  for (let n = 0; n < 2; n++) {
    const t = c.pick(
      c.tiles((x, y) => c.free(x, y)),
      ([x, y]) => (fronts.some(([fx, fy]) => fx === x && fy === y) || near(x, y, apron) ? 1 : 0) + rng.next(),
    );
    if (t) c.prop('harvest', t[0], t[1], 0.8, 0.8, rng.int(0, 3), rng.int(0, 3), 1);
  }
  const sc = c.pick(
    c.tiles((x, y) => c.free(x, y) && c.edgeDist(x, y) >= 2),
    () => rng.next(),
  );
  if (sc) c.prop('scarecrow', sc[0], sc[1], 0.3, 0.3, 0, 0, 2);
  // crops: row runs of open farmland; the crop changes every few rows; some rows get an irrigation line
  let crop = rng.int(0, 3);
  for (let oy = 0; oy < N; oy++) {
    if (oy % 3 === 0) crop = (crop + 1 + rng.int(0, 2)) % 4;
    edgeRuns(c, 'crops', crop, 0, true, oy, 0.5, 1, (k) => c.free(k, oy));
    if (oy % 3 === 1) edgeRuns(c, 'irrigation', 0, 2, true, oy, 0.5, 0.06, (k) => c.free(k, oy));
  }
  perimeter(c, 'farmfence', 0, 1, (x, y) => !FARM_GATE(x, y), 0.08, 0.06);
}

// ------------------------------------------------------------------ parks & plazas

const TREES = new Set(['oak', 'pine', 'streettree']);

/** String lights in some trees (winter only, drawn by the client). */
function treeLights(c: Ctx, share: number) {
  for (const [i, kind] of c.objs) {
    if (!TREES.has(kind) || !c.rng.chance(share)) continue;
    const x = i % N;
    c.push('treelights', x, (i - x) / N, 1, 1, 0, c.rng.int(0, 7), 1);
  }
}

/** Seasonal props on free tiles next to paths / squares: snowmen and sleds, leaf piles, picnic blankets… */
function seasonal(c: Ctx, n: number, score: (x: number, y: number) => number) {
  for (let k = 0; k < n; k++) {
    const t = c.pick(
      c.tiles((x, y) => c.free(x, y)),
      ([x, y]) => score(x, y) + c.rng.next(),
    );
    if (t) c.prop('seasonal', t[0], t[1], 0.8, 0.8, c.rng.int(0, 3), k + c.rng.int(0, 3) * 4, 1);
  }
}

function park(c: Ctx, b: NovaBlock) {
  const { rng } = c;
  const isPath = (x: number, y: number) => (c.inside(x, y) ? parkPathAt(b, x, y) : parkPathAt(b, Math.min(N - 1, Math.max(0, x)), Math.min(N - 1, Math.max(0, y))));
  const pathNear = (x: number, y: number) => DIRS.some(([dx, dy]) => c.inside(x + dx, y + dy) && parkPathAt(b, x + dx, y + dy));
  for (let oy = 0; oy < N; oy++)
    for (let ox = 0; ox < N; ox++) {
      if (!parkPathAt(b, ox, oy) || !c.free(ox, oy)) continue;
      c.push('parkpath', ox, oy, 1, 1, 0, links(ox, oy, isPath), 0);
      c.use(ox, oy);
    }
  if (b.pond) {
    const { x, y, w, h } = b.pond;
    c.push('pond', x, y, w, h, 0, rng.int(0, 3), 0);
  } else if (!b.buildings.length && c.rectFree(5, 5, 2, 2)) {
    c.push('centrepiece', 5.1, 5.1, 1.8, 1.8, 0, rng.int(0, 3), 1);
    c.use(5, 5, 2, 2);
  }
  // flower beds by the paths, benches facing them
  const beds = b.buildings.length ? 2 : 4;
  for (let k = 0; k < beds; k++) {
    const t = c.pick(
      c.tiles((x, y) => c.free(x, y) && (b.buildings.length > 0 || pathNear(x, y))),
      () => rng.next(),
    );
    if (t) c.prop('flowerbed', t[0], t[1], 0.8, 0.8, 0, rng.int(0, 3), 1);
  }
  for (let k = 0; k < 2; k++) {
    const t = c.pick(
      c.tiles((x, y) => c.free(x, y) && pathNear(x, y)),
      () => rng.next(),
    );
    if (t) {
      const [dx] = DIRS.find(([ddx, ddy]) => c.inside(t[0] + ddx, t[1] + ddy) && parkPathAt(b, t[0] + ddx, t[1] + ddy)) ?? [0, 1];
      // the bench's long side runs along the path
      c.prop('bench', t[0], t[1], 0.5, 0.16, dx !== 0 ? 1 : 0, 0, 1);
    }
  }
  seasonal(c, b.buildings.length ? 3 : 4, (x, y) => (pathNear(x, y) ? 1 : 0));
  treeLights(c, b.buildings.length ? 0.3 : 0.45);
}

/** Squares: a seasonal centrepiece near the middle, seasonal props, lights in the trees. */
function plaza(c: Ctx) {
  const r = freeRect(c, 2, 2, (ox, oy) => 10 - Math.abs(ox + 1 - N / 2) - Math.abs(oy + 1 - N / 2) + c.rng.next());
  if (r) {
    c.push('centrepiece', r[0] + 0.1, r[1] + 0.1, 1.8, 1.8, 0, c.rng.int(0, 3), 1);
    c.use(r[0], r[1], 2, 2);
  }
  seasonal(c, 2, (x, y) => (c.edgeDist(x, y) >= 1 ? 1 : 0));
  treeLights(c, 0.7);
}

// ------------------------------------------------------------------ entry points

/** Tile keys of generator objects (trees, benches, fountains) so decor never stands on them. */
const objKey = (x: number, y: number) => `${x},${y}`;

/** Decoration of one Nova City block (not lots: those come from {@link chunkDecor}). */
export function blockDecor(seed: number, b: NovaBlock, objects: ReadonlySet<string> | ReadonlyMap<string, string> = new Set()): DecorItem[] {
  const out: DecorItem[] = [];
  if (b.kind === 'lots') return out;
  const x0 = b.bx * GRID_PERIOD + BLOCK_START;
  const y0 = b.by * GRID_PERIOD + BLOCK_START;
  const c = new Ctx(x0, y0, new Rng(hash32(seed, b.bx, b.by, 0xdec0)), out);
  for (const [type, ox, oy] of b.buildings) {
    const def = getBuilding(type);
    const w = def?.w ?? 2;
    const d = def?.d ?? 2;
    const k = c.blds.length;
    c.blds.push({ x: ox, y: oy, w, d, cls: classify(def?.style) });
    for (let y = oy; y < oy + d; y++) for (let x = ox; x < ox + w; x++) if (c.inside(x, y)) c.bld[Ctx.i(x, y)] = k;
  }
  for (let oy = 0; oy < N; oy++)
    for (let ox = 0; ox < N; ox++) {
      const inPond = b.pond && ox >= b.pond.x && oy >= b.pond.y && ox < b.pond.x + b.pond.w && oy < b.pond.y + b.pond.h;
      const key = objKey(x0 + ox, y0 + oy);
      if (inPond || objects.has(key)) c.blocked[Ctx.i(ox, oy)] = 1;
      const kind = objects instanceof Map ? objects.get(key) : undefined;
      if (kind) c.objs.set(Ctx.i(ox, oy), kind);
    }

  switch (b.kind) {
    case 'residential':
      residential(c);
      break;
    case 'commerce':
    case 'civic':
    case 'plaza':
      commerce(c, b.kind);
      if (b.kind === 'plaza') plaza(c);
      break;
    case 'park':
      park(c, b);
      break;
    case 'industrial':
      industrial(c);
      break;
    case 'farm':
      farm(c);
      break;
  }
  return out;
}

let novaIndex: Map<string, NovaBlock> | null = null;

/**
 * All decoration of a chunk: block decor in Nova City plus one 'lot' item per 4×4 lot (Nova lots blocks and
 * developed territories). Pass the chunk's generator objects when you have them (saves regenerating the chunk).
 */
export function chunkDecor(seed: number, cx: number, cy: number, status: StatusLookup, objects?: readonly WorldObject[]): DecorItem[] {
  const nova = isNovaChunk(cx, cy);
  const st = nova ? 'developed' : status(cx, cy);
  if (st !== 'developed') return [];
  const out: DecorItem[] = [];
  if (nova) {
    novaIndex ??= new Map(novaBlocksNow().map((b) => [`${b.bx},${b.by}`, b]));
    const objs = new Map((objects ?? generateChunk(seed, cx, cy, status).objects).map((o) => [objKey(o.x, o.y), o.kind as string]));
    const per = CHUNK_SIZE / GRID_PERIOD;
    for (let j = 0; j < per; j++)
      for (let i = 0; i < per; i++) {
        const b = novaIndex.get(`${cx * per + i},${cy * per + j}`);
        if (b) out.push(...blockDecor(seed, b, objs));
      }
  }
  for (const l of chunkLots(seed, cx, cy, st))
    out.push({
      kind: 'lot',
      x: l.x,
      y: l.y,
      w: 4,
      d: 4,
      rot: 0,
      v: hash32(seed, l.x, l.y, 0x107) % 16,
      // tier 0: the lawn, path and snow marks are flat; the client adds props by quality level
      tier: 0,
    });
  return out;
}
