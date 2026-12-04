/**
 * Road tunnels at the edge of developed land (visual only). Streets run on the periodic grid, so wherever
 * developed land meets wild land every road simply stops. The client hides these ends in low mountains with a
 * tunnel portal, and ambient traffic drives in and out of them.
 *
 * Pure helpers derived from the tile resolver: they add nothing to generated chunk data (tiles, objects, lots)
 * and are not used by the server or the seed generator.
 */
import { CHUNK_SIZE, GRID_PERIOD, ROAD_OFFSETS, Tile } from '@parallel/shared';
import { isNovaChunk, resolveTile, type StatusLookup } from './chunk';

/**
 * One tunnel mouth: (x, y) is the point on the boundary between developed and wild land in the middle of the
 * two-lane road (tile-corner coordinates); (dx, dy) points from the road into the tunnel (into wild land).
 */
export interface TunnelMouth {
  x: number;
  y: number;
  dx: number;
  dy: number;
}

const mod = (a: number, n: number) => ((a % n) + n) % n;
const isRoad = (t: number) => t === Tile.ROAD || t === Tile.BRIDGE;

/** Chunks with streets: Nova City and every developed territory. */
export function hasStreets(cx: number, cy: number, status: StatusLookup): boolean {
  return isNovaChunk(cx, cy) || status(cx, cy) === 'developed';
}

/** True when the road on tile (x, y) stops at its next tile in direction (dx, dy): the road ends in a tunnel. */
export function roadEndsAt(seed: number, x: number, y: number, dx: number, dy: number, status: StatusLookup): boolean {
  return isRoad(resolveTile(seed, x, y, status).tile) && !isRoad(resolveTile(seed, x + dx, y + dy, status).tile);
}

/** Tunnel mouths whose mountain lies in chunk (cx, cy), i.e. roads of a neighbouring chunk that end at its edge. */
export function tunnelMouths(seed: number, cx: number, cy: number, status: StatusLookup): TunnelMouth[] {
  if (hasStreets(cx, cy, status)) return [];
  const X0 = cx * CHUNK_SIZE;
  const Y0 = cy * CHUNK_SIZE;
  const out: TunnelMouth[] = [];
  // first lane of each two-lane road crossing a chunk edge
  const lanes: number[] = [];
  for (let o = 0; o < CHUNK_SIZE - 1; o++) if (mod(o, GRID_PERIOD) === ROAD_OFFSETS[0]) lanes.push(o);
  if (hasStreets(cx - 1, cy, status))
    for (const o of lanes) if (roadEndsAt(seed, X0 - 1, Y0 + o, 1, 0, status)) out.push({ x: X0, y: Y0 + o + 1, dx: 1, dy: 0 });
  if (hasStreets(cx + 1, cy, status))
    for (const o of lanes) if (roadEndsAt(seed, X0 + CHUNK_SIZE, Y0 + o, -1, 0, status)) out.push({ x: X0 + CHUNK_SIZE, y: Y0 + o + 1, dx: -1, dy: 0 });
  if (hasStreets(cx, cy - 1, status))
    for (const o of lanes) if (roadEndsAt(seed, X0 + o, Y0 - 1, 0, 1, status)) out.push({ x: X0 + o + 1, y: Y0, dx: 0, dy: 1 });
  if (hasStreets(cx, cy + 1, status))
    for (const o of lanes) if (roadEndsAt(seed, X0 + o, Y0 + CHUNK_SIZE, 0, -1, status)) out.push({ x: X0 + o + 1, y: Y0 + CHUNK_SIZE, dx: 0, dy: -1 });
  return out;
}

/**
 * Distance (in tiles) from a world point to the nearest chunk with streets among the 3×3 chunks around
 * (cx, cy); Infinity if there is none. Continuous across chunk seams for distances below one chunk.
 */
export function streetDistance(cx: number, cy: number, status: StatusLookup): (x: number, y: number) => number {
  const rects: [number, number][] = [];
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) if ((i || j) && hasStreets(cx + i, cy + j, status)) rects.push([(cx + i) * CHUNK_SIZE, (cy + j) * CHUNK_SIZE]);
  return (x, y) => {
    let best = Infinity;
    for (const [rx, ry] of rects) {
      const ddx = Math.max(rx - x, 0, x - (rx + CHUNK_SIZE));
      const ddy = Math.max(ry - y, 0, y - (ry + CHUNK_SIZE));
      best = Math.min(best, Math.hypot(ddx, ddy));
    }
    return best;
  };
}
