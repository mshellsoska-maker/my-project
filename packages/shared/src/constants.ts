/** Global, version-controlled constants shared by client, server and generators. */

/** Size of a world chunk, in tiles (square). */
export const CHUNK_SIZE = 32;

/** Isometric tile footprint on screen, in pixels at zoom 1. */
export const TILE_W = 64;
export const TILE_H = 32;
/** Screen height of one terrain elevation level, in pixels. */
export const LEVEL_H = 12;

/** Base seed of the persistent world. Changing it re-rolls all wild terrain. */
export const WORLD_SEED = 1337;
/** Bump when the deterministic generator changes output for existing coordinates. */
export const GENERATOR_VERSION = 1;

/** Game clock epoch. Game time is derived purely from server time. */
export const GAME_EPOCH_MS = Date.UTC(2026, 0, 1, 0, 0, 0);

/**
 * Nova City — the starting system city. The original centre occupies chunks (0,0)…(1,1) (tiles 0…63); the
 * expansion districts around it make the city chunks (-1,-1)…(2,2) (tiles -32…95). The centre point (32, 32)
 * did not move, so terrain and land prices around it are unchanged.
 */
export const NOVA_CITY = {
  id: 1,
  slug: 'nova-city',
  name: 'Nova City',
  originX: -32,
  originY: -32,
  size: 128,
} as const;
/** Where new players appear (in front of the Job Center in the original centre). */
export const SPAWN_POINT: readonly [number, number] = [33, 30];

/** Street grid period. All developed land repeats this grid so districts connect seamlessly. */
export const GRID_PERIOD = 16;
/**
 * Street grid layout inside one period (mod 16): 0 sidewalk, 1–2 road lanes, 3 sidewalk,
 * 4–15 block interior (12 tiles = three 4×4 lots). Chunks (32) hold exactly 2×2 blocks.
 */
export const ROAD_OFFSETS = [1, 2] as const;
export const SIDEWALK_OFFSETS = [0, 3] as const;
export const BLOCK_START = 4;
export const BLOCK_SIZE = 12;

export const MONEY_SYMBOL = 'PC';

/** Ranking periods are calendar months in UTC. */
export const RANKING_PERIOD_FORMAT = 'YYYY-MM';
