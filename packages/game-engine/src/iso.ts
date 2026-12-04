import { LEVEL_H, TILE_H, TILE_W } from '@parallel/shared';

export interface Point {
  x: number;
  y: number;
}

/**
 * World (tile) → screen pixels. Tile (x, y) has its top diamond vertex at the returned point.
 * Screen X grows with (x − y); screen Y grows with (x + y). Elevation lifts the point up.
 */
export function worldToScreen(x: number, y: number, z = 0): Point {
  return { x: (x - y) * (TILE_W / 2), y: (x + y) * (TILE_H / 2) - z * LEVEL_H };
}

/** Screen pixels → fractional world coordinates on the ground plane (z = 0). */
export function screenToWorld(sx: number, sy: number): Point {
  const a = sx / (TILE_W / 2);
  const b = sy / (TILE_H / 2);
  return { x: (a + b) / 2, y: (b - a) / 2 };
}

/** Screen → integer tile under the cursor. A tile's diamond covers world [x, x+1) × [y, y+1). */
export function screenToTile(sx: number, sy: number): Point {
  const w = screenToWorld(sx, sy);
  return { x: Math.floor(w.x), y: Math.floor(w.y) };
}

/** Center of tile in screen space. */
export function tileCenter(x: number, y: number, z = 0): Point {
  return worldToScreen(x + 0.5, y + 0.5, z);
}

/**
 * Painter's-algorithm depth for an object whose footprint ends at (x2, y2) (exclusive).
 * Objects with larger x+y are closer to the viewer. Fractional offsets disambiguate layers.
 */
export function depthOf(x2: number, y2: number, layer = 0): number {
  return (x2 + y2) * 100 + layer;
}

/** Axis-aligned screen bounds of a rectangular world region. */
export function regionScreenBounds(x: number, y: number, w: number, h: number, maxZ = 0) {
  const top = worldToScreen(x, y);
  const right = worldToScreen(x + w, y);
  const bottom = worldToScreen(x + w, y + h);
  const left = worldToScreen(x, y + h);
  return {
    minX: left.x,
    maxX: right.x,
    minY: top.y - maxZ * LEVEL_H,
    maxY: bottom.y,
  };
}
