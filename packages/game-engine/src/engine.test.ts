import { describe, expect, it } from 'vitest';
import { Rng, hash32 } from './rng';
import { screenToTile, screenToWorld, tileCenter, worldToScreen } from './iso';
import { compressPath, findPath, pathLength, pointAlong } from './pathfinding';
import { gameClock, lightAt } from './time';
import { weatherAt } from './weather';
import { generateTask, optimalRoute, scoreTask, type CashierPayload, type RoutePayload, type SequencePayload, type SortPayload } from './tasks';

describe('rng', () => {
  it('is deterministic', () => {
    const a = new Rng(42);
    const b = new Rng(42);
    for (let i = 0; i < 100; i++) expect(a.next()).toBe(b.next());
    expect(hash32(1, 2, 3)).toBe(hash32(1, 2, 3));
    expect(hash32(1, 2, 3)).not.toBe(hash32(1, 2, 4));
  });
  it('int stays in range', () => {
    const r = new Rng(7);
    for (let i = 0; i < 1000; i++) {
      const v = r.int(3, 9);
      expect(v).toBeGreaterThanOrEqual(3);
      expect(v).toBeLessThanOrEqual(9);
    }
  });
});

describe('isometric projection', () => {
  it('round-trips world ↔ screen', () => {
    for (const [x, y] of [[0, 0], [10, 3], [-5, 17], [31.5, 2.25]] as const) {
      const s = worldToScreen(x, y);
      const w = screenToWorld(s.x, s.y);
      expect(w.x).toBeCloseTo(x, 9);
      expect(w.y).toBeCloseTo(y, 9);
    }
  });
  it('picks the tile under the tile center', () => {
    for (const [x, y] of [[0, 0], [5, 9], [-3, 4], [40, -12]] as const) {
      const c = tileCenter(x, y);
      expect(screenToTile(c.x, c.y)).toEqual({ x, y });
    }
  });
});

describe('A* pathfinding', () => {
  const walls = new Set(['2,0', '2,1', '2,2', '2,3']);
  const grid = { cost: (x: number, y: number) => (walls.has(`${x},${y}`) ? Infinity : 1) };
  const bounds = { minX: 0, minY: 0, maxX: 6, maxY: 6 };
  it('finds the shortest path around walls', () => {
    const p = findPath(grid, 0, 0, 4, 0, { bounds })!;
    expect(p[0]).toEqual([0, 0]);
    expect(p[p.length - 1]).toEqual([4, 0]);
    expect(p.length - 1).toBe(12);
    const c = compressPath(p);
    expect(pathLength(c)).toBe(12);
  });
  it('returns null when unreachable', () => {
    const blocked = { cost: (x: number) => (x === 3 ? Infinity : 1) };
    expect(findPath(blocked, 0, 0, 5, 5, { bounds })).toBeNull();
  });
  it('interpolates positions along a path', () => {
    const pts: [number, number][] = [[0, 0], [4, 0], [4, 4]];
    expect(pointAlong(pts, 0)).toMatchObject({ x: 0, y: 0 });
    expect(pointAlong(pts, 0.5)).toMatchObject({ x: 4, y: 0 });
    expect(pointAlong(pts, 1)).toMatchObject({ x: 4, y: 4 });
  });
});

describe('game clock', () => {
  const DAY = 120 * 60 * 1000;
  it('cycles through phases', () => {
    const epoch = 0;
    expect(gameClock(0, DAY, epoch).phase).toBe('night');
    expect(gameClock(DAY * (12 / 24), DAY, epoch).phase).toBe('day');
    expect(gameClock(DAY * (18 / 24), DAY, epoch).phase).toBe('sunset');
    expect(gameClock(DAY * 1.25, DAY, epoch).day).toBe(1);
  });
  it('light is darkest at night', () => {
    expect(lightAt(2)).toBeLessThan(0.2);
    expect(lightAt(12)).toBe(1);
  });
});

describe('weather', () => {
  it('is deterministic per region and slot', () => {
    const t = Date.UTC(2026, 6, 1, 12);
    expect(weatherAt(1, 0, 0, 'plains', t)).toEqual(weatherAt(1, 3, 3, 'plains', t));
    expect(weatherAt(1, 0, 0, 'desert', t).kind).not.toBe('snow');
  });
});

describe('work mini-tasks', () => {
  it('sort: perfect answer scores 1', () => {
    const p = generateTask('sort', 123) as SortPayload;
    expect(scoreTask('sort', p, p.items.map((i) => i.cat))).toBe(1);
    expect(scoreTask('sort', p, [])).toBe(0);
  });
  it('route: optimal order scores 1, bad orders less', () => {
    const p = generateTask('route', 99, 2) as RoutePayload;
    const best = optimalRoute(p);
    expect(best).toBeGreaterThan(0);
    const identity = p.stops.map((_, i) => i);
    const s = scoreTask('route', p, identity);
    expect(s).toBeGreaterThan(0);
    expect(s).toBeLessThanOrEqual(1);
    expect(scoreTask('route', p, [0, 0, 0, 0, 0])).toBe(0);
  });
  it('cashier: total and change', () => {
    const p = generateTask('cashier', 5) as CashierPayload;
    const total = p.lines.reduce((s, l) => s + l.price * l.qty, 0);
    expect(scoreTask('cashier', p, [total, p.paid - total])).toBe(1);
    expect(scoreTask('cashier', p, [total, 0])).toBe(p.paid - total === 0 ? 1 : 0.5);
  });
  it('sequence: prefix scoring', () => {
    const p = generateTask('sequence', 77) as SequencePayload;
    expect(scoreTask('sequence', p, p.sequence)).toBe(1);
    expect(scoreTask('sequence', p, [...p.sequence.slice(0, 2), 99])).toBeCloseTo(2 / p.sequence.length);
  });
  it('same seed → same payload', () => {
    expect(generateTask('route', 1)).toEqual(generateTask('route', 1));
  });
});
