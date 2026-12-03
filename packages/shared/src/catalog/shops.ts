import { ITEMS, type ItemDef } from './items';

export interface ShopDef {
  id: string;
  /** Items sold by the NPC shop with price multiplier over item value. */
  sells: { itemId: string; markup: number }[];
  /** NPC buys player items (dump price). */
  buys: boolean;
}

const clothingIds = ITEMS.filter(
  (i) => (i.category === 'clothing' || i.category === 'accessory') && i.rarity !== 'legendary' && i.rarity !== 'epic',
).map((i) => i.id);

const furnitureIds = ITEMS.filter((i) => i.category === 'furniture').map((i) => i.id);

export const SHOPS: ShopDef[] = [
  { id: 'clothing', sells: clothingIds.map((itemId) => ({ itemId, markup: 1 })), buys: false },
  { id: 'grocery', sells: [{ itemId: 'bread', markup: 1.4 }, { itemId: 'sandwich', markup: 1.3 }], buys: false },
  { id: 'cafe', sells: [{ itemId: 'coffee', markup: 1.3 }, { itemId: 'sandwich', markup: 1.3 }], buys: false },
  {
    id: 'home',
    sells: [
      ...furnitureIds.map((itemId) => ({ itemId, markup: 1.5 })),
      { itemId: 'decor_tree', markup: 1.2 },
      { itemId: 'decor_bench', markup: 1.2 },
      { itemId: 'decor_fountain', markup: 1.2 },
    ],
    buys: false,
  },
  {
    id: 'construction',
    sells: [
      { itemId: 'wood', markup: 1 },
      { itemId: 'stone', markup: 1 },
      { itemId: 'metal', markup: 1 },
      { itemId: 'planks', markup: 1.5 },
      { itemId: 'stone_blocks', markup: 1.5 },
      { itemId: 'parts', markup: 1.5 },
      { itemId: 'toolkit', markup: 1.2 },
    ],
    buys: false,
  },
  {
    id: 'market',
    sells: [
      { itemId: 'grain', markup: 1 },
      { itemId: 'cotton', markup: 1 },
      { itemId: 'wood', markup: 1 },
      { itemId: 'stone', markup: 1 },
      { itemId: 'metal', markup: 1 },
    ],
    buys: true,
  },
  {
    id: 'vehicles',
    sells: [
      { itemId: 'vehicle_bicycle', markup: 1 },
      { itemId: 'vehicle_scooter', markup: 1 },
      { itemId: 'vehicle_car', markup: 1 },
      { itemId: 'vehicle_truck', markup: 1 },
    ],
    buys: false,
  },
];

export const SHOP_MAP: ReadonlyMap<string, ShopDef> = new Map(SHOPS.map((s) => [s.id, s]));

export function shopPrice(item: ItemDef, markup: number): number {
  return Math.max(1, Math.round(item.value * markup));
}

/** NPC buyback = 50% of value * daily demand factor (0.85–1.15). Integer, always < NPC sell price. */
export function npcBuyPrice(item: ItemDef, demandPermille: number): number {
  return Math.max(1, Math.floor((item.value * 500 * demandPermille) / 1_000_000));
}
