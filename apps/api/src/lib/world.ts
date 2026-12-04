import type { Db } from '@parallel/database';
import { compressPath, findPath, pathLength } from '@parallel/game-engine';
import { CHUNK_SIZE, WORLD_SEED, isWalkable, type ChunkStatus } from '@parallel/shared';
import { chunkOf, isNovaChunk, resolveTile, travelCost, type StatusLookup } from '@parallel/world-generator';

export interface BuildingRow {
  id: number;
  type: string;
  x: number;
  y: number;
  w: number;
  d: number;
  cx: number;
  cy: number;
  plot_id: number | null;
  owner_type: 'system' | 'user' | 'org' | 'city';
  owner_id: number;
  city_id: number | null;
  name: string | null;
  variant: number;
  level: number;
  status: 'construction' | 'active' | 'closed';
  project_id: number | null;
  income_collected_at: number | null;
  build_complete_at: number | null;
  created_at: number;
  wage_pm: number;
  sale_price: number | null;
  acquired_at: number | null;
}

export async function getBuildingRow(db: Db, id: number): Promise<BuildingRow | null> {
  return db.prepare('SELECT * FROM buildings WHERE id = ?').bind(id).first<BuildingRow>();
}

export async function statusLookup(db: Db, cx0: number, cy0: number, cx1: number, cy1: number): Promise<StatusLookup> {
  const rows = await db
    .prepare('SELECT cx, cy, status FROM world_chunks WHERE cx BETWEEN ? AND ? AND cy BETWEEN ? AND ?')
    .bind(cx0, cx1, cy0, cy1)
    .all<{ cx: number; cy: number; status: ChunkStatus }>();
  const m = new Map(rows.results.map((r) => [`${r.cx}:${r.cy}`, r.status]));
  return (cx, cy) => (isNovaChunk(cx, cy) ? 'developed' : (m.get(`${cx}:${cy}`) ?? 'wild'));
}

/** A walkable tile next to the building footprint (front first), used as its door. */
export function entranceOf(b: Pick<BuildingRow, 'x' | 'y' | 'w' | 'd'>, lookup: StatusLookup): [number, number] {
  const cands: [number, number][] = [];
  for (let i = 0; i < b.w; i++) cands.push([b.x + i, b.y + b.d]);
  for (let j = 0; j < b.d; j++) cands.push([b.x + b.w, b.y + j]);
  for (let i = 0; i < b.w; i++) cands.push([b.x + i, b.y - 1]);
  for (let j = 0; j < b.d; j++) cands.push([b.x - 1, b.y + j]);
  // Prefer the middle of each side.
  const mid = (a: [number, number]) => Math.abs(a[0] - (b.x + b.w / 2)) + Math.abs(a[1] - (b.y + b.d / 2));
  const walk = cands.filter(([x, y]) => isWalkable(resolveTile(WORLD_SEED, x, y, lookup).tile)).sort((a, c) => mid(a) - mid(c));
  if (walk.length) return walk[0]!;
  const passable = cands.filter(([x, y]) => Number.isFinite(travelCost(resolveTile(WORLD_SEED, x, y, lookup).tile, false)));
  return passable[0] ?? cands[0]!;
}

/**
 * Server-side route planning on the tile grid (A*). Building footprints block movement.
 * Falls back to an L-shaped path with a penalty when no path is found within limits.
 */
export async function planRoute(db: Db, from: [number, number], to: [number, number], vehicle: boolean) {
  const margin = 10;
  const minX = Math.min(from[0], to[0]) - margin;
  const minY = Math.min(from[1], to[1]) - margin;
  const maxX = Math.max(from[0], to[0]) + margin + 1;
  const maxY = Math.max(from[1], to[1]) + margin + 1;
  const [cx0, cy0] = chunkOf(minX, minY);
  const [cx1, cy1] = chunkOf(maxX, maxY);
  const lookup = await statusLookup(db, cx0, cy0, cx1, cy1);
  const blocked = new Set<number>();
  const W = maxX - minX;
  if ((maxX - minX) * (maxY - minY) <= 40_000) {
    const rows = await db
      .prepare('SELECT x, y, w, d FROM buildings WHERE cx BETWEEN ? AND ? AND cy BETWEEN ? AND ?')
      .bind(cx0, cx1, cy0, cy1)
      .all<{ x: number; y: number; w: number; d: number }>();
    for (const r of rows.results)
      for (let y = r.y; y < r.y + r.d; y++) for (let x = r.x; x < r.x + r.w; x++) if (x >= minX && x < maxX && y >= minY && y < maxY) blocked.add((y - minY) * W + (x - minX));
    const cache = new Map<number, number>();
    const grid = {
      cost: (x: number, y: number) => {
        const k = (y - minY) * W + (x - minX);
        if (blocked.has(k)) return Infinity;
        let v = cache.get(k);
        if (v === undefined) {
          v = travelCost(resolveTile(WORLD_SEED, x, y, lookup).tile, vehicle);
          cache.set(k, v);
        }
        return v;
      },
    };
    const path = findPath(grid, from[0], from[1], to[0], to[1], { bounds: { minX, minY, maxX, maxY }, maxNodes: 12_000 });
    if (path) {
      const pts = compressPath(path);
      return { points: pts, tiles: Math.max(1, pathLength(pts)), fallback: false };
    }
  }
  const pts: [number, number][] = [from, [to[0], from[1]], to];
  const dist = Math.abs(to[0] - from[0]) + Math.abs(to[1] - from[1]);
  return { points: compressPath(pts), tiles: Math.max(1, Math.ceil(dist * 1.5)), fallback: true };
}

export const chunkCoords = (x: number, y: number) => [Math.floor(x / CHUNK_SIZE), Math.floor(y / CHUNK_SIZE)] as const;
