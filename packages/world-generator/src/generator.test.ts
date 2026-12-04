import { describe, expect, it } from 'vitest';
import { CHUNK_SIZE, Tile, WORLD_SEED, getBuilding } from '@parallel/shared';
import { generateChunk, resolveTile, chunkLots } from './chunk';
import { NOVA_BLOCKS, NOVA_FILL, NOVA_FILLED_LOTS, novaFillBuildings, novaLots, novaSystemBuildings } from './nova';
import { gridCell, inNovaCity } from './layout';
import { terrainAt } from './terrain';

const wild = () => 'wild' as const;
const developed = () => 'developed' as const;

describe('world generator', () => {
  it('is deterministic for the same seed and coordinates', () => {
    const a = generateChunk(WORLD_SEED, 3, -2, wild);
    const b = generateChunk(WORLD_SEED, 3, -2, wild);
    expect(Array.from(a.tiles)).toEqual(Array.from(b.tiles));
    expect(a.objects).toEqual(b.objects);
    expect(a.biome).toBe(b.biome);
  });
  it('differs across seeds', () => {
    const a = generateChunk(1, 5, 5, wild);
    const b = generateChunk(2, 5, 5, wild);
    expect(Array.from(a.tiles)).not.toEqual(Array.from(b.tiles));
  });
  it('produces varied biomes far away', () => {
    const seen = new Set<string>();
    for (let cx = -30; cx <= 30; cx += 3) for (let cy = -30; cy <= 30; cy += 3) seen.add(terrainAt(WORLD_SEED, cx * 32, cy * 32).biome);
    expect(seen.size).toBeGreaterThanOrEqual(5);
  });
  it('Nova City has roads on the periodic grid and no water on roads', () => {
    for (let i = 0; i < 64; i++) {
      expect(resolveTile(WORLD_SEED, i, 1, wild).tile).toBe(Tile.ROAD);
      expect(resolveTile(WORLD_SEED, 17, i, wild).tile).toBe(Tile.ROAD);
    }
  });
  it('system buildings fit inside their blocks and do not overlap', () => {
    const occ = new Set<string>();
    for (const b of novaSystemBuildings()) {
      const def = getBuilding(b.type)!;
      for (let y = b.y; y < b.y + def.d; y++)
        for (let x = b.x; x < b.x + def.w; x++) {
          expect(gridCell(x, y)).toBe('block');
          const k = `${x},${y}`;
          expect(occ.has(k)).toBe(false);
          occ.add(k);
        }
    }
    expect(novaSystemBuildings().length).toBeGreaterThan(30);
    expect(NOVA_BLOCKS.length).toBe(64);
  });
  it('lots are on lot tiles, never overlapping', () => {
    const lots = novaLots();
    // 11 lot blocks were put on sale (0002 + 0007); the city fill built up 7 of them (0013)
    expect(novaLots(1).length + novaLots(2).length).toBe(99);
    expect(lots.length).toBe(36);
    expect(NOVA_FILLED_LOTS.length).toBe(63);
    const occ = new Set<string>();
    for (const l of lots)
      for (let y = l.y; y < l.y + 4; y++)
        for (let x = l.x; x < l.x + 4; x++) {
          expect(resolveTile(WORLD_SEED, x, y, wild).tile).toBe(Tile.LOT);
          expect(occ.has(`${x},${y}`)).toBe(false);
          occ.add(`${x},${y}`);
        }
  });
  it('developed chunks continue the street grid seamlessly', () => {
    const c = generateChunk(WORLD_SEED, 2, 0, developed);
    // x = 65,66 are road lanes (64 + 1, 64 + 2)
    expect(c.tiles[0 * CHUNK_SIZE + 1]).toSatisfy((t: number) => t === Tile.ROAD || t === Tile.BRIDGE);
    expect(chunkLots(WORLD_SEED, 2, 0, 'developed').length).toBeLessThanOrEqual(36);
  });

  it('the expanded city places every system building inside a block, without overlaps', () => {
    const seen = new Set<string>();
    const all = novaSystemBuildings();
    expect(all.filter((b) => b.phase === 2).length).toBeGreaterThan(100);
    for (const b of all) {
      expect(inNovaCity(b.x, b.y) && inNovaCity(b.x + b.w - 1, b.y + b.d - 1), `${b.type}@${b.x},${b.y}`).toBe(true);
      for (let y = b.y; y < b.y + b.d; y++)
        for (let x = b.x; x < b.x + b.w; x++) {
          expect(gridCell(x, y), `${b.type}@${x},${y}`).toBe('block');
          expect(seen.has(`${x},${y}`), `overlap ${b.type}@${x},${y}`).toBe(false);
          seen.add(`${x},${y}`);
        }
    }
    expect(novaLots(2).length).toBeGreaterThan(40);
  });

  it('the city fill builds up only former lot blocks, inside them, without overlaps', () => {
    const lotBlocks = new Set(NOVA_BLOCKS.filter((b) => b.kind === 'lots').map((b) => `${b.bx},${b.by}`));
    for (const b of NOVA_FILL) expect(lotBlocks.has(`${b.bx},${b.by}`), `${b.bx},${b.by}`).toBe(true);
    const seen = new Set(novaSystemBuildings().flatMap((b) => Array.from({ length: b.w * b.d }, (_, i) => `${b.x + (i % b.w)},${b.y + Math.floor(i / b.w)}`)));
    const fill = novaFillBuildings();
    expect(fill.filter((b) => b.type === 'skyscraper' || b.type === 'sky_residence').length).toBeGreaterThanOrEqual(10);
    expect(fill.some((b) => b.type === 'ferris_wheel')).toBe(true);
    for (const b of fill)
      for (let y = b.y; y < b.y + b.d; y++)
        for (let x = b.x; x < b.x + b.w; x++) {
          expect(gridCell(x, y), `${b.type}@${x},${y}`).toBe('block');
          expect(resolveTile(WORLD_SEED, x, y, wild).tile, `${b.type}@${x},${y}`).not.toBe(Tile.LOT);
          expect(seen.has(`${x},${y}`), `overlap ${b.type}@${x},${y}`).toBe(false);
          seen.add(`${x},${y}`);
        }
  });
});
