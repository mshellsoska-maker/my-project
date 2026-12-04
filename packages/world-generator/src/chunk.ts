import { hashFloat } from '@parallel/game-engine';
import {
  Biome,
  CHUNK_SIZE,
  GRID_PERIOD,
  LOT_SIZE,
  NOVA_CITY,
  Tile,
  isWater,
  type BiomeId,
  type ChunkStatus,
  type TileId,
} from '@parallel/shared';
import { blockOf, gridAxis, gridCell, inNovaCity, lotsOfBlock } from './layout';
import { novaBlockAt, novaFootprint, novaLots } from './nova';
import { chunkBiome, terrainAt, wildObjectAt, type WildObjectKind } from './terrain';

export type StatusLookup = (cx: number, cy: number) => ChunkStatus;

export interface ResolvedTile {
  tile: TileId;
  height: number;
  biome: BiomeId;
}

export const floorDiv = (a: number, n: number) => Math.floor(a / n);
const mod = (a: number, n: number) => ((a % n) + n) % n;

export function chunkOf(x: number, y: number): [number, number] {
  return [floorDiv(x, CHUNK_SIZE), floorDiv(y, CHUNK_SIZE)];
}

export function isNovaChunk(cx: number, cy: number): boolean {
  const n = NOVA_CITY.size / CHUNK_SIZE;
  const ox = NOVA_CITY.originX / CHUNK_SIZE;
  const oy = NOVA_CITY.originY / CHUNK_SIZE;
  return cx >= ox && cy >= oy && cx < ox + n && cy < oy + n;
}

function novaTile(x: number, y: number): ResolvedTile {
  const cell = gridCell(x, y);
  if (cell === 'road') return { tile: Tile.ROAD, height: 0, biome: Biome.PLAINS };
  if (cell === 'sidewalk') return { tile: Tile.SIDEWALK, height: 0, biome: Biome.PLAINS };
  const b = novaBlockAt(x, y);
  if (!b) return { tile: Tile.GRASS, height: 0, biome: Biome.PLAINS };
  const { ox, oy } = blockOf(x, y);
  if (b.pond && ox >= b.pond.x && oy >= b.pond.y && ox < b.pond.x + b.pond.w && oy < b.pond.y + b.pond.h)
    return { tile: Tile.WATER, height: 0, biome: Biome.PLAINS };
  return { tile: b.ground, height: 0, biome: Biome.PLAINS };
}

/** The single source of truth for what is on a world tile, given chunk development statuses. */
export function resolveTile(seed: number, x: number, y: number, status: StatusLookup): ResolvedTile {
  if (inNovaCity(x, y)) return novaTile(x, y);
  const base = terrainAt(seed, x, y);
  const [cx, cy] = chunkOf(x, y);
  if (status(cx, cy) !== 'developed') return base;
  const cell = gridCell(x, y);
  const water = isWater(base.tile);
  if (cell === 'road') return { tile: water ? Tile.BRIDGE : Tile.ROAD, height: 0, biome: base.biome };
  if (water) return { tile: base.tile, height: 0, biome: base.biome };
  if (cell === 'sidewalk') return { tile: Tile.SIDEWALK, height: 0, biome: base.biome };
  return { tile: Tile.LOT, height: 0, biome: base.biome };
}

/** Street furniture placed on sidewalk tiles by `streetObject` (see STREET_KINDS). */
export type StreetKind = 'signal' | 'hydrant' | 'bin' | 'busstop' | 'streetbench' | 'newsbox' | 'bikerack' | 'parking';
export const STREET_KINDS: readonly StreetKind[] = ['signal', 'hydrant', 'bin', 'busstop', 'streetbench', 'newsbox', 'bikerack', 'parking'];
export type ObjectKind = WildObjectKind | StreetKind | 'lamp' | 'bench' | 'fountain' | 'hedge' | 'streettree';

export interface WorldObject {
  x: number;
  y: number;
  kind: ObjectKind;
  v: number;
}

export interface ChunkData {
  cx: number;
  cy: number;
  status: ChunkStatus;
  biome: BiomeId;
  tiles: Uint8Array;
  heights: Uint8Array;
  objects: WorldObject[];
  /** 4×4 lot origins (world coords) available for plots in this chunk. */
  lots: { x: number; y: number }[];
}

/**
 * True if the sidewalk run that starts at block index `k` along a road line has a bus stop on `side`
 * (0 = sidewalk at offset 0, 1 = offset 3). Stops alternate sides block by block, so each direction of
 * every road gets one stop per 32 tiles.
 */
export function hasBusStop(roadLine: number, k: number, side: number): boolean {
  return mod(roadLine + k + side, 2) === 0;
}
/** Along-road offset (mod GRID_PERIOD) of the bus stop shelter tile; the bus bay is this tile ± 1. */
export const BUS_STOP_AT = 8;

/**
 * Deterministic street furniture on a sidewalk tile. Layout along each 12-tile sidewalk run (offset m mod 16):
 * corners (m 0/3) hold traffic signals; 4 bin; 6/14 lamps; 10 street tree; 15 hydrant; the rest is street
 * furniture, bus stops (with a clear bus bay at 7–9) and, on roads along Y only, parked cars at the curb
 * (roads along X keep their outer edge as a bike lane). Nothing is placed on road tiles or crosswalks.
 */
function streetObject(x: number, y: number): WorldObject | null {
  const ax = gridAxis(x);
  const ay = gridAxis(y);
  if (ax === 'sidewalk' && ay === 'sidewalk') {
    // corner of an intersection: signal poles on two opposite corners (their heads face both ways)
    const cx = mod(x, GRID_PERIOD) === 0 ? 0 : 1;
    const cy = mod(y, GRID_PERIOD) === 0 ? 0 : 1;
    return cx !== cy ? { x, y, kind: 'signal', v: cx + cy * 2 } : null;
  }
  const alongX = ay === 'sidewalk' && ax === 'block';
  if (!alongX && !(ax === 'sidewalk' && ay === 'block')) return null;
  const along = alongX ? x : y;
  const across = alongX ? y : x;
  const m = mod(along, GRID_PERIOD);
  const side = mod(across, GRID_PERIOD) === 0 ? 0 : 1;
  const line = floorDiv(across, GRID_PERIOD);
  const k = floorDiv(along, GRID_PERIOD);
  const h = hashFloat(x, y, alongX ? 11 : 13);
  if (m === 6 || m === 14) return { x, y, kind: 'lamp', v: alongX ? 0 : 1 };
  if (m === 10) return { x, y, kind: 'streettree', v: Math.floor(hashFloat(x, y, alongX ? 3 : 5) * 4) };
  if (m === 4) return { x, y, kind: 'bin', v: Math.floor(h * 2) };
  if (m === 15) return h < 0.6 ? { x, y, kind: 'hydrant', v: 0 } : null;
  const stop = hasBusStop(line, k, side);
  if (stop && m === BUS_STOP_AT) return { x, y, kind: 'busstop', v: 0 };
  if (stop && (m === BUS_STOP_AT - 1 || m === BUS_STOP_AT + 1)) return null;
  if (!alongX && h < 0.42) return { x, y, kind: 'parking', v: Math.floor(hashFloat(x, y, 17) * 8) };
  switch (m) {
    case 5:
      return h < 0.5 ? { x, y, kind: 'bikerack', v: 0 } : null;
    case 7:
      return h > 0.7 ? { x, y, kind: 'newsbox', v: Math.floor(h * 10) % 3 } : null;
    case 8:
    case 11:
      return h > 0.45 ? { x, y, kind: 'streetbench', v: 0 } : null;
    case 12:
      return h > 0.75 ? { x, y, kind: 'bikerack', v: 0 } : null;
    case 13:
      return h > 0.8 ? { x, y, kind: 'newsbox', v: Math.floor(h * 10) % 3 } : null;
    default:
      return null;
  }
}

/**
 * Footpaths of a plain park block (no buildings), in block-interior coordinates: a ring around the middle
 * (around the pond where there is one) and four spokes out to the sidewalks. Trees keep off these tiles and
 * the decor draws the gravel (see decor.ts `park()`).
 */
export function parkPathAt(b: { kind: string; buildings: readonly unknown[] }, ox: number, oy: number): boolean {
  if (b.kind !== 'park' || b.buildings.length) return false;
  if ((oy === 3 || oy === 8) && ox >= 2 && ox <= 9) return true;
  if ((ox === 2 || ox === 9) && oy >= 3 && oy <= 8) return true;
  return (ox === 6 && oy <= 2) || (ox === 5 && oy >= 9) || (oy === 5 && ox <= 1) || (oy === 6 && ox >= 10);
}
/** The 2×2 lawn in the middle of a pond-less park (a seasonal centrepiece stands there). */
export const parkCentreAt = (ox: number, oy: number) => ox >= 5 && ox <= 6 && oy >= 5 && oy <= 6;

function novaObject(seed: number, x: number, y: number, t: TileId): WorldObject | null {
  if (t === Tile.SIDEWALK) return streetObject(x, y);
  if (t === Tile.ROAD || t === Tile.WATER || t === Tile.LOT) return null;
  const fp = novaFootprint();
  const n = NOVA_CITY.size;
  if (fp[(y - NOVA_CITY.originY) * n + (x - NOVA_CITY.originX)]) return null;
  const b = novaBlockAt(x, y);
  if (!b) return null;
  const { ox, oy } = blockOf(x, y);
  const r = hashFloat(seed ^ 0x7ee, x, y);
  const v = Math.floor(hashFloat(seed, x, y, 9) * 4);
  if (b.kind === 'plaza') {
    if (ox === 5 && oy === 9) return { x, y, kind: 'fountain', v: 0 };
    if ((ox === 0 || ox === 11) && (oy === 0 || oy === 11)) return { x, y, kind: 'oak', v };
    if ((ox === 1 || ox === 10) && oy % 3 === 0) return { x, y, kind: 'streettree', v };
    if (oy === 11 && ox % 3 === 1) return { x, y, kind: 'bench', v: 0 };
    return null;
  }
  if (b.kind === 'park') {
    if (b.pond && ox === b.pond.x - 2 && oy === b.pond.y + 2) return { x, y, kind: 'bench', v: 1 };
    if (parkPathAt(b, ox, oy) || (!b.pond && !b.buildings.length && parkCentreAt(ox, oy))) return null;
    if (r < 0.3) return { x, y, kind: r < 0.12 ? 'pine' : r < 0.24 ? 'oak' : 'bush', v };
    if (r < 0.36) return { x, y, kind: 'flowers', v };
    return null;
  }
  if (b.kind === 'residential') {
    if (r < 0.2) return { x, y, kind: r < 0.13 ? 'oak' : 'bush', v };
    if (r < 0.26) return { x, y, kind: 'flowers', v };
    return null;
  }
  if (b.kind === 'farm') return null;
  if (r < 0.06) return { x, y, kind: 'streettree', v };
  return null;
}

/** Generates the full deterministic base content of a chunk. */
export function generateChunk(seed: number, cx: number, cy: number, status: StatusLookup): ChunkData {
  const tiles = new Uint8Array(CHUNK_SIZE * CHUNK_SIZE);
  const heights = new Uint8Array(CHUNK_SIZE * CHUNK_SIZE);
  const objects: WorldObject[] = [];
  const st = isNovaChunk(cx, cy) ? 'developed' : status(cx, cy);
  const x0 = cx * CHUNK_SIZE;
  const y0 = cy * CHUNK_SIZE;
  for (let ly = 0; ly < CHUNK_SIZE; ly++) {
    for (let lx = 0; lx < CHUNK_SIZE; lx++) {
      const x = x0 + lx;
      const y = y0 + ly;
      const r = resolveTile(seed, x, y, status);
      const i = ly * CHUNK_SIZE + lx;
      tiles[i] = r.tile;
      heights[i] = r.height;
      let obj: WorldObject | null = null;
      if (inNovaCity(x, y)) obj = novaObject(seed, x, y, r.tile);
      else if (st === 'developed') obj = r.tile === Tile.SIDEWALK ? streetObject(x, y) : null;
      else {
        const w = wildObjectAt(seed, x, y, r);
        if (w) obj = { x, y, kind: w.kind, v: w.v };
      }
      if (obj) objects.push(obj);
    }
  }
  return { cx, cy, status: st, biome: isNovaChunk(cx, cy) ? Biome.PLAINS : chunkBiome(seed, cx, cy), tiles, heights, objects, lots: chunkLots(seed, cx, cy, st) };
}

/** Lots available in a developed chunk (water-free). */
export function chunkLots(seed: number, cx: number, cy: number, st: ChunkStatus): { x: number; y: number }[] {
  if (isNovaChunk(cx, cy)) {
    return novaLots().filter((l) => floorDiv(l.x, CHUNK_SIZE) === cx && floorDiv(l.y, CHUNK_SIZE) === cy);
  }
  if (st !== 'developed') return [];
  const out: { x: number; y: number }[] = [];
  const per = CHUNK_SIZE / GRID_PERIOD;
  for (let j = 0; j < per; j++)
    for (let i = 0; i < per; i++)
      for (const lot of lotsOfBlock(cx * per + i, cy * per + j)) {
        let ok = true;
        for (let y = lot.y; y < lot.y + LOT_SIZE && ok; y++)
          for (let x = lot.x; x < lot.x + LOT_SIZE && ok; x++) if (isWater(terrainAt(seed, x, y).tile)) ok = false;
        if (ok) out.push(lot);
      }
  return out;
}

/**
 * Travel cost of a tile for path planning. Vehicles strongly prefer roads.
 * Building footprints must be excluded by the caller.
 */
export function travelCost(tile: number, vehicle: boolean): number {
  switch (tile) {
    case Tile.ROAD:
    case Tile.BRIDGE:
      return 1;
    case Tile.SIDEWALK:
    case Tile.PLAZA:
      return vehicle ? 3 : 1;
    case Tile.PARK:
    case Tile.LOT:
    case Tile.GRASS:
    case Tile.FARMLAND:
    case Tile.DIRT:
    case Tile.SAND:
      return vehicle ? 5 : 2;
    case Tile.FOREST:
    case Tile.SNOW:
    case Tile.DESERT:
    case Tile.ROCK:
      return vehicle ? 8 : 3;
    default:
      return Infinity;
  }
}
