import { BLOCK_SIZE, BLOCK_START, GRID_PERIOD, LOT_SIZE, NOVA_CITY, ROAD_OFFSETS, SIDEWALK_OFFSETS } from '@parallel/shared';

export type GridCell = 'road' | 'sidewalk' | 'block';

const mod = (a: number, n: number) => ((a % n) + n) % n;

export function gridAxis(v: number): GridCell {
  const m = mod(v, GRID_PERIOD);
  if ((ROAD_OFFSETS as readonly number[]).includes(m)) return 'road';
  if ((SIDEWALK_OFFSETS as readonly number[]).includes(m)) return 'sidewalk';
  return 'block';
}

/** Classification of a tile on the periodic street grid used by all developed land. */
export function gridCell(x: number, y: number): GridCell {
  const ax = gridAxis(x);
  const ay = gridAxis(y);
  if (ax === 'road' || ay === 'road') return 'road';
  if (ax === 'sidewalk' || ay === 'sidewalk') return 'sidewalk';
  return 'block';
}

/** Block index containing an interior tile. */
export function blockOf(x: number, y: number): { bx: number; by: number; ox: number; oy: number } {
  const bx = Math.floor(x / GRID_PERIOD);
  const by = Math.floor(y / GRID_PERIOD);
  return { bx, by, ox: mod(x, GRID_PERIOD) - BLOCK_START, oy: mod(y, GRID_PERIOD) - BLOCK_START };
}

/** All 4×4 lot origins of a block (3×3 grid). */
export function lotsOfBlock(bx: number, by: number): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  const x0 = bx * GRID_PERIOD + BLOCK_START;
  const y0 = by * GRID_PERIOD + BLOCK_START;
  for (let j = 0; j < BLOCK_SIZE / LOT_SIZE; j++)
    for (let i = 0; i < BLOCK_SIZE / LOT_SIZE; i++) out.push({ x: x0 + i * LOT_SIZE, y: y0 + j * LOT_SIZE });
  return out;
}

/** True if a world tile lies inside Nova City's designed area. */
export function inNovaCity(x: number, y: number): boolean {
  return (
    x >= NOVA_CITY.originX &&
    y >= NOVA_CITY.originY &&
    x < NOVA_CITY.originX + NOVA_CITY.size &&
    y < NOVA_CITY.originY + NOVA_CITY.size
  );
}

/** Lane direction metadata for traffic: x-roads use rows 1/2, y-roads columns 1/2 (mod 16). */
export function roadLane(x: number, y: number): { xRoad: boolean; yRoad: boolean; xLane: number; yLane: number } {
  const my = mod(y, GRID_PERIOD);
  const mx = mod(x, GRID_PERIOD);
  return {
    xRoad: my === ROAD_OFFSETS[0] || my === ROAD_OFFSETS[1],
    yRoad: mx === ROAD_OFFSETS[0] || mx === ROAD_OFFSETS[1],
    xLane: my === ROAD_OFFSETS[0] ? 0 : 1,
    yLane: mx === ROAD_OFFSETS[0] ? 0 : 1,
  };
}
