/** A* on a 4-connected grid with a binary heap. Used by the server travel planner and client NPCs. */

export interface GridQuery {
  /** Cost to enter tile (x, y); `Infinity` = impassable. */
  cost(x: number, y: number): number;
}

class Heap {
  private items: number[] = [];
  private prio: number[] = [];
  get size() {
    return this.items.length;
  }
  push(item: number, p: number) {
    this.items.push(item);
    this.prio.push(p);
    let i = this.items.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (this.prio[parent]! <= this.prio[i]!) break;
      this.swap(i, parent);
      i = parent;
    }
  }
  pop(): number {
    const top = this.items[0]!;
    const lastItem = this.items.pop()!;
    const lastPrio = this.prio.pop()!;
    if (this.items.length > 0) {
      this.items[0] = lastItem;
      this.prio[0] = lastPrio;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1;
        const r = l + 1;
        let m = i;
        if (l < this.items.length && this.prio[l]! < this.prio[m]!) m = l;
        if (r < this.items.length && this.prio[r]! < this.prio[m]!) m = r;
        if (m === i) break;
        this.swap(i, m);
        i = m;
      }
    }
    return top;
  }
  private swap(a: number, b: number) {
    [this.items[a], this.items[b]] = [this.items[b]!, this.items[a]!];
    [this.prio[a], this.prio[b]] = [this.prio[b]!, this.prio[a]!];
  }
}

export interface PathOptions {
  /** Search bounds (inclusive min, exclusive max). */
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
  /** Abort after expanding this many nodes. */
  maxNodes?: number;
}

/**
 * Returns the list of tiles from start to goal (inclusive), or null when unreachable.
 * Start tile cost is ignored; goal must be passable.
 */
export function findPath(
  grid: GridQuery,
  sx: number,
  sy: number,
  gx: number,
  gy: number,
  opts: PathOptions,
): [number, number][] | null {
  const { minX, minY, maxX, maxY } = opts.bounds;
  const W = maxX - minX;
  const H = maxY - minY;
  if (W <= 0 || H <= 0) return null;
  const inside = (x: number, y: number) => x >= minX && y >= minY && x < maxX && y < maxY;
  if (!inside(sx, sy) || !inside(gx, gy)) return null;
  if (!Number.isFinite(grid.cost(gx, gy))) return null;
  const idx = (x: number, y: number) => (y - minY) * W + (x - minX);
  const gScore = new Float64Array(W * H).fill(Infinity);
  const came = new Int32Array(W * H).fill(-1);
  const closed = new Uint8Array(W * H);
  const start = idx(sx, sy);
  const goal = idx(gx, gy);
  gScore[start] = 0;
  const heap = new Heap();
  heap.push(start, 0);
  const maxNodes = opts.maxNodes ?? 50_000;
  let expanded = 0;
  const dirs = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ] as const;
  while (heap.size > 0) {
    const cur = heap.pop();
    if (cur === goal) break;
    if (closed[cur]) continue;
    closed[cur] = 1;
    if (++expanded > maxNodes) return null;
    const cx = (cur % W) + minX;
    const cy = Math.floor(cur / W) + minY;
    for (const [dx, dy] of dirs) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (!inside(nx, ny)) continue;
      const ni = idx(nx, ny);
      if (closed[ni]) continue;
      const c = grid.cost(nx, ny);
      if (!Number.isFinite(c)) continue;
      const g = gScore[cur]! + c;
      if (g < gScore[ni]!) {
        gScore[ni] = g;
        came[ni] = cur;
        heap.push(ni, g + Math.abs(nx - gx) + Math.abs(ny - gy));
      }
    }
  }
  if (!Number.isFinite(gScore[goal]!)) return null;
  const out: [number, number][] = [];
  let c = goal;
  while (c !== -1) {
    out.push([(c % W) + minX, Math.floor(c / W) + minY]);
    if (c === start) break;
    c = came[c]!;
  }
  out.reverse();
  return out;
}

/** Keep only corner points of a 4-connected path. */
export function compressPath(path: [number, number][]): [number, number][] {
  if (path.length <= 2) return path.slice();
  const out: [number, number][] = [path[0]!];
  for (let i = 1; i < path.length - 1; i++) {
    const [px, py] = path[i - 1]!;
    const [x, y] = path[i]!;
    const [nx, ny] = path[i + 1]!;
    if (x - px !== nx - x || y - py !== ny - y) out.push(path[i]!);
  }
  out.push(path[path.length - 1]!);
  return out;
}

/** Manhattan length of a corner-compressed path. */
export function pathLength(points: [number, number][]): number {
  let len = 0;
  for (let i = 1; i < points.length; i++) {
    len += Math.abs(points[i]![0] - points[i - 1]![0]) + Math.abs(points[i]![1] - points[i - 1]![1]);
  }
  return len;
}

/** Interpolated position along a compressed path at fraction t ∈ [0,1]. Also returns heading. */
export function pointAlong(points: [number, number][], t: number): { x: number; y: number; dx: number; dy: number } {
  if (points.length === 0) return { x: 0, y: 0, dx: 0, dy: 1 };
  if (points.length === 1) return { x: points[0]![0], y: points[0]![1], dx: 0, dy: 1 };
  const total = pathLength(points);
  let dist = Math.min(Math.max(t, 0), 1) * total;
  for (let i = 1; i < points.length; i++) {
    const [ax, ay] = points[i - 1]!;
    const [bx, by] = points[i]!;
    const seg = Math.abs(bx - ax) + Math.abs(by - ay);
    const dx = Math.sign(bx - ax);
    const dy = Math.sign(by - ay);
    if (dist <= seg || i === points.length - 1) {
      const f = seg === 0 ? 0 : Math.min(dist / seg, 1);
      return { x: ax + (bx - ax) * f, y: ay + (by - ay) * f, dx, dy };
    }
    dist -= seg;
  }
  const last = points[points.length - 1]!;
  return { x: last[0], y: last[1], dx: 0, dy: 1 };
}
