import { describe, expect, it } from 'vitest';
import { Rng, hash32 } from './rng';
import { screenToTile, screenToWorld, tileCenter, worldToScreen } from './iso';
import { compressPath, findPath, pathLength, pointAlong } from './pathfinding';
import { gameClock, lightAt } from './time';
import { weatherAt } from './weather';
import { DENOMS, JOB_TASK_KINDS, deliverDistances, deliverLength, deliverOptimal, fewestNotes, generateJobTask, registerTotal, scheduleOptimal, scoreJobTask, type AssemblePayload, type DeliverPayload, type LoadPayload, type RegisterPayload, type SchedulePayload, type StockPayload } from './jobtasks';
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

describe('job-themed shift tasks', () => {
  const kinds = JOB_TASK_KINDS;
  it('generate deterministically for every kind and difficulty', () => {
    for (const k of kinds)
      for (let d = 1; d <= 5; d++)
        for (let s = 1; s < 40; s++) expect(generateJobTask(k, s * 7919, d, k === 'stock' ? 'farm' : 'house')).toEqual(generateJobTask(k, s * 7919, d, k === 'stock' ? 'farm' : 'house'));
  });

  it('delivery: the optimal plan scores 1, a wasteful one less, an overloaded van 0', () => {
    for (let s = 1; s < 25; s++) {
      const p = generateJobTask('deliver', s, 3) as DeliverPayload;
      const dist = deliverDistances(p)!;
      expect(dist).not.toBeNull();
      const n = p.stops.length;
      // greedy valid answer: deliver in index order, reloading when full
      const ans: number[] = [];
      let load = 0;
      for (let i = 0; i < n; i++) {
        if (load + p.stops[i]!.size > p.capacity) {
          ans.push(n);
          load = 0;
        }
        ans.push(i);
        load += p.stops[i]!.size;
      }
      const sc = scoreJobTask('deliver', p, ans);
      expect(sc).toBeGreaterThan(0);
      expect(sc).toBeLessThanOrEqual(1);
      expect(deliverLength(p, dist, ans)).toBeGreaterThanOrEqual(deliverOptimal(p, dist));
      // no reloading at all: over capacity → invalid
      expect(scoreJobTask('deliver', p, Array.from({ length: n }, (_, i) => i))).toBe(0);
      expect(scoreJobTask('deliver', p, ans.slice(1))).toBe(0); // a parcel missing
    }
  });

  it('stock: right shelves (and expired goods in the bin) score 1', () => {
    const p = generateJobTask('stock', 42, 4, 'store') as StockPayload;
    const right = p.items.map((it) => (p.bin && it.expired ? p.shelves : it.cat));
    expect(scoreJobTask('stock', p, right)).toBe(1);
    expect(scoreJobTask('stock', p, right.map((x) => (x + 1) % (p.shelves + 1)))).toBe(0);
  });

  it('load: the generated boxes always fit perfectly; overlaps are invalid', () => {
    for (let s = 1; s < 30; s++) {
      const p = generateJobTask('load', s, 4) as LoadPayload;
      expect(p.boxes.reduce((a, b) => a + b.w * b.h, 0)).toBe(p.w * p.h);
    }
    const p: LoadPayload = { w: 4, h: 2, boxes: [{ w: 2, h: 2 }, { w: 2, h: 1 }, { w: 1, h: 2 }] };
    expect(scoreJobTask('load', p, [0, 0, 2, 0, 6, 1])).toBe(1); // 1×2 rotated to 2×1 fills the last two cells
    expect(scoreJobTask('load', p, [0, 0, 2, 0, 9999, 0])).toBe(0.75); // third box left out
    expect(scoreJobTask('load', p, [0, 0, 1, 0, 9999, 0])).toBe(0); // overlap
  });

  it('assemble: a build order scores 1; distractors and wrong order cost points', () => {
    const p = generateJobTask('assemble', 9, 4, 'car') as AssemblePayload;
    const order = p.parts.map((pt) => p.tray.indexOf(pt.id));
    expect(scoreJobTask('assemble', p, order)).toBe(1);
    const distractor = p.tray.findIndex((v) => v >= 100);
    expect(distractor).toBeGreaterThanOrEqual(0);
    expect(scoreJobTask('assemble', p, [distractor, ...order])).toBeCloseTo(0.85);
    expect(scoreJobTask('assemble', p, [...order].reverse())).toBeLessThan(0.5);
  });

  it('register: total, exact change and fewest notes', () => {
    const p = generateJobTask('register', 5, 4) as RegisterPayload;
    const total = registerTotal(p);
    let ch = p.paid - total;
    const notes = DENOMS.map((d) => {
      const n = Math.floor(ch / d);
      ch -= n * d;
      return n;
    });
    expect(scoreJobTask('register', p, [total, ...notes])).toBe(1);
    const ones = DENOMS.map((d) => (d === 1 ? p.paid - total : 0));
    expect(scoreJobTask('register', p, [total, ...ones])).toBeCloseTo(p.paid - total === fewestNotes(p.paid - total) ? 1 : 0.8);
    expect(scoreJobTask('register', p, [total + 1, ...notes])).toBeCloseTo(0.6);
  });

  it('schedule: balanced assignment scores 1, everything on one worker scores low', () => {
    const p = generateJobTask('schedule', 77, 3) as SchedulePayload;
    const all0 = p.jobs.map(() => 0);
    expect(scoreJobTask('schedule', p, all0)).toBeLessThan(0.3);
    // brute-force the best assignment and check it scores 1
    let best: number[] = all0;
    let bestMk = Infinity;
    const rec = (i: number, a: number[]) => {
      if (i === p.jobs.length) {
        const l = [0, 0, 0];
        a.forEach((w, j) => (l[w]! += p.jobs[j]!));
        const mk = Math.max(...l);
        if (mk < bestMk) [bestMk, best] = [mk, a.slice()];
        return;
      }
      for (let w = 0; w < 3; w++) rec(i + 1, [...a, w]);
    };
    rec(0, []);
    expect(scheduleOptimal(p)).toBe(bestMk);
    expect(scoreJobTask('schedule', p, best)).toBe(1);
  });
});
