/**
 * Static item catalog. Values are integer Parallel Credits (PC).
 * `value` is the reference value used by NPC pricing, contracts, anti-fraud price bands and rewards.
 */
export type ItemCategory =
  | 'clothing'
  | 'material'
  | 'tool'
  | 'food'
  | 'accessory'
  | 'decoration'
  | 'collectible'
  | 'seasonal'
  | 'furniture'
  | 'vehicle';

export type Rarity = 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary';

export type WearSlot = 'top' | 'bottom' | 'shoes' | 'hat' | 'glasses' | 'accessory' | 'hair';

export type VehicleKind = 'bicycle' | 'scooter' | 'car' | 'truck';

export interface ItemDef {
  id: string;
  category: ItemCategory;
  rarity: Rarity;
  value: number;
  /** Can be moved between players (market, trades, gifts). */
  tradable: boolean;
  /** Can be sold to NPC buyers. */
  npcSellable: boolean;
  /** Clothing/accessory: unlocks a wearable style. */
  wear?: { slot: WearSlot; style: string };
  /** Consumable food: restores energy. */
  energy?: number;
  /** Premium consumable: refills energy to max (no daily food cap) or speeds up construction/production. */
  use?: 'energy_full' | 'speedup';
  /** Furniture footprint for interiors. */
  furniture?: { w: number; d: number; style: string };
  vehicle?: VehicleKind;
  /** Hex color used for the procedural icon. */
  color: string;
  /** Seasonal / reward items carry the season slug. */
  season?: string;
}

const mat = (id: string, value: number, color: string): ItemDef => ({
  id,
  category: 'material',
  rarity: 'common',
  value,
  tradable: true,
  npcSellable: true,
  color,
});

const wear = (
  id: string,
  slot: WearSlot,
  style: string,
  value: number,
  rarity: Rarity = 'common',
  color = '#7c8cff',
): ItemDef => ({
  id,
  category: slot === 'accessory' || slot === 'glasses' ? 'accessory' : 'clothing',
  rarity,
  value,
  tradable: rarity !== 'legendary',
  npcSellable: rarity === 'common' || rarity === 'uncommon',
  wear: { slot, style },
  color,
});

const furn = (id: string, value: number, w: number, d: number, color: string, rarity: Rarity = 'common'): ItemDef => ({
  id,
  category: 'furniture',
  rarity,
  value,
  tradable: true,
  npcSellable: true,
  furniture: { w, d, style: id.replace('furniture_', '') },
  color,
});

export const ITEMS: ItemDef[] = [
  // Raw materials
  mat('wood', 10, '#a0703c'),
  mat('stone', 12, '#9aa0a6'),
  mat('metal', 20, '#8fa3b8'),
  mat('grain', 6, '#e8c15a'),
  mat('cotton', 8, '#f3efe6'),
  // Processed materials
  mat('planks', 25, '#c99a5b'),
  mat('stone_blocks', 30, '#b9bec4'),
  mat('parts', 50, '#6d7f95'),
  mat('flour', 15, '#f5ebd0'),
  mat('fabric', 20, '#d86a8a'),
  // Food (consumables)
  { id: 'bread', category: 'food', rarity: 'common', value: 22, tradable: true, npcSellable: true, energy: 15, color: '#d89a4a' },
  { id: 'coffee', category: 'food', rarity: 'common', value: 15, tradable: true, npcSellable: false, energy: 8, color: '#6b4226' },
  { id: 'sandwich', category: 'food', rarity: 'common', value: 35, tradable: true, npcSellable: false, energy: 20, color: '#e0b060' },
  { id: 'garment', category: 'material', rarity: 'common', value: 60, tradable: true, npcSellable: true, color: '#5a8de0' },
  // Tools
  { id: 'toolkit', category: 'tool', rarity: 'uncommon', value: 400, tradable: true, npcSellable: true, color: '#e07a3a' },
  // Clothing — wearable style unlocks
  wear('clothing_top_hoodie', 'top', 'hoodie', 300),
  wear('clothing_top_jacket', 'top', 'jacket', 600, 'uncommon'),
  wear('clothing_top_suit', 'top', 'suit', 1500, 'rare'),
  wear('clothing_top_sweater', 'top', 'sweater', 250),
  wear('clothing_top_overalls', 'top', 'overalls', 350),
  wear('clothing_bottom_trousers', 'bottom', 'trousers', 200),
  wear('clothing_bottom_cargo', 'bottom', 'cargo', 250),
  wear('clothing_shoes_boots', 'shoes', 'boots', 250),
  wear('clothing_shoes_formal', 'shoes', 'formal', 400, 'uncommon'),
  wear('clothing_hat_cap', 'hat', 'cap', 150),
  wear('clothing_hat_beanie', 'hat', 'beanie', 150),
  wear('clothing_hat_hardhat', 'hat', 'hardhat', 300),
  wear('clothing_hat_tophat', 'hat', 'tophat', 1200, 'rare'),
  wear('accessory_glasses_round', 'glasses', 'round', 200),
  wear('accessory_glasses_sun', 'glasses', 'sun', 300),
  wear('accessory_backpack', 'accessory', 'backpack', 350),
  wear('accessory_scarf', 'accessory', 'scarf', 200),
  // Legendary / reward wearables (non-tradable)
  wear('reward_hat_crown', 'hat', 'crown', 10000, 'legendary', '#f5c542'),
  wear('reward_top_champion', 'top', 'champion', 8000, 'legendary', '#f5c542'),
  wear('reward_accessory_cape', 'accessory', 'cape', 6000, 'epic', '#b04cff'),
  // Furniture
  furn('furniture_chair', 70, 1, 1, '#c98b4f'),
  furn('furniture_table', 100, 2, 1, '#a8703a'),
  furn('furniture_bed', 160, 2, 2, '#6c8ef0'),
  furn('furniture_sofa', 180, 2, 1, '#e0626f'),
  furn('furniture_lamp', 90, 1, 1, '#ffd36b'),
  furn('furniture_plant', 60, 1, 1, '#4caf6a'),
  furn('furniture_bookshelf', 140, 1, 1, '#8a5a34'),
  furn('furniture_rug', 80, 2, 2, '#9b6bd6'),
  furn('furniture_tv', 300, 1, 1, '#2d3440', 'uncommon'),
  // Decorations (placed on plots)
  { id: 'decor_tree', category: 'decoration', rarity: 'common', value: 120, tradable: true, npcSellable: true, color: '#3f9e4f' },
  { id: 'decor_bench', category: 'decoration', rarity: 'common', value: 150, tradable: true, npcSellable: true, color: '#8a6038' },
  { id: 'decor_fountain', category: 'decoration', rarity: 'uncommon', value: 900, tradable: true, npcSellable: true, color: '#5ab4e6' },
  { id: 'decor_statue', category: 'decoration', rarity: 'rare', value: 2500, tradable: true, npcSellable: true, color: '#d8d2c4' },
  // Vehicles
  { id: 'vehicle_bicycle', category: 'vehicle', rarity: 'common', value: 1500, tradable: true, npcSellable: true, vehicle: 'bicycle', color: '#3ac0a0' },
  { id: 'vehicle_scooter', category: 'vehicle', rarity: 'uncommon', value: 4500, tradable: true, npcSellable: true, vehicle: 'scooter', color: '#ff8a3d' },
  { id: 'vehicle_car', category: 'vehicle', rarity: 'rare', value: 15000, tradable: true, npcSellable: true, vehicle: 'car', color: '#e04848' },
  { id: 'vehicle_truck', category: 'vehicle', rarity: 'rare', value: 30000, tradable: true, npcSellable: true, vehicle: 'truck', color: '#3a7be0' },
  { id: 'reward_vehicle_gold_car', category: 'vehicle', rarity: 'legendary', value: 50000, tradable: false, npcSellable: false, vehicle: 'car', color: '#f5c542' },
  // Collectibles / badges
  { id: 'badge_founder', category: 'collectible', rarity: 'epic', value: 0, tradable: false, npcSellable: false, color: '#b04cff' },
  { id: 'badge_monthly_top100', category: 'collectible', rarity: 'uncommon', value: 0, tradable: false, npcSellable: false, color: '#5ab4e6' },
  { id: 'badge_monthly_top10', category: 'collectible', rarity: 'rare', value: 0, tradable: false, npcSellable: false, color: '#4ce0b3' },
  { id: 'badge_supporter', category: 'collectible', rarity: 'rare', value: 0, tradable: false, npcSellable: false, color: '#ff6fae' },
  // Premium consumables (bought with Stars, not tradable so they cannot be resold for real money)
  { id: 'energy_cell', category: 'tool', rarity: 'rare', value: 0, tradable: false, npcSellable: false, use: 'energy_full', color: '#34d399' },
  { id: 'token_speedup', category: 'tool', rarity: 'rare', value: 0, tradable: false, npcSellable: false, use: 'speedup', color: '#22d3ee' },
  { id: 'collectible_snow_globe', category: 'seasonal', rarity: 'rare', value: 800, tradable: true, npcSellable: false, color: '#bfe6ff', season: 'winter-city' },
  { id: 'collectible_lantern', category: 'seasonal', rarity: 'uncommon', value: 400, tradable: true, npcSellable: false, color: '#ffb347', season: 'winter-city' },
  { id: 'seasonal_scarf_winter', category: 'seasonal', rarity: 'uncommon', value: 300, tradable: true, npcSellable: false, wear: { slot: 'accessory', style: 'winter_scarf' }, color: '#e04848', season: 'winter-city' },
];

export const ITEM_MAP: ReadonlyMap<string, ItemDef> = new Map(ITEMS.map((i) => [i.id, i]));

export function getItem(id: string): ItemDef | undefined {
  return ITEM_MAP.get(id);
}

export function requireItem(id: string): ItemDef {
  const def = ITEM_MAP.get(id);
  if (!def) throw new Error(`Unknown item: ${id}`);
  return def;
}

/** Wearable styles every player owns without an item. */
export const FREE_STYLES: Record<WearSlot, string[]> = {
  hair: ['short', 'buzz', 'long', 'bun', 'curly', 'mohawk', 'bald'],
  top: ['tshirt', 'shirt'],
  bottom: ['jeans', 'shorts', 'skirt'],
  shoes: ['sneakers'],
  hat: ['none'],
  glasses: ['none'],
  accessory: ['none'],
};

export const SKIN_TONES = ['#f6d7c3', '#eac09a', '#d9a273', '#b57a4e', '#8c5a3a', '#5e3b27'];
export const CLOTH_COLORS = [
  '#f4f4f6', '#1f2430', '#e04848', '#ff8a3d', '#f5c542', '#4caf6a', '#3ac0a0',
  '#3a7be0', '#6c5ce7', '#b04cff', '#ff6fae', '#8a6038', '#7d8794', '#2f6b4a',
];
export const HAIR_COLORS = ['#1b1b1f', '#4a2f1d', '#8a5a2b', '#d9a55a', '#f0d68a', '#c0392b', '#9aa3ad', '#6c5ce7', '#ff6fae'];
