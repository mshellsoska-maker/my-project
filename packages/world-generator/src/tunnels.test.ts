import { describe, expect, it } from 'vitest';
import { CHUNK_SIZE, NOVA_CITY, WORLD_SEED, type ChunkStatus } from '@parallel/shared';
import { roadEndsAt, streetDistance, tunnelMouths } from './tunnels';

const wild = () => 'wild' as const;

describe('road tunnels', () => {
  it('puts a tunnel at every road leaving Nova City (8 two-lane roads per side)', () => {
    const n = NOVA_CITY.size / CHUNK_SIZE;
    const c0 = NOVA_CITY.originX / CHUNK_SIZE;
    const all = [];
    for (let cy = c0 - 1; cy <= c0 + n; cy++) for (let cx = c0 - 1; cx <= c0 + n; cx++) all.push(...tunnelMouths(WORLD_SEED, cx, cy, wild));
    expect(all).toHaveLength(32);
    const west = all.filter((m) => m.dx === -1);
    expect(west).toHaveLength(8);
    for (const m of west) expect(m.x).toBe(NOVA_CITY.originX);
    // mouths sit between the two lanes (grid rows 1 and 2 → boundary point at row 2)
    expect(new Set(all.map((m) => ((((m.dx ? m.y : m.x) % 16) + 16) % 16)))).toEqual(new Set([2]));
    // nothing inside the city
    expect(tunnelMouths(WORLD_SEED, 0, 0, wild)).toEqual([]);
  });

  it('detects road ends only at the edge of developed land', () => {
    expect(roadEndsAt(WORLD_SEED, -32, 1, -1, 0, wild)).toBe(true);
    expect(roadEndsAt(WORLD_SEED, -32, 1, 1, 0, wild)).toBe(false);
    expect(roadEndsAt(WORLD_SEED, 17, 95, 0, 1, wild)).toBe(true);
    // a developed territory next to the city continues its streets, and the tunnel moves outward
    const status = (cx: number, cy: number): ChunkStatus => (cx === -2 && cy === 0 ? 'developed' : 'wild');
    expect(roadEndsAt(WORLD_SEED, -32, 1, -1, 0, status)).toBe(false);
    expect(tunnelMouths(WORLD_SEED, -2, 0, status)).toEqual([]);
    expect(tunnelMouths(WORLD_SEED, -3, 0, status).map((m) => m.x)).toEqual([-64, -64]);
  });

  it('measures distance to streets continuously across chunk seams', () => {
    const a = streetDistance(-2, -1, wild);
    const b = streetDistance(-2, -2, wild);
    expect(a(-32, -10)).toBe(0);
    expect(a(-40, -32)).toBe(b(-40, -32));
    expect(b(-35, -36)).toBe(5);
    expect(streetDistance(-9, -9, wild)(-288, -288)).toBe(Infinity);
  });
});
