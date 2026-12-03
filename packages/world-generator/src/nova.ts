/**
 * Layout of Nova City: the original hand-designed centre (4×4 street blocks, phase 1) and the districts
 * around it added in the expansion (8×8 blocks = 128×128 tiles in all, phase 2).
 * Phase-1 buildings get stable ids 1..N (migration 0002); phase-2 buildings are inserted by 0007.
 */
import { BLOCK_START, GRID_PERIOD, NOVA_CITY, Tile, getBuilding, type TileId } from '@parallel/shared';
import { lotsOfBlock } from './layout';

export type NovaBlockKind = 'residential' | 'civic' | 'commerce' | 'park' | 'plaza' | 'industrial' | 'lots' | 'farm';

export interface NovaBlock {
  bx: number;
  by: number;
  kind: NovaBlockKind;
  ground: TileId;
  /** [buildingType, ox, oy] relative to the block interior origin. */
  buildings: [string, number, number][];
  pond?: { x: number; y: number; w: number; h: number };
  /** 1 = original centre (0002), 2 = expansion districts (0007). */
  phase?: 1 | 2;
}

export const NOVA_BLOCKS: NovaBlock[] = [
  { bx: 0, by: 0, kind: 'residential', ground: Tile.GRASS, buildings: [['house_sys', 1, 1], ['house_sys', 5, 1], ['house_sys', 9, 1], ['apartment_sys', 1, 6], ['apartment_sys', 5, 6], ['house_sys', 9, 6], ['house_sys', 9, 9]] },
  { bx: 1, by: 0, kind: 'civic', ground: Tile.PLAZA, buildings: [['bank', 1, 1], ['job_center', 6, 1], ['cafe', 10, 1], ['tower_res', 7, 7]] },
  { bx: 2, by: 0, kind: 'commerce', ground: Tile.PLAZA, buildings: [['clothing_store', 1, 1], ['grocery', 4, 1], ['home_store', 7, 1], ['apartment_sys', 1, 7], ['apartment_sys', 6, 7]] },
  { bx: 3, by: 0, kind: 'residential', ground: Tile.GRASS, buildings: [['tower_res', 1, 1], ['tower_res', 6, 1], ['house_sys', 1, 7], ['house_sys', 4, 7], ['house_sys', 7, 7], ['house_sys', 10, 7]] },
  { bx: 0, by: 1, kind: 'park', ground: Tile.PARK, buildings: [], pond: { x: 3, y: 4, w: 6, h: 4 } },
  { bx: 1, by: 1, kind: 'plaza', ground: Tile.PLAZA, buildings: [['city_hall', 4, 3]] },
  { bx: 2, by: 1, kind: 'commerce', ground: Tile.PLAZA, buildings: [['market', 1, 1], ['cafe', 8, 1], ['bus_station', 6, 7]] },
  { bx: 3, by: 1, kind: 'commerce', ground: Tile.PLAZA, buildings: [['business_tower', 1, 1], ['community_center', 7, 1], ['apartment_sys', 7, 7]] },
  { bx: 0, by: 2, kind: 'residential', ground: Tile.GRASS, buildings: [['house_sys', 1, 1], ['house_sys', 5, 1], ['house_sys', 9, 1], ['house_sys', 1, 5], ['house_sys', 9, 5], ['house_sys', 1, 9], ['house_sys', 5, 9], ['house_sys', 9, 9]] },
  { bx: 1, by: 2, kind: 'industrial', ground: Tile.PLAZA, buildings: [['construction_center', 1, 1], ['warehouse', 6, 1]] },
  { bx: 2, by: 2, kind: 'industrial', ground: Tile.PLAZA, buildings: [['factory', 1, 1], ['car_dealer', 7, 1], ['warehouse', 6, 7]] },
  { bx: 3, by: 2, kind: 'lots', ground: Tile.LOT, buildings: [] },
  { bx: 0, by: 3, kind: 'lots', ground: Tile.LOT, buildings: [] },
  { bx: 1, by: 3, kind: 'farm', ground: Tile.FARMLAND, buildings: [['greenhouse', 1, 1], ['greenhouse', 6, 1]] },
  { bx: 2, by: 3, kind: 'lots', ground: Tile.LOT, buildings: [] },
  { bx: 3, by: 3, kind: 'lots', ground: Tile.LOT, buildings: [] },
];

type B = [string, number, number][];
/** Building sets for the expansion districts; each kind has variants picked per block. */
const DISTRICT: Record<string, { kind: NovaBlockKind; ground: TileId; sets: B[]; pond?: NovaBlock['pond'] }> = {
  r: {
    kind: 'residential',
    ground: Tile.GRASS,
    sets: [
      [['house_sys', 1, 1], ['house_sys', 5, 1], ['house_sys', 9, 1], ['house_sys', 1, 5], ['house_sys', 9, 5], ['house_sys', 1, 9], ['house_sys', 5, 9], ['house_sys', 9, 9]],
      [['apartment_sys', 1, 1], ['house_sys', 6, 1], ['house_sys', 9, 1], ['house_sys', 6, 5], ['apartment_sys', 1, 7], ['house_sys', 9, 6], ['house_sys', 6, 9], ['house_sys', 9, 9]],
      [['house_sys', 1, 1], ['house_sys', 4, 1], ['house_sys', 7, 1], ['house_sys', 10, 1], ['apartment_sys', 1, 6], ['apartment_sys', 5, 6], ['house_sys', 9, 6], ['house_sys', 9, 9]],
    ],
  },
  t: {
    kind: 'residential',
    ground: Tile.GRASS,
    sets: [
      [['tower_res', 1, 1], ['tower_res', 6, 1], ['apartment_sys', 1, 7], ['cafe', 6, 7], ['house_sys', 9, 8]],
      [['tower_res', 1, 1], ['apartment_sys', 6, 1], ['tower_res', 1, 7], ['grocery', 6, 6], ['house_sys', 9, 9]],
    ],
  },
  c: {
    kind: 'commerce',
    ground: Tile.PLAZA,
    sets: [
      [['cafe', 1, 1], ['grocery', 4, 1], ['clothing_store', 7, 1], ['home_store', 1, 5], ['apartment_sys', 6, 6], ['cafe', 1, 9]],
      [['market', 1, 1], ['cafe', 7, 1], ['grocery', 10, 1], ['clothing_store', 1, 6], ['home_store', 5, 6], ['apartment_sys', 9, 7]],
      [['grocery', 1, 1], ['home_store', 4, 1], ['cafe', 8, 1], ['car_dealer', 1, 6], ['clothing_store', 6, 6], ['cafe', 9, 9]],
    ],
  },
  o: {
    kind: 'commerce',
    ground: Tile.PLAZA,
    sets: [
      [['business_tower', 1, 1], ['bank', 6, 1], ['cafe', 10, 1], ['job_center', 1, 7], ['community_center', 6, 7]],
      [['business_tower', 1, 1], ['business_tower', 6, 1], ['cafe', 10, 5], ['bank', 1, 7], ['grocery', 6, 8]],
    ],
  },
  i: {
    kind: 'industrial',
    ground: Tile.PLAZA,
    sets: [
      [['factory', 1, 1], ['warehouse', 7, 1], ['warehouse', 1, 7], ['construction_center', 7, 7]],
      [['factory', 1, 1], ['factory', 7, 1], ['warehouse', 1, 7], ['warehouse', 7, 7]],
    ],
  },
  f: { kind: 'farm', ground: Tile.FARMLAND, sets: [[['greenhouse', 1, 1], ['greenhouse', 6, 1], ['greenhouse', 1, 7]], [['greenhouse', 4, 4], ['house_sys', 9, 9]]] },
  p: { kind: 'park', ground: Tile.PARK, sets: [[]], pond: { x: 3, y: 4, w: 6, h: 4 } },
  q: { kind: 'park', ground: Tile.PARK, sets: [[]] },
  l: { kind: 'lots', ground: Tile.LOT, sets: [[]] },
  s: { kind: 'plaza', ground: Tile.PLAZA, sets: [[['bus_station', 4, 4]]] },
};

/** Expansion districts around the centre: rows by = -2…5, columns bx = -2…5; '#' is the original centre. */
const EXPANSION_MAP = [
  'f f r q t c r f',
  'f l r c o r l r',
  'r l # # # # c t',
  'p c # # # # o q',
  't r # # # # i i',
  'l r # # # # l i',
  'r c s t r c l f',
  'f r l r p r f f',
];

function expansionBlocks(): NovaBlock[] {
  const out: NovaBlock[] = [];
  EXPANSION_MAP.forEach((row, j) =>
    row.split(' ').forEach((ch, i) => {
      if (ch === '#') return;
      const d = DISTRICT[ch]!;
      const bx = i - 2;
      const by = j - 2;
      const set = d.sets[(((bx * 7 + by * 13) % d.sets.length) + d.sets.length) % d.sets.length]!;
      out.push({ bx, by, kind: d.kind, ground: d.ground, buildings: set, ...(d.pond ? { pond: d.pond } : {}), phase: 2 });
    }),
  );
  return out;
}
NOVA_BLOCKS.push(...expansionBlocks());

export interface SystemBuildingSeed {
  id: number;
  type: string;
  x: number;
  y: number;
  w: number;
  d: number;
  variant: number;
  phase: 1 | 2;
}

let cachedSeeds: SystemBuildingSeed[] | null = null;

/** System buildings with stable ids 1..N. */
export function novaSystemBuildings(): SystemBuildingSeed[] {
  if (cachedSeeds) return cachedSeeds;
  const out: SystemBuildingSeed[] = [];
  let id = 1;
  for (const b of NOVA_BLOCKS) {
    const x0 = b.bx * GRID_PERIOD + BLOCK_START;
    const y0 = b.by * GRID_PERIOD + BLOCK_START;
    for (const [type, ox, oy] of b.buildings) {
      const def = getBuilding(type);
      if (!def) throw new Error(`Nova layout references unknown building ${type}`);
      out.push({ id, type, x: x0 + ox, y: y0 + oy, w: def.w, d: def.d, variant: (id * 7) % 4, phase: b.phase ?? 1 });
      id++;
    }
  }
  cachedSeeds = out;
  return out;
}

/** Lots (4×4) offered for sale in Nova City (block coordinates are relative to the original centre). */
export function novaLots(phase?: 1 | 2): { x: number; y: number }[] {
  return NOVA_BLOCKS.filter((b) => b.kind === 'lots' && (phase === undefined || (b.phase ?? 1) === phase)).flatMap((b) => lotsOfBlock(b.bx, b.by));
}

let footprint: Uint8Array | null = null;
/** 1 where a system building stands (city-sized grid). */
export function novaFootprint(): Uint8Array {
  if (footprint) return footprint;
  const n = NOVA_CITY.size;
  footprint = new Uint8Array(n * n);
  for (const s of novaSystemBuildings())
    for (let y = s.y; y < s.y + s.d; y++) for (let x = s.x; x < s.x + s.w; x++) footprint[(y - NOVA_CITY.originY) * n + (x - NOVA_CITY.originX)] = 1;
  return footprint;
}

/** Block definition for an interior tile of Nova City. */
let blockIndex: Map<string, NovaBlock> | null = null;
export function novaBlockAt(x: number, y: number): NovaBlock | undefined {
  blockIndex ??= new Map(NOVA_BLOCKS.map((b) => [`${b.bx},${b.by}`, b]));
  return blockIndex.get(`${Math.floor(x / GRID_PERIOD)},${Math.floor(y / GRID_PERIOD)}`);
}
