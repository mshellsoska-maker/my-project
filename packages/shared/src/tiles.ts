/** Terrain / surface tile identifiers. Stored compactly (Uint8Array) by the generator. */
export const Tile = {
  GRASS: 0,
  FOREST: 1,
  SAND: 2,
  WATER: 3,
  DEEP_WATER: 4,
  SNOW: 5,
  ROCK: 6,
  DIRT: 7,
  ROAD: 8,
  SIDEWALK: 9,
  PLAZA: 10,
  PARK: 11,
  LOT: 12,
  BRIDGE: 13,
  FARMLAND: 14,
  DESERT: 15,
} as const;
export type TileId = (typeof Tile)[keyof typeof Tile];

export const TILE_NAMES: Record<TileId, string> = {
  0: 'grass',
  1: 'forest',
  2: 'sand',
  3: 'water',
  4: 'deep_water',
  5: 'snow',
  6: 'rock',
  7: 'dirt',
  8: 'road',
  9: 'sidewalk',
  10: 'plaza',
  11: 'park',
  12: 'lot',
  13: 'bridge',
  14: 'farmland',
  15: 'desert',
};

export function isWater(t: number): boolean {
  return t === Tile.WATER || t === Tile.DEEP_WATER;
}
export function isRoadLike(t: number): boolean {
  return t === Tile.ROAD || t === Tile.BRIDGE;
}
/** Tiles that pedestrians / the travel planner can walk on. */
export function isWalkable(t: number): boolean {
  return (
    t === Tile.ROAD ||
    t === Tile.BRIDGE ||
    t === Tile.SIDEWALK ||
    t === Tile.PLAZA ||
    t === Tile.PARK
  );
}

export const Biome = {
  PLAINS: 'plains',
  FOREST: 'forest',
  HILLS: 'hills',
  MOUNTAINS: 'mountains',
  COAST: 'coast',
  DESERT: 'desert',
  SNOW: 'snow',
  RIVER: 'river',
  LAKE: 'lake',
} as const;
export type BiomeId = (typeof Biome)[keyof typeof Biome];
export const BIOMES: BiomeId[] = Object.values(Biome);

export type ChunkStatus = 'wild' | 'developing' | 'developed';

export function chunkKey(cx: number, cy: number): string {
  return `${cx}:${cy}`;
}
export function parseChunkKey(key: string): [number, number] | null {
  const m = /^(-?\d{1,6}):(-?\d{1,6})$/.exec(key);
  if (!m) return null;
  return [Number(m[1]), Number(m[2])];
}
