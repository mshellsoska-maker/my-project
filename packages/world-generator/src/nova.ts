/**
 * Hand-designed layout of Nova City (64×64 tiles = 4×4 street blocks).
 * System buildings are seeded into the database from this list (stable order → stable ids).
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

export interface SystemBuildingSeed {
  id: number;
  type: string;
  x: number;
  y: number;
  w: number;
  d: number;
  variant: number;
}

let cachedSeeds: SystemBuildingSeed[] | null = null;

/** System buildings with stable ids 1..N. */
export function novaSystemBuildings(): SystemBuildingSeed[] {
  if (cachedSeeds) return cachedSeeds;
  const out: SystemBuildingSeed[] = [];
  let id = 1;
  for (const b of NOVA_BLOCKS) {
    const x0 = NOVA_CITY.originX + b.bx * GRID_PERIOD + BLOCK_START;
    const y0 = NOVA_CITY.originY + b.by * GRID_PERIOD + BLOCK_START;
    for (const [type, ox, oy] of b.buildings) {
      const def = getBuilding(type);
      if (!def) throw new Error(`Nova layout references unknown building ${type}`);
      out.push({ id, type, x: x0 + ox, y: y0 + oy, w: def.w, d: def.d, variant: (id * 7) % 4 });
      id++;
    }
  }
  cachedSeeds = out;
  return out;
}

/** Lots (4×4) offered for sale in Nova City. */
export function novaLots(): { x: number; y: number }[] {
  return NOVA_BLOCKS.filter((b) => b.kind === 'lots').flatMap((b) => lotsOfBlock(b.bx, b.by));
}

let footprint: Uint8Array | null = null;
/** 1 where a system building stands (64×64). */
export function novaFootprint(): Uint8Array {
  if (footprint) return footprint;
  const n = NOVA_CITY.size;
  footprint = new Uint8Array(n * n);
  for (const s of novaSystemBuildings())
    for (let y = s.y; y < s.y + s.d; y++) for (let x = s.x; x < s.x + s.w; x++) footprint[(y - NOVA_CITY.originY) * n + (x - NOVA_CITY.originX)] = 1;
  return footprint;
}

/** Block definition for an interior tile of Nova City. */
export function novaBlockAt(x: number, y: number): NovaBlock | undefined {
  const bx = Math.floor((x - NOVA_CITY.originX) / GRID_PERIOD);
  const by = Math.floor((y - NOVA_CITY.originY) / GRID_PERIOD);
  return NOVA_BLOCKS.find((b) => b.bx === bx && b.by === by);
}
