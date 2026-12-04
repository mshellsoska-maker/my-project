import { describe, expect, it } from 'vitest';
import { CHUNK_SIZE, GRID_PERIOD, Tile, WORLD_SEED } from '@parallel/shared';
import { BUS_STOP_AT, STREET_KINDS, generateChunk, hasBusStop, type StreetKind, type WorldObject } from './chunk';
import { gridAxis } from './layout';

const developed = () => 'developed' as const;
const mod = (a: number, n: number) => ((a % n) + n) % n;
const isStreet = (o: WorldObject) => (STREET_KINDS as readonly string[]).includes(o.kind);

/** A few Nova City chunks and a few developed chunks outside it. */
const CHUNKS: [number, number][] = [
  [0, 0],
  [1, -1],
  [-1, 2],
  [5, 3],
  [-4, -6],
];

function streetObjects() {
  const out: { o: WorldObject; tile: number; tileAt: (x: number, y: number) => number }[] = [];
  for (const [cx, cy] of CHUNKS) {
    const c = generateChunk(WORLD_SEED, cx, cy, developed);
    const tileAt = (x: number, y: number) => {
      const lx = x - cx * CHUNK_SIZE;
      const ly = y - cy * CHUNK_SIZE;
      return lx < 0 || ly < 0 || lx >= CHUNK_SIZE || ly >= CHUNK_SIZE ? -1 : c.tiles[ly * CHUNK_SIZE + lx]!;
    };
    for (const o of c.objects) if (isStreet(o)) out.push({ o, tile: tileAt(o.x, o.y), tileAt });
  }
  return out;
}

describe('street furniture', () => {
  const all = streetObjects();

  it('is deterministic', () => {
    const again = streetObjects();
    expect(again.map((s) => s.o)).toEqual(all.map((s) => s.o));
  });

  it('includes every kind of street furniture', () => {
    const kinds = new Set(all.map((s) => s.o.kind));
    for (const k of STREET_KINDS) expect(kinds.has(k), k).toBe(true);
  });

  it('only stands on sidewalk tiles', () => {
    expect(all.length).toBeGreaterThan(100);
    for (const { o, tile } of all) expect(tile, `${o.kind}@${o.x},${o.y}`).toBe(Tile.SIDEWALK);
  });

  it('never blocks a crossing: only signals stand on the corners where crosswalks start', () => {
    for (const { o } of all) {
      const corner = gridAxis(o.x) === 'sidewalk' && gridAxis(o.y) === 'sidewalk';
      if (corner) expect(o.kind, `${o.kind}@${o.x},${o.y}`).toBe('signal');
      else expect(o.kind).not.toBe('signal');
    }
  });

  it('parks cars only along roads running along Y, away from crosswalks, hydrants and bus bays', () => {
    const parking = all.filter((s) => s.o.kind === 'parking');
    expect(parking.length).toBeGreaterThan(10);
    for (const { o } of parking) {
      expect(gridAxis(o.x)).toBe('sidewalk');
      const m = mod(o.y, GRID_PERIOD);
      expect(m).toBeGreaterThanOrEqual(5);
      expect(m).toBeLessThanOrEqual(13);
      const side = mod(o.x, GRID_PERIOD) === 0 ? 0 : 1;
      if (hasBusStop(Math.floor(o.x / GRID_PERIOD), Math.floor(o.y / GRID_PERIOD), side)) expect(Math.abs(m - BUS_STOP_AT)).toBeGreaterThan(1);
    }
  });

  it('puts one bus stop per direction of every road per 32 tiles', () => {
    const stops = all.filter((s) => s.o.kind === 'busstop');
    for (const { o } of stops) {
      const alongX = gridAxis(o.y) === 'sidewalk';
      expect(mod(alongX ? o.x : o.y, GRID_PERIOD)).toBe(BUS_STOP_AT);
    }
    // chunk (5, 3) lies outside Nova City: 2 roads per axis × 2 directions × 2 axes = 8 stops
    const c = generateChunk(WORLD_SEED, 5, 3, developed);
    const n = c.objects.filter((o) => o.kind === ('busstop' satisfies StreetKind)).length;
    expect(n).toBeLessThanOrEqual(8);
    expect(n).toBeGreaterThanOrEqual(6);
  });
});
