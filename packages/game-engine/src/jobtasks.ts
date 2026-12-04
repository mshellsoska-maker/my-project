/**
 * Job-themed shift tasks (deliver, stock shelves, load a truck, assemble by blueprint, cash register, schedule).
 * Like the classic tasks they are generated from a server-issued seed with the same code on client and server;
 * the server re-generates the payload on completion and scores the submitted answer (numbers only, >= 0).
 * The classic kinds in tasks.ts stay unchanged because championships replay them from stored seeds.
 */
import { Rng } from './rng';

export type JobTaskKind = 'deliver' | 'stock' | 'load' | 'assemble' | 'register' | 'schedule';
export const JOB_TASK_KINDS: readonly JobTaskKind[] = ['deliver', 'stock', 'load', 'assemble', 'register', 'schedule'];
export const isJobTask = (k: string): k is JobTaskKind => (JOB_TASK_KINDS as readonly string[]).includes(k);

/** Sentinel in answers: "skip this box" (load). */
export const SKIP = 9999;

// ---------------------------------------------------------------- deliver
export interface DeliverPayload {
  grid: number;
  depot: [number, number];
  /** Parcels: destination cell and size (load units). */
  stops: { at: [number, number]; size: number }[];
  /** Van capacity in load units. */
  capacity: number;
  /** Closed road cells (roadworks). */
  blocked: [number, number][];
}

// ---------------------------------------------------------------- stock
export type StockTheme = 'warehouse' | 'farm' | 'store';
export interface StockPayload {
  theme: StockTheme;
  /** Number of shelves (categories). */
  shelves: number;
  /** cat = shelf it belongs to, icon = which product of that category, expired = goes to the bin. */
  items: { cat: number; icon: number; expired: boolean }[];
  /** Whether a waste bin exists (answer value = shelves). */
  bin: boolean;
}

// ---------------------------------------------------------------- load
export interface LoadPayload {
  /** Truck bed size in cells. */
  w: number;
  h: number;
  boxes: { w: number; h: number }[];
}

// ---------------------------------------------------------------- assemble
export type AssembleTheme = 'house' | 'bike' | 'car' | 'machine';
export interface AssemblePayload {
  theme: AssembleTheme;
  /** Parts of the blueprint (ids within the theme) and what each needs installed first. */
  parts: { id: number; needs: number[] }[];
  /** Tray order shown to the player: blueprint part ids, plus distractors encoded as 100 + id of another theme's part. */
  tray: number[];
  /** Theme of each distractor (same order as distractors appear in the tray). */
  distractorThemes: AssembleTheme[];
}

// ---------------------------------------------------------------- register
export type RegisterTheme = 'shop' | 'office';
export interface RegisterPayload {
  theme: RegisterTheme;
  lines: { product: number; price: number; qty: number; discountPct: number }[];
  paid: number;
}
/** Notes and coins for change, largest first. */
export const DENOMS = [500, 100, 50, 10, 5, 1] as const;

// ---------------------------------------------------------------- schedule
export interface SchedulePayload {
  workers: number;
  /** Job durations in hours. */
  jobs: number[];
}

export type JobTaskPayload = DeliverPayload | StockPayload | LoadPayload | AssemblePayload | RegisterPayload | SchedulePayload;

/** Blueprints: part order is a valid build order; needs refer to part ids of the same theme. */
export const BLUEPRINTS: Record<AssembleTheme, { needs: number[] }[]> = {
  // 0 foundation, 1 walls, 2 floor, 3 door, 4 windows, 5 roof, 6 wiring, 7 paint
  house: [{ needs: [] }, { needs: [0] }, { needs: [0] }, { needs: [1] }, { needs: [1] }, { needs: [1] }, { needs: [1, 2] }, { needs: [3, 4, 6] }],
  // 0 frame, 1 fork, 2 wheels, 3 chain, 4 pedals, 5 seat, 6 brakes, 7 bell
  bike: [{ needs: [] }, { needs: [0] }, { needs: [0, 1] }, { needs: [0] }, { needs: [3] }, { needs: [0] }, { needs: [2] }, { needs: [1] }],
  // 0 chassis, 1 engine, 2 wheels, 3 seats, 4 body, 5 doors, 6 lights, 7 paint
  car: [{ needs: [] }, { needs: [0] }, { needs: [0] }, { needs: [0] }, { needs: [1, 3] }, { needs: [4] }, { needs: [4] }, { needs: [5, 6] }],
  // 0 base, 1 motor, 2 gearbox, 3 belt, 4 panel, 5 wiring, 6 cover, 7 test run
  machine: [{ needs: [] }, { needs: [0] }, { needs: [1] }, { needs: [1, 2] }, { needs: [0] }, { needs: [1, 4] }, { needs: [3, 5] }, { needs: [6] }],
};
const THEMES: AssembleTheme[] = ['house', 'bike', 'car', 'machine'];

// ---------------------------------------------------------------- helpers
const key = (x: number, y: number) => `${x},${y}`;

/** Grid BFS distances from a cell (streets; blocked cells cannot be entered). */
function bfs(grid: number, blocked: Set<string>, from: [number, number]): Map<string, number> {
  const d = new Map<string, number>([[key(from[0], from[1]), 0]]);
  const q: [number, number][] = [from];
  for (let i = 0; i < q.length; i++) {
    const [x, y] = q[i]!;
    const n = d.get(key(x, y))!;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= grid || ny >= grid || blocked.has(key(nx, ny)) || d.has(key(nx, ny))) continue;
      d.set(key(nx, ny), n + 1);
      q.push([nx, ny]);
    }
  }
  return d;
}

/** Distance matrix between depot (index n) and stops (0..n-1); null if something is unreachable. */
export function deliverDistances(p: DeliverPayload): number[][] | null {
  const blocked = new Set(p.blocked.map(([x, y]) => key(x, y)));
  const pts = [...p.stops.map((s) => s.at), p.depot];
  const m: number[][] = [];
  for (const a of pts) {
    const d = bfs(p.grid, blocked, a);
    const row: number[] = [];
    for (const b of pts) {
      const v = d.get(key(b[0], b[1]));
      if (v === undefined) return null;
      row.push(v);
    }
    m.push(row);
  }
  return m;
}

function permutations(n: number): number[][] {
  const out: number[][] = [];
  const a = Array.from({ length: n }, (_, i) => i);
  const rec = (k: number) => {
    if (k === n) return void out.push(a.slice());
    for (let i = k; i < n; i++) {
      [a[k], a[i]] = [a[i]!, a[k]!];
      rec(k + 1);
      [a[k], a[i]] = [a[i]!, a[k]!];
    }
  };
  rec(0);
  return out;
}

/** Length of a delivery answer (stop indices; n = drive back to the depot to reload), or null if invalid. */
export function deliverLength(p: DeliverPayload, dist: number[][], answer: number[]): number | null {
  const n = p.stops.length;
  const seen = new Set<number>();
  let at = n;
  let load = 0;
  let len = 0;
  for (const a of answer) {
    if (a === n) {
      if (at === n) return null; // pointless return
      len += dist[at]![n]!;
      at = n;
      load = 0;
      continue;
    }
    if (a < 0 || a >= n || seen.has(a)) return null;
    load += p.stops[a]!.size;
    if (load > p.capacity) return null;
    seen.add(a);
    len += dist[at]![a]!;
    at = a;
  }
  return seen.size === n ? len : null;
}

/** Shortest possible delivery (all orders × best split into trips). */
export function deliverOptimal(p: DeliverPayload, dist: number[][]): number {
  const n = p.stops.length;
  let best = Infinity;
  for (const perm of permutations(n)) {
    // dp[i]: best length having delivered perm[0..i) and standing at perm[i-1]
    const dp = new Array<number>(n + 1).fill(Infinity);
    dp[0] = 0;
    for (let i = 1; i <= n; i++) {
      for (let j = i - 1; j >= 0; j--) {
        let load = 0;
        for (let k = j; k < i; k++) load += p.stops[perm[k]!]!.size;
        if (load > p.capacity) break;
        let c = dp[j]! + (j > 0 ? dist[perm[j - 1]!]![n]! : 0) + dist[n]![perm[j]!]!;
        for (let k = j + 1; k < i; k++) c += dist[perm[k - 1]!]![perm[k]!]!;
        if (c < dp[i]!) dp[i] = c;
      }
    }
    if (dp[n]! < best) best = dp[n]!;
  }
  return best;
}

/** Splits a w×h rectangle into boxes no larger than 3×2 (any orientation), so a perfect packing exists. */
function cut(rng: Rng, w: number, h: number, out: { w: number; h: number }[]) {
  const fits = (a: number, b: number) => (a <= 3 && b <= 2) || (a <= 2 && b <= 3);
  if (fits(w, h) && (w * h <= 2 || rng.chance(0.55))) return void out.push({ w, h });
  const vertical = w > h ? true : w < h ? false : rng.chance(0.5);
  if (vertical && w > 1) {
    const k = rng.int(1, w - 1);
    cut(rng, k, h, out);
    cut(rng, w - k, h, out);
  } else if (h > 1) {
    const k = rng.int(1, h - 1);
    cut(rng, w, k, out);
    cut(rng, w, h - k, out);
  } else out.push({ w, h });
}

/** Cells covered by the load answer, or null if a box overlaps another or sticks out of the bed. */
export function loadPlacement(p: LoadPayload, answer: number[]): { placedArea: number } | null {
  if (answer.length !== p.boxes.length * 2) return null;
  const used = new Set<number>();
  let area = 0;
  for (let i = 0; i < p.boxes.length; i++) {
    const cell = answer[i * 2]!;
    const rot = answer[i * 2 + 1]!;
    if (cell === SKIP) continue;
    if (rot !== 0 && rot !== 1) return null;
    const b = p.boxes[i]!;
    const bw = rot ? b.h : b.w;
    const bh = rot ? b.w : b.h;
    const x0 = cell % p.w;
    const y0 = Math.floor(cell / p.w);
    if (cell < 0 || y0 >= p.h || x0 + bw > p.w || y0 + bh > p.h) return null;
    for (let y = y0; y < y0 + bh; y++)
      for (let x = x0; x < x0 + bw; x++) {
        const c = y * p.w + x;
        if (used.has(c)) return null;
        used.add(c);
      }
    area += bw * bh;
  }
  return { placedArea: area };
}

/** Optimal makespan of jobs on identical workers (brute force, jobs ≤ 9). */
export function scheduleOptimal(p: SchedulePayload): number {
  const loads = new Array<number>(p.workers).fill(0);
  let best = Infinity;
  const jobs = [...p.jobs].sort((a, b) => b - a);
  const rec = (i: number, cur: number) => {
    if (cur >= best) return;
    if (i === jobs.length) return void (best = cur);
    const tried = new Set<number>();
    for (let w = 0; w < p.workers; w++) {
      if (tried.has(loads[w]!)) continue; // symmetric workers
      tried.add(loads[w]!);
      loads[w]! += jobs[i]!;
      rec(i + 1, Math.max(cur, loads[w]!));
      loads[w]! -= jobs[i]!;
    }
  };
  rec(0, 0);
  return best;
}

export const registerTotal = (p: RegisterPayload) => p.lines.reduce((s, l) => s + Math.floor((l.price * l.qty * (100 - l.discountPct)) / 100), 0);
/** Fewest notes/coins for an amount (the denominations are canonical, so greedy is optimal). */
export function fewestNotes(amount: number): number {
  let n = 0;
  for (const d of DENOMS) {
    n += Math.floor(amount / d);
    amount %= d;
  }
  return n;
}

// ---------------------------------------------------------------- generation
export function generateJobTask(kind: JobTaskKind, seed: number, difficulty = 1, theme?: string): JobTaskPayload {
  const rng = new Rng(seed);
  const d = Math.max(1, Math.min(5, difficulty));
  switch (kind) {
    case 'deliver': {
      const grid = 8;
      const n = 4 + Math.min(3, d); // 5..7 parcels
      const capacity = d >= 4 ? 4 : 3;
      for (;;) {
        const used = new Set<string>();
        const cell = (): [number, number] => {
          for (;;) {
            const c: [number, number] = [rng.int(0, grid - 1), rng.int(0, grid - 1)];
            if (!used.has(key(c[0], c[1]))) {
              used.add(key(c[0], c[1]));
              return c;
            }
          }
        };
        const depot = cell();
        const stops = Array.from({ length: n }, () => ({ at: cell(), size: rng.chance(0.3 + d * 0.05) ? 2 : 1 }));
        const blocked = Array.from({ length: 2 + d * 2 }, () => cell());
        const p: DeliverPayload = { grid, depot, stops, capacity, blocked };
        if (deliverDistances(p)) return p;
      }
    }
    case 'stock': {
      const t: StockTheme = theme === 'farm' || theme === 'store' ? theme : 'warehouse';
      const shelves = d >= 3 ? 4 : 3;
      const n = 8 + Math.min(4, d);
      const bin = d >= 2;
      const items = Array.from({ length: n }, () => ({ cat: rng.int(0, shelves - 1), icon: rng.int(0, 2), expired: bin && rng.chance(0.18) }));
      return { theme: t, shelves, items, bin };
    }
    case 'load': {
      const w = d >= 3 ? 7 : 6;
      const h = 4;
      const boxes: { w: number; h: number }[] = [];
      cut(rng, w, h, boxes);
      // shown in random orientation and order
      return { w, h, boxes: rng.shuffle(boxes.map((b) => (rng.chance(0.5) ? { w: b.h, h: b.w } : b))) };
    }
    case 'assemble': {
      const t: AssembleTheme = THEMES.includes(theme as AssembleTheme) ? (theme as AssembleTheme) : rng.pick(THEMES);
      const bp = BLUEPRINTS[t];
      const count = Math.min(bp.length, 5 + Math.min(3, d)); // prefix of a build order is closed under needs
      const parts = bp.slice(0, count).map((p, id) => ({ id, needs: p.needs }));
      const tray = parts.map((p) => p.id);
      const distractorThemes: AssembleTheme[] = [];
      const extra = d >= 2 ? Math.min(3, d - 1) : 0;
      const others = THEMES.filter((x) => x !== t);
      for (let i = 0; i < extra; i++) {
        const ot = rng.pick(others);
        tray.push(100 + rng.int(0, BLUEPRINTS[ot].length - 1));
        distractorThemes.push(ot);
      }
      // shuffle tray and distractor themes together
      const zipped = tray.map((v, i) => ({ v, th: v >= 100 ? distractorThemes[i - parts.length]! : t }));
      rng.shuffle(zipped);
      return { theme: t, parts, tray: zipped.map((z) => z.v), distractorThemes: zipped.filter((z) => z.v >= 100).map((z) => z.th) };
    }
    case 'register': {
      const t: RegisterTheme = theme === 'office' ? 'office' : 'shop';
      const n = 2 + Math.min(3, d);
      const lines = Array.from({ length: n }, () => ({ product: rng.int(0, 11), price: rng.int(3, 30 + d * 12), qty: rng.int(1, 4), discountPct: 0 }));
      if (d >= 3) lines[rng.int(0, n - 1)]!.discountPct = rng.pick([10, 20, 50]);
      const total = lines.reduce((s, l) => s + Math.floor((l.price * l.qty * (100 - l.discountPct)) / 100), 0);
      const paid = Math.ceil((total + rng.int(1, 300)) / 50) * 50;
      return { theme: t, lines, paid };
    }
    case 'schedule': {
      const workers = 3;
      const n = 6 + Math.min(3, d); // 7..9 jobs
      return { workers, jobs: Array.from({ length: n }, () => rng.int(1, 8)) };
    }
  }
}

// ---------------------------------------------------------------- scoring
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));

/** Score in [0, 1]. Invalid answers score 0. */
export function scoreJobTask(kind: JobTaskKind, payload: JobTaskPayload, answer: number[]): number {
  switch (kind) {
    case 'deliver': {
      const p = payload as DeliverPayload;
      const dist = deliverDistances(p);
      if (!dist) return 0;
      const len = deliverLength(p, dist, answer);
      if (len === null) return 0;
      const best = deliverOptimal(p, dist);
      return len <= 0 ? 1 : clamp01((best / len) ** 2);
    }
    case 'stock': {
      const p = payload as StockPayload;
      if (answer.length !== p.items.length) return 0;
      let ok = 0;
      p.items.forEach((it, i) => {
        const want = p.bin && it.expired ? p.shelves : it.cat;
        if (answer[i] === want) ok++;
      });
      return ok / p.items.length;
    }
    case 'load': {
      const p = payload as LoadPayload;
      const r = loadPlacement(p, answer);
      if (!r) return 0;
      return clamp01(r.placedArea / (p.w * p.h));
    }
    case 'assemble': {
      const p = payload as AssemblePayload;
      const done = new Set<number>();
      let mistakes = 0;
      for (const i of answer) {
        const v = p.tray[i];
        if (v === undefined) return 0;
        if (v >= 100) {
          mistakes++;
          continue;
        }
        const part = p.parts[v];
        if (!part || done.has(v) || !part.needs.every((n) => done.has(n))) {
          mistakes++;
          continue;
        }
        done.add(v);
      }
      return clamp01(done.size / p.parts.length - 0.15 * mistakes);
    }
    case 'register': {
      const p = payload as RegisterPayload;
      if (answer.length !== 1 + DENOMS.length) return 0;
      const total = registerTotal(p);
      const change = p.paid - total;
      const notes = answer.slice(1);
      const given = notes.reduce((s, n, i) => s + n * DENOMS[i]!, 0);
      const count = notes.reduce((s, n) => s + n, 0);
      let score = 0;
      if (answer[0] === total) score += 0.4;
      if (given === change) score += 0.4;
      if (given === change && count === fewestNotes(change)) score += 0.2;
      return score;
    }
    case 'schedule': {
      const p = payload as SchedulePayload;
      if (answer.length !== p.jobs.length || answer.some((w) => w >= p.workers)) return 0;
      const loads = new Array<number>(p.workers).fill(0);
      answer.forEach((w, i) => (loads[w]! += p.jobs[i]!));
      const mk = Math.max(...loads);
      return clamp01((scheduleOptimal(p) / mk) ** 2);
    }
  }
}
