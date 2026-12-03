/**
 * Work-shift mini tasks. The payload is generated from a server-issued seed with the same code on
 * client and server; the server re-generates it on completion and scores the submitted answer.
 */
import { Rng } from './rng';
import type { TaskKind } from '@parallel/shared';
import { generateJobTask, isJobTask, scoreJobTask, type JobTaskPayload } from './jobtasks';

export interface SortPayload {
  bins: number;
  items: { cat: number; shape: number }[];
}
export interface RoutePayload {
  depot: [number, number];
  stops: [number, number][];
  grid: number;
}
export interface CashierPayload {
  lines: { product: number; price: number; qty: number }[];
  paid: number;
}
export interface SequencePayload {
  size: number;
  sequence: number[];
}
export type TaskPayload = SortPayload | RoutePayload | CashierPayload | SequencePayload | JobTaskPayload;

/** `theme` picks the look of job tasks (warehouse/farm shelves, house/car blueprint…); classic kinds ignore it. */
export function generateTask(kind: TaskKind, seed: number, difficulty = 1, theme?: string): TaskPayload {
  if (isJobTask(kind)) return generateJobTask(kind, seed, difficulty, theme);
  const rng = new Rng(seed);
  const d = Math.max(1, Math.min(5, difficulty));
  switch (kind) {
    case 'sort': {
      const bins = d >= 3 ? 4 : 3;
      const n = 6 + Math.min(4, d);
      const items = Array.from({ length: n }, () => ({ cat: rng.int(0, bins - 1), shape: rng.int(0, 5) }));
      return { bins, items };
    }
    case 'route': {
      const grid = 8;
      const n = 3 + Math.min(3, d);
      const used = new Set<string>();
      const depot: [number, number] = [rng.int(0, grid - 1), rng.int(0, grid - 1)];
      used.add(depot.join(','));
      const stops: [number, number][] = [];
      while (stops.length < n) {
        const p: [number, number] = [rng.int(0, grid - 1), rng.int(0, grid - 1)];
        const k = p.join(',');
        if (used.has(k)) continue;
        used.add(k);
        stops.push(p);
      }
      return { depot, stops, grid };
    }
    case 'cashier': {
      const n = 2 + Math.min(3, d);
      const lines = Array.from({ length: n }, () => ({ product: rng.int(0, 11), price: rng.int(2, 40 + d * 10), qty: rng.int(1, 4) }));
      const total = lines.reduce((s, l) => s + l.price * l.qty, 0);
      const paid = Math.ceil((total + rng.int(1, 60)) / 10) * 10;
      return { lines, paid };
    }
    case 'sequence': {
      const size = 3;
      const len = 4 + Math.min(4, d);
      const sequence = Array.from({ length: len }, () => rng.int(0, size * size - 1));
      return { size, sequence };
    }
  }
}

function routeLength(depot: [number, number], stops: [number, number][], order: number[]): number {
  let [x, y] = depot;
  let len = 0;
  for (const i of order) {
    const s = stops[i]!;
    len += Math.abs(s[0] - x) + Math.abs(s[1] - y);
    [x, y] = s;
  }
  return len;
}

function permutations(n: number): number[][] {
  const out: number[][] = [];
  const a = Array.from({ length: n }, (_, i) => i);
  const rec = (k: number) => {
    if (k === n) {
      out.push(a.slice());
      return;
    }
    for (let i = k; i < n; i++) {
      [a[k], a[i]] = [a[i]!, a[k]!];
      rec(k + 1);
      [a[k], a[i]] = [a[i]!, a[k]!];
    }
  };
  rec(0);
  return out;
}

export function optimalRoute(p: RoutePayload): number {
  let best = Infinity;
  for (const perm of permutations(p.stops.length)) best = Math.min(best, routeLength(p.depot, p.stops, perm));
  return best;
}

/** Score in [0, 1]. Invalid answers score 0. */
export function scoreTask(kind: TaskKind, payload: TaskPayload, answer: number[]): number {
  if (isJobTask(kind)) return scoreJobTask(kind, payload as JobTaskPayload, answer);
  switch (kind) {
    case 'sort': {
      const p = payload as SortPayload;
      if (answer.length !== p.items.length) return 0;
      let ok = 0;
      p.items.forEach((it, i) => {
        if (answer[i] === it.cat) ok++;
      });
      return ok / p.items.length;
    }
    case 'route': {
      const p = payload as RoutePayload;
      const n = p.stops.length;
      if (answer.length !== n) return 0;
      const seen = new Set(answer);
      if (seen.size !== n || answer.some((i) => i < 0 || i >= n)) return 0;
      const len = routeLength(p.depot, p.stops, answer);
      const best = optimalRoute(p);
      if (len <= 0) return 1;
      return Math.max(0, Math.min(1, best / len) ** 2);
    }
    case 'cashier': {
      const p = payload as CashierPayload;
      const total = p.lines.reduce((s, l) => s + l.price * l.qty, 0);
      const change = p.paid - total;
      let ok = 0;
      if (answer[0] === total) ok++;
      if (answer[1] === change) ok++;
      return ok / 2;
    }
    case 'sequence': {
      const p = payload as SequencePayload;
      let k = 0;
      while (k < p.sequence.length && answer[k] === p.sequence[k]) k++;
      return k / p.sequence.length;
    }
  }
}
