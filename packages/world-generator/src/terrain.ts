import { fbm, hashFloat, ridge } from '@parallel/game-engine';
import { Biome, CHUNK_SIZE, NOVA_CITY, Tile, type BiomeId, type TileId } from '@parallel/shared';

export interface TerrainSample {
  tile: TileId;
  height: number;
  biome: BiomeId;
}

const CITY_CX = NOVA_CITY.originX + NOVA_CITY.size / 2;
const CITY_CY = NOVA_CITY.originY + NOVA_CITY.size / 2;

function smoothstep(a: number, b: number, x: number) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/** Raw climate fields at a world tile. */
export function climateAt(seed: number, x: number, y: number) {
  const dist = Math.hypot(x - CITY_CX, y - CITY_CY);
  // Gentle land near the starting city; terrain gets wilder further away.
  const wild = smoothstep(40, 150, dist);
  let e = fbm(seed, x / 56, y / 56, 4);
  e = e * (0.35 + 0.65 * wild) + 0.08 * (1 - wild);
  const m = fbm(seed + 101, x / 70, y / 70, 3);
  const t = fbm(seed + 202, x / 160, y / 160, 2) * 0.8 - Math.max(0, -y - 200) / 900 + Math.max(0, y - 200) / 900;
  const riv = ridge(seed + 303, x / 90, y / 90);
  const riverMask = smoothstep(55, 90, dist);
  return { e, m, t, river: riv * riverMask, wild };
}

/** Deterministic wild terrain at a world tile. */
export function terrainAt(seed: number, x: number, y: number): TerrainSample {
  const { e, m, t, river } = climateAt(seed, x, y);
  if (river > 0.965 && e < 0.4) return { tile: Tile.WATER, height: 0, biome: Biome.RIVER };
  if (e < -0.42) return { tile: Tile.DEEP_WATER, height: 0, biome: Biome.LAKE };
  if (e < -0.3) return { tile: Tile.WATER, height: 0, biome: Biome.LAKE };
  if (e < -0.24) return { tile: Tile.SAND, height: 0, biome: Biome.COAST };
  if (t < -0.32) {
    const h = e > 0.3 ? Math.min(5, Math.floor((e - 0.2) * 10)) : 0;
    return { tile: Tile.SNOW, height: h, biome: Biome.SNOW };
  }
  if (t > 0.3 && m < -0.05) {
    const h = e > 0.4 ? 1 : 0;
    return { tile: Tile.DESERT, height: h, biome: Biome.DESERT };
  }
  if (e > 0.48) return { tile: Tile.ROCK, height: Math.min(6, 2 + Math.floor((e - 0.48) * 14)), biome: Biome.MOUNTAINS };
  if (e > 0.3) return { tile: m > 0.15 ? Tile.FOREST : Tile.GRASS, height: e > 0.39 ? 2 : 1, biome: Biome.HILLS };
  if (m > 0.12) return { tile: Tile.FOREST, height: 0, biome: Biome.FOREST };
  return { tile: Tile.GRASS, height: 0, biome: Biome.PLAINS };
}

/** Biome of a chunk = terrain biome at its center (stable, cheap). */
export function chunkBiome(seed: number, cx: number, cy: number): BiomeId {
  const c = CHUNK_SIZE / 2;
  const counts = new Map<BiomeId, number>();
  for (const [ox, oy] of [
    [c, c],
    [8, 8],
    [24, 8],
    [8, 24],
    [24, 24],
  ] as const) {
    const b = terrainAt(seed, cx * CHUNK_SIZE + ox, cy * CHUNK_SIZE + oy).biome;
    counts.set(b, (counts.get(b) ?? 0) + 1);
  }
  let best: BiomeId = Biome.PLAINS;
  let n = -1;
  for (const [b, k] of counts) if (k > n) [best, n] = [b, k];
  return best;
}

export type WildObjectKind = 'oak' | 'pine' | 'bush' | 'rock' | 'cactus' | 'snowpine' | 'palm' | 'flowers';

/** Natural decoration on a wild tile (null if none). */
export function wildObjectAt(seed: number, x: number, y: number, s: TerrainSample): { kind: WildObjectKind; v: number } | null {
  const r = hashFloat(seed ^ 0xdec0, x, y);
  const v = Math.floor(hashFloat(seed ^ 0xbeef, x, y) * 4);
  switch (s.tile) {
    case Tile.FOREST:
      if (r < 0.55) return { kind: s.biome === Biome.HILLS || r < 0.2 ? 'pine' : 'oak', v };
      if (r < 0.62) return { kind: 'bush', v };
      return null;
    case Tile.GRASS:
      if (r < 0.035) return { kind: 'oak', v };
      if (r < 0.05) return { kind: 'bush', v };
      if (r < 0.065) return { kind: 'flowers', v };
      if (r < 0.07) return { kind: 'rock', v };
      return null;
    case Tile.SNOW:
      if (r < 0.18) return { kind: 'snowpine', v };
      if (r < 0.22) return { kind: 'rock', v };
      return null;
    case Tile.ROCK:
      if (r < 0.12) return { kind: 'rock', v };
      if (r < 0.18) return { kind: 'pine', v };
      return null;
    case Tile.DESERT:
      if (r < 0.03) return { kind: 'cactus', v };
      if (r < 0.045) return { kind: 'rock', v };
      return null;
    case Tile.SAND:
      if (r < 0.03) return { kind: 'palm', v };
      return null;
    default:
      return null;
  }
}

/** Natural resource richness of a chunk, 0..100 each — used for production bonuses and UI. */
export function chunkResources(seed: number, cx: number, cy: number) {
  const biome = chunkBiome(seed, cx, cy);
  const base = (k: number) => Math.floor(hashFloat(seed ^ k, cx, cy) * 40);
  return {
    wood: base(1) + (biome === Biome.FOREST ? 60 : biome === Biome.HILLS ? 30 : 10),
    stone: base(2) + (biome === Biome.MOUNTAINS ? 60 : biome === Biome.HILLS ? 40 : 5),
    metal: base(3) + (biome === Biome.MOUNTAINS ? 50 : 0),
    fertility: base(4) + (biome === Biome.PLAINS || biome === Biome.RIVER ? 55 : biome === Biome.DESERT ? 0 : 20),
  };
}
