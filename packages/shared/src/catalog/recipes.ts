export interface RecipeDef {
  id: string;
  inputs: Record<string, number>;
  outputs: Record<string, number>;
  /** Seconds per cycle. */
  seconds: number;
  /** Utility fee per cycle (burned), PC. */
  fee: number;
  /** Biomes that give +25% output (rounded down per batch). */
  bonusBiomes?: string[];
}

export const RECIPES: RecipeDef[] = [
  { id: 'planks', inputs: { wood: 2 }, outputs: { planks: 1 }, seconds: 40, fee: 2 },
  { id: 'stone_blocks', inputs: { stone: 2 }, outputs: { stone_blocks: 1 }, seconds: 45, fee: 2 },
  { id: 'parts', inputs: { metal: 2 }, outputs: { parts: 1 }, seconds: 60, fee: 4 },
  { id: 'flour', inputs: { grain: 2 }, outputs: { flour: 1 }, seconds: 30, fee: 1 },
  { id: 'bread', inputs: { flour: 1 }, outputs: { bread: 1 }, seconds: 40, fee: 2 },
  { id: 'fabric', inputs: { cotton: 2 }, outputs: { fabric: 1 }, seconds: 40, fee: 2 },
  { id: 'garment', inputs: { fabric: 2 }, outputs: { garment: 1 }, seconds: 60, fee: 4 },
  { id: 'chair', inputs: { planks: 2 }, outputs: { furniture_chair: 1 }, seconds: 90, fee: 5 },
  { id: 'table', inputs: { planks: 3 }, outputs: { furniture_table: 1 }, seconds: 120, fee: 6 },
  { id: 'bed', inputs: { planks: 4, fabric: 2 }, outputs: { furniture_bed: 1 }, seconds: 180, fee: 8 },
  { id: 'sofa', inputs: { planks: 3, fabric: 3 }, outputs: { furniture_sofa: 1 }, seconds: 180, fee: 8 },
  { id: 'lamp', inputs: { parts: 1, fabric: 1 }, outputs: { furniture_lamp: 1 }, seconds: 120, fee: 6 },
  { id: 'bookshelf', inputs: { planks: 4 }, outputs: { furniture_bookshelf: 1 }, seconds: 150, fee: 6 },
  { id: 'grow_grain', inputs: {}, outputs: { grain: 5 }, seconds: 120, fee: 6, bonusBiomes: ['plains', 'river'] },
  { id: 'grow_cotton', inputs: {}, outputs: { cotton: 4 }, seconds: 120, fee: 6, bonusBiomes: ['plains', 'desert'] },
  { id: 'cut_wood', inputs: {}, outputs: { wood: 4 }, seconds: 120, fee: 8, bonusBiomes: ['forest'] },
  { id: 'mine_stone', inputs: {}, outputs: { stone: 4 }, seconds: 150, fee: 10, bonusBiomes: ['hills', 'mountains'] },
  { id: 'mine_metal', inputs: {}, outputs: { metal: 3 }, seconds: 180, fee: 14, bonusBiomes: ['mountains'] },
];

export const RECIPE_MAP: ReadonlyMap<string, RecipeDef> = new Map(RECIPES.map((r) => [r.id, r]));
export function getRecipe(id: string): RecipeDef | undefined {
  return RECIPE_MAP.get(id);
}

/** Max cycles per batch by building level (1-based). */
export const MAX_CYCLES_BY_LEVEL = [10, 20, 40, 60, 90];
export const MAX_BUILDING_LEVEL = MAX_CYCLES_BY_LEVEL.length;
export function maxCycles(level: number): number {
  return MAX_CYCLES_BY_LEVEL[Math.min(Math.max(level, 1), MAX_BUILDING_LEVEL) - 1] ?? 10;
}
