import { describe, expect, it } from 'vitest';
import { NOVA_CITY, Tile, WORLD_SEED, isWater } from '@parallel/shared';
import { generateChunk, parkPathAt, resolveTile } from './chunk';
import { FLAT_DECOR, LINEAR_DECOR, ON_OBJECT_DECOR, POND_DECOR, blockDecor, chunkDecor, type DecorItem } from './decor';
import { gridCell } from './layout';
import { novaBlocksNow, novaFootprint } from './nova';

const wild = () => 'wild' as const;
const developed = () => 'developed' as const;
const EPS = 1e-6;

const novaChunks: [number, number][] = [];
for (let cy = -1; cy <= 2; cy++) for (let cx = -1; cx <= 2; cx++) novaChunks.push([cx, cy]);

/** Tiles covered by an item's rectangle. */
function tilesOf(it: DecorItem): [number, number][] {
  const out: [number, number][] = [];
  for (let y = Math.floor(it.y + EPS); y < Math.ceil(it.y + it.d - EPS); y++) for (let x = Math.floor(it.x + EPS); x < Math.ceil(it.x + it.w - EPS); x++) out.push([x, y]);
  return out;
}

const footprint = (x: number, y: number) => {
  const n = NOVA_CITY.size;
  const lx = x - NOVA_CITY.originX;
  const ly = y - NOVA_CITY.originY;
  return lx >= 0 && ly >= 0 && lx < n && ly < n && novaFootprint()[ly * n + lx] === 1;
};

describe('block decor', () => {
  it('is deterministic', () => {
    for (const [cx, cy] of novaChunks) expect(chunkDecor(WORLD_SEED, cx, cy, wild)).toEqual(chunkDecor(WORLD_SEED, cx, cy, wild));
    expect(chunkDecor(WORLD_SEED, 6, 1, developed)).toEqual(chunkDecor(WORLD_SEED, 6, 1, developed));
  });

  it('decorates every built-up Nova block with a fair amount of props', () => {
    for (const b of novaBlocksNow()) {
      if (b.kind === 'lots' || b.kind === 'park') continue;
      const items = blockDecor(WORLD_SEED, b);
      const props = items.filter((i) => !FLAT_DECOR.has(i.kind) && !LINEAR_DECOR.has(i.kind));
      expect(props.length, `${b.kind} block ${b.bx},${b.by}`).toBeGreaterThanOrEqual(3);
    }
  });

  it('stays inside block interiors: never on roads, sidewalks, water, building footprints or generator objects', () => {
    let n = 0;
    for (const [cx, cy] of novaChunks) {
      const gen = generateChunk(WORLD_SEED, cx, cy, wild);
      const objs = new Set(gen.objects.map((o) => `${o.x},${o.y}`));
      for (const it of chunkDecor(WORLD_SEED, cx, cy, wild, gen.objects)) {
        expect(it.w).toBeGreaterThan(0);
        expect(it.d).toBeGreaterThan(0);
        for (const [x, y] of tilesOf(it)) {
          n++;
          const where = `${it.kind} at ${x},${y}`;
          expect(gridCell(x, y), where).toBe('block');
          if (!POND_DECOR.has(it.kind)) expect(isWater(resolveTile(WORLD_SEED, x, y, wild).tile), where).toBe(false);
          expect(footprint(x, y), where).toBe(false);
          if (ON_OBJECT_DECOR.has(it.kind)) expect(objs.has(`${x},${y}`), where).toBe(true);
          else if (!LINEAR_DECOR.has(it.kind) && it.kind !== 'paving') expect(objs.has(`${x},${y}`), where).toBe(false);
        }
      }
    }
    expect(n).toBeGreaterThan(1000);
  });

  it('props do not overlap each other', () => {
    for (const [cx, cy] of novaChunks) {
      const occ = new Map<string, string>();
      for (const it of chunkDecor(WORLD_SEED, cx, cy, wild)) {
        if (FLAT_DECOR.has(it.kind) || LINEAR_DECOR.has(it.kind) || ON_OBJECT_DECOR.has(it.kind) || it.kind === 'mailbox') continue;
        // big vehicles span two tiles; everything else stays on its own tile(s)
        for (const [x, y] of tilesOf(it)) {
          const k = `${x},${y}`;
          expect(occ.get(k), `${it.kind} on ${occ.get(k)} at ${k}`).toBeUndefined();
          occ.set(k, it.kind);
        }
      }
    }
  });

  it('marks every 4×4 lot (Nova lots blocks and developed land) and nothing in the wild', () => {
    const lots = novaChunks.flatMap(([cx, cy]) => chunkDecor(WORLD_SEED, cx, cy, wild).filter((i) => i.kind === 'lot'));
    expect(lots.length).toBe(novaBlocksNow().filter((b) => b.kind === 'lots').length * 9);
    for (const l of lots) for (const [x, y] of tilesOf(l)) expect(resolveTile(WORLD_SEED, x, y, wild).tile).toBe(Tile.LOT);
    const dev = chunkDecor(WORLD_SEED, 6, 1, developed);
    expect(dev.length).toBeGreaterThan(0);
    expect(dev.every((i) => i.kind === 'lot')).toBe(true);
    expect(chunkDecor(WORLD_SEED, 6, 1, wild)).toEqual([]);
  });

  const at = (it: DecorItem, b: { bx: number; by: number }) => [Math.floor(it.x) - (b.bx * 16 + 4), Math.floor(it.y) - (b.by * 16 + 4)] as const;

  it('gives every farm a yard (barn + silo), a pond, an orchard row and a track that reaches a fence gate', () => {
    const farms = novaBlocksNow().filter((b) => b.kind === 'farm');
    expect(farms.length).toBeGreaterThanOrEqual(5);
    for (const b of farms) {
      const items = blockDecor(WORLD_SEED, b);
      const kinds = new Set(items.map((i) => i.kind));
      const where = `farm ${b.bx},${b.by}`;
      for (const k of ['farmyard', 'barn', 'silo', 'farmpond', 'orchard', 'haybales', 'harvest', 'crops', 'farmfence'] as const) expect(kinds.has(k), `${where}: ${k}`).toBe(true);
      // the track (or the yard itself) touches a gate tile on the block edge
      const tiles = items.filter((i) => i.kind === 'track' || i.kind === 'farmyard').flatMap((i) => tilesOf(i).map(([x, y]) => [x - (b.bx * 16 + 4), y - (b.by * 16 + 4)] as const));
      const gate = ([x, y]: readonly [number, number]) => ((y === 0 || y === 11) && (x === 5 || x === 6)) || ((x === 0 || x === 11) && (y === 5 || y === 6));
      expect(tiles.some(gate), `${where}: track reaches a gate`).toBe(true);
      // the pond keeps one tile off the fence
      for (const p of items.filter((i) => i.kind === 'farmpond')) {
        const [x, y] = at(p, b);
        expect(Math.min(x, y, 11 - (x + p.w - 1), 11 - (y + p.d - 1)), where).toBeGreaterThanOrEqual(1);
      }
    }
  });

  it('lays footpaths through plain parks (trees keep off them) and puts lights only in trees', () => {
    for (const [cx, cy] of novaChunks) {
      const gen = generateChunk(WORLD_SEED, cx, cy, wild);
      const objs = new Map(gen.objects.map((o) => [`${o.x},${o.y}`, o.kind]));
      for (const it of chunkDecor(WORLD_SEED, cx, cy, wild, gen.objects)) {
        if (it.kind === 'treelights') expect(['oak', 'pine', 'streettree']).toContain(objs.get(`${it.x},${it.y}`));
      }
    }
    const parks = novaBlocksNow().filter((b) => b.kind === 'park' && !b.buildings.length);
    expect(parks.length).toBeGreaterThanOrEqual(4);
    for (const b of parks) {
      const items = blockDecor(WORLD_SEED, b);
      const paths = items.filter((i) => i.kind === 'parkpath');
      let want = 0;
      for (let oy = 0; oy < 12; oy++) for (let ox = 0; ox < 12; ox++) if (parkPathAt(b, ox, oy)) want++;
      expect(paths.length, `park ${b.bx},${b.by}`).toBe(want);
      for (const p of paths) expect(p.v, 'every path tile joins a neighbour').toBeGreaterThan(0);
      expect(items.some((i) => (b.pond ? i.kind === 'pond' : i.kind === 'centrepiece'))).toBe(true);
      expect(items.filter((i) => i.kind === 'seasonal' || i.kind === 'flowerbed').length).toBeGreaterThanOrEqual(4);
    }
  });

  it('draws lots as flat items (tier 0) so the lawn shows on every quality level', () => {
    const lots = novaChunks.flatMap(([cx, cy]) => chunkDecor(WORLD_SEED, cx, cy, wild).filter((i) => i.kind === 'lot'));
    expect(lots.length).toBeGreaterThan(0);
    for (const l of lots) expect(l.tier).toBe(0);
  });
});
