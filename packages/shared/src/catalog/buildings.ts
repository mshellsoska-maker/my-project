export type BuildingCategory =
  | 'residential'
  | 'commercial'
  | 'industrial'
  | 'civic'
  | 'transport'
  | 'park'
  | 'storage';

/** Visual archetype used by the procedural renderer. */
export type BuildingStyle =
  | 'house'
  | 'cottage'
  | 'apartment'
  | 'tower'
  | 'shop'
  | 'cafe'
  | 'office'
  | 'civic'
  | 'bank'
  | 'industrial'
  | 'warehouse'
  | 'station'
  | 'farm'
  | 'greenhouse'
  | 'market'
  | 'garden'
  | 'fountain'
  | 'statue'
  | 'skyscraper'
  | 'ferris'
  | 'carousel'
  | 'coaster';

export interface Cost {
  pc: number;
  items: Record<string, number>;
}

export interface BuildingDef {
  id: string;
  category: BuildingCategory;
  style: BuildingStyle;
  /** Footprint along world X and Y, tiles. */
  w: number;
  d: number;
  /** Visual floors (height). */
  floors: number;
  /** Players can construct this type on owned plots. */
  buildable: boolean;
  minLevel: number;
  cost: Cost;
  buildSeconds: number;
  /** NPC shop attached to the building. */
  shop?: string;
  /** Production recipes the building can run. */
  recipes?: string[];
  /** Rent-style passive income accumulated lazily, collected by the owner. */
  income?: { pcPerHour: number; capHours: number };
  /** Number of residents (homes give an energy regeneration bonus to the owner). */
  housing?: number;
  /** Org warehouse capacity in item units. */
  storage?: number;
  /** Candidate wall colors; the variant picks one. */
  palette: string[];
  /** Open-air ride: a player at the building pays the city and gets a little energy back (daily limit). */
  ride?: { price: number; energy: number };
  /** Skill credited for constructing it. */
  skill?: 'construction' | 'architecture' | 'urban_development';
}

const sys = (
  id: string,
  category: BuildingCategory,
  style: BuildingStyle,
  w: number,
  d: number,
  floors: number,
  palette: string[],
  extra: Partial<BuildingDef> = {},
): BuildingDef => ({
  id,
  category,
  style,
  w,
  d,
  floors,
  buildable: false,
  minLevel: 1,
  cost: { pc: 0, items: {} },
  buildSeconds: 0,
  palette,
  ...extra,
});

const player = (
  id: string,
  category: BuildingCategory,
  style: BuildingStyle,
  w: number,
  d: number,
  floors: number,
  minLevel: number,
  cost: Cost,
  buildSeconds: number,
  palette: string[],
  extra: Partial<BuildingDef> = {},
): BuildingDef => ({
  id,
  category,
  style,
  w,
  d,
  floors,
  buildable: true,
  minLevel,
  cost,
  buildSeconds,
  palette,
  skill: 'construction',
  ...extra,
});

const WARM = ['#f2efe9', '#f6d6b8', '#e9c7a0', '#f3e1c7'];
const BRICK = ['#d9826b', '#c9705a', '#e3a083', '#cf8f78'];
const GLASS = ['#6fb3e8', '#5aa0de', '#7cc4f0', '#4f8fd0'];
const PASTEL = ['#8fd3c1', '#f7c9a9', '#b9b6f2', '#f2a7b5', '#a9d18e', '#f5d98a'];
const INDUSTRIAL = ['#b8bec6', '#a7aeb8', '#c4c0b6', '#9fb0a8'];

export const BUILDINGS: BuildingDef[] = [
  // ---- System buildings of Nova City ----
  sys('city_hall', 'civic', 'civic', 4, 4, 4, ['#f1ede4', '#e8e2d4']),
  sys('bank', 'civic', 'bank', 3, 3, 5, ['#e6e1d6', '#d8d2c4']),
  sys('job_center', 'civic', 'office', 3, 3, 3, ['#9cc7ef', '#a9d3c5']),
  sys('business_tower', 'commercial', 'tower', 3, 3, 12, GLASS),
  // headquarters an organization gets when it is founded without a building of its own
  sys('org_hq', 'commercial', 'office', 3, 3, 5, GLASS),
  sys('clothing_store', 'commercial', 'shop', 2, 2, 2, PASTEL, { shop: 'clothing' }),
  sys('grocery', 'commercial', 'shop', 2, 2, 2, PASTEL, { shop: 'grocery' }),
  sys('home_store', 'commercial', 'shop', 3, 2, 2, PASTEL, { shop: 'home' }),
  sys('market', 'commercial', 'market', 4, 3, 1, ['#f0d9a8', '#e8c890'], { shop: 'market' }),
  sys('warehouse', 'storage', 'warehouse', 4, 3, 2, INDUSTRIAL),
  sys('factory', 'industrial', 'industrial', 4, 4, 3, INDUSTRIAL),
  sys('construction_center', 'industrial', 'warehouse', 3, 3, 2, ['#f2b24a', '#e8a33a'], { shop: 'construction' }),
  sys('bus_station', 'transport', 'station', 4, 3, 1, ['#e6e9ee', '#d9e4ec']),
  sys('car_dealer', 'commercial', 'shop', 3, 3, 2, ['#e8edf2', '#d5e3ee'], { shop: 'vehicles' }),
  sys('cafe', 'commercial', 'cafe', 2, 2, 1, PASTEL, { shop: 'cafe' }),
  sys('community_center', 'civic', 'civic', 3, 3, 2, ['#cfe8d8', '#d8e6f3']),
  sys('greenhouse', 'industrial', 'greenhouse', 3, 3, 1, ['#bfe6c9']),
  sys('apartment_sys', 'residential', 'apartment', 3, 3, 6, BRICK, { housing: 24 }),
  sys('tower_res', 'residential', 'tower', 3, 3, 9, WARM, { housing: 40 }),
  sys('house_sys', 'residential', 'house', 2, 2, 1, WARM, { housing: 4 }),
  // city fill (migration 0013): downtown skyscrapers, villas and the amusement park on former empty lots
  sys('skyscraper', 'commercial', 'skyscraper', 3, 3, 22, GLASS),
  sys('sky_residence', 'residential', 'skyscraper', 3, 3, 18, ['#e9e4da', '#d8dde3', '#c9d6e2', '#e6d9c8'], { housing: 60 }),
  sys('villa', 'residential', 'cottage', 3, 3, 2, ['#f6f1e7', '#f3e1c7', '#e8eef2', '#f2dccf'], { housing: 6 }),
  sys('ferris_wheel', 'park', 'ferris', 4, 4, 0, ['#e9455a', '#3aa0e8', '#f5b82e'], { ride: { price: 30, energy: 6 } }),
  sys('carousel', 'park', 'carousel', 2, 2, 0, ['#e9455a', '#8f5bd6', '#f08a3c', '#2fb3a3'], { ride: { price: 15, energy: 4 } }),
  sys('roller_coaster', 'park', 'coaster', 5, 4, 0, ['#e9455a', '#2f7de1', '#f5b82e'], { ride: { price: 40, energy: 8 } }),

  // ---- Player-buildable ----
  player('house', 'residential', 'house', 2, 2, 1, 1, { pc: 2500, items: { planks: 15, stone_blocks: 10 } }, 180, WARM, { housing: 4 }),
  player('cottage', 'residential', 'cottage', 3, 3, 2, 3, { pc: 5000, items: { planks: 30, stone_blocks: 20, parts: 4 } }, 300, [...WARM, ...PASTEL], { housing: 6 }),
  player('apartment_block', 'residential', 'apartment', 3, 3, 5, 6, { pc: 12000, items: { planks: 20, stone_blocks: 60, parts: 15 } }, 600, BRICK, { housing: 20, income: { pcPerHour: 80, capHours: 12 } }),
  player('tower_block', 'residential', 'tower', 4, 4, 11, 10, { pc: 40000, items: { planks: 40, stone_blocks: 150, parts: 60 } }, 1800, GLASS, { housing: 60, income: { pcPerHour: 260, capHours: 12 }, skill: 'architecture' }),
  player('shop', 'commercial', 'shop', 2, 2, 2, 2, { pc: 5000, items: { planks: 20, stone_blocks: 15 } }, 240, PASTEL, { income: { pcPerHour: 50, capHours: 12 } }),
  player('cafe_player', 'commercial', 'cafe', 2, 2, 1, 3, { pc: 6000, items: { planks: 25, stone_blocks: 10, fabric: 5 } }, 240, PASTEL, { income: { pcPerHour: 60, capHours: 12 } }),
  player('office', 'commercial', 'office', 3, 3, 6, 7, { pc: 15000, items: { planks: 15, stone_blocks: 50, parts: 25 } }, 900, GLASS, { income: { pcPerHour: 140, capHours: 12 }, skill: 'architecture' }),
  player('sawmill', 'industrial', 'industrial', 3, 3, 2, 1, { pc: 4000, items: { wood: 30, stone: 20 } }, 240, INDUSTRIAL, { recipes: ['planks'] }),
  player('stoneworks', 'industrial', 'industrial', 3, 3, 2, 1, { pc: 4000, items: { wood: 20, stone: 40 } }, 240, INDUSTRIAL, { recipes: ['stone_blocks'] }),
  player('metalworks', 'industrial', 'industrial', 3, 3, 2, 4, { pc: 7000, items: { planks: 20, stone_blocks: 20 } }, 360, INDUSTRIAL, { recipes: ['parts'] }),
  player('mill', 'industrial', 'warehouse', 2, 2, 2, 1, { pc: 3000, items: { wood: 20, stone: 10 } }, 180, ['#f0e0c0', '#e6d2a8'], { recipes: ['flour'] }),
  player('bakery', 'commercial', 'shop', 2, 2, 1, 2, { pc: 3500, items: { planks: 10, stone_blocks: 10 } }, 180, PASTEL, { recipes: ['bread'] }),
  player('textile_mill', 'industrial', 'industrial', 3, 3, 2, 2, { pc: 4500, items: { planks: 15, stone_blocks: 15 } }, 240, INDUSTRIAL, { recipes: ['fabric'] }),
  player('tailor', 'commercial', 'shop', 2, 2, 2, 3, { pc: 4000, items: { planks: 10, stone_blocks: 10, fabric: 10 } }, 240, PASTEL, { recipes: ['garment'] }),
  player('furniture_workshop', 'industrial', 'warehouse', 3, 3, 2, 3, { pc: 6000, items: { planks: 25, stone_blocks: 15, parts: 5 } }, 300, ['#d9b38c', '#c9a37c'], { recipes: ['chair', 'table', 'bed', 'sofa', 'lamp', 'bookshelf'] }),
  player('farm', 'industrial', 'farm', 4, 4, 1, 1, { pc: 3000, items: { wood: 25 } }, 180, ['#d9824a', '#c0392b'], { recipes: ['grow_grain', 'grow_cotton'] }),
  player('lumber_camp', 'industrial', 'warehouse', 3, 3, 1, 1, { pc: 2500, items: { stone: 10 } }, 150, ['#a0703c', '#8a6038'], { recipes: ['cut_wood'] }),
  player('quarry', 'industrial', 'industrial', 3, 3, 1, 2, { pc: 3500, items: { wood: 20 } }, 180, ['#a7aeb8', '#9aa0a6'], { recipes: ['mine_stone', 'mine_metal'] }),
  player('warehouse_small', 'storage', 'warehouse', 3, 3, 2, 3, { pc: 4000, items: { planks: 20, stone_blocks: 20 } }, 240, INDUSTRIAL, { storage: 2000 }),
  player('garden', 'park', 'garden', 2, 2, 0, 1, { pc: 800, items: { wood: 5 } }, 60, ['#4caf6a'], { skill: 'urban_development' }),
  player('fountain_plaza', 'park', 'fountain', 2, 2, 0, 2, { pc: 2000, items: { stone_blocks: 15 } }, 120, ['#d8d2c4'], { skill: 'urban_development' }),
  player('monument', 'park', 'statue', 2, 2, 0, 5, { pc: 6000, items: { stone_blocks: 40, metal: 10 } }, 300, ['#d8d2c4', '#c9b27a'], { skill: 'architecture' }),
];

/** Rides per player per UTC day (all attractions together). */
export const RIDES_PER_DAY = 4;

export const BUILDING_MAP: ReadonlyMap<string, BuildingDef> = new Map(BUILDINGS.map((b) => [b.id, b]));
export function getBuilding(id: string): BuildingDef | undefined {
  return BUILDING_MAP.get(id);
}
export const BUILDABLE = BUILDINGS.filter((b) => b.buildable);

/** Lots are always 4x4; buildings are centered inside. */
export const LOT_SIZE = 4;

export function buildingOriginInLot(def: Pick<BuildingDef, 'w' | 'd'>, lotX: number, lotY: number) {
  return { x: lotX + Math.floor((LOT_SIZE - def.w) / 2), y: lotY + Math.floor((LOT_SIZE - def.d) / 2) };
}
