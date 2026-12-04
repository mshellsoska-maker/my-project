/**
 * Tunable game configuration. Defaults live here; admins override individual keys
 * through the `game_config` table (validated against this shape on the server).
 */
export interface GameConfig {
  startingBalance: number;
  energyMax: number;
  /** Seconds to regenerate 1 energy. */
  energyRegenSeconds: number;
  /** Homeowners regenerate this much faster (percent). */
  homeRegenBonusPct: number;
  shiftEnergyCost: number;
  shiftMinSeconds: number;
  shiftMaxSeconds: number;
  /** Max energy restorable from food per UTC day. */
  foodEnergyDailyCap: number;
  /** Marketplace fee charged to the seller, basis points. */
  marketFeeBp: number;
  marketMaxActiveListings: number;
  /** Most Telegram Stars one player can spend in 24 hours (protects against accidental overspending). */
  starsDailyCap: number;
  marketListingDays: number;
  /** Listings must be within [value/band, value*band]. */
  marketPriceBand: number;
  /** Bank transfer fee, basis points (burned). */
  transferFeeBp: number;
  transferDailyLimit: number;
  /** Base price of a 4x4 lot in Nova City (scales with distance to center). */
  plotBasePrice: number;
  expansionBasePc: number;
  expansionBaseItems: Record<string, number>;
  expansionBuildSeconds: number;
  cityFoundFee: number;
  cityMinLevel: number;
  cityMaxTaxBp: number;
  orgFoundFee: number;
  orgMaxMembers: number;
  /** 1 = players teleport instantly to buildings and plots (owner decision); 0 = walk/ride along the streets. */
  teleportTravel: number;
  /** Real minutes per game day. */
  dayLengthMinutes: number;
  /** Savings account interest per game day, basis points (capped). */
  savingsInterestBpPerDay: number;
  savingsInterestCapPerDay: number;
  /** Tile traversal times (ms) per travel mode. */
  travelMsPerTile: Record<'walk' | 'bicycle' | 'scooter' | 'bus' | 'taxi' | 'car' | 'truck', number>;
  busFare: number;
  taxiFarePerTile: number;
  /** Daily caps on ranking-point-producing actions. */
  rankingDailyCaps: Record<string, number>;
  dailyNpcContracts: number;
  /** Value of a shift at an owned business (customers' money), permille of standard pay, +per level of the building. */
  businessRevenuePm: number;
  businessRevenuePerLevelPm: number;
  /** Most businesses one player can own. */
  businessMaxOwned: number;
  /** Owner's margin on NPC shop sales in their building, basis points of the price. */
  businessShopMarginBp: number;
  /** Fee burned when one player sells a business to another, basis points. */
  businessSaleFeeBp: number;
}

export const DEFAULT_CONFIG: GameConfig = {
  startingBalance: 5000,
  energyMax: 100,
  energyRegenSeconds: 90,
  homeRegenBonusPct: 25,
  shiftEnergyCost: 10,
  shiftMinSeconds: 20,
  shiftMaxSeconds: 900,
  foodEnergyDailyCap: 60,
  marketFeeBp: 300,
  marketMaxActiveListings: 20,
  starsDailyCap: 2500,
  marketListingDays: 7,
  marketPriceBand: 5,
  transferFeeBp: 100,
  transferDailyLimit: 50_000,
  plotBasePrice: 1500,
  expansionBasePc: 20_000,
  expansionBaseItems: { planks: 100, stone_blocks: 100, parts: 30 },
  expansionBuildSeconds: 1800,
  cityFoundFee: 25_000,
  cityMinLevel: 5,
  cityMaxTaxBp: 1000,
  orgFoundFee: 2000,
  orgMaxMembers: 50,
  teleportTravel: 1,
  dayLengthMinutes: 120,
  savingsInterestBpPerDay: 20,
  savingsInterestCapPerDay: 500,
  travelMsPerTile: { walk: 450, bicycle: 260, scooter: 200, bus: 180, taxi: 140, car: 140, truck: 170 },
  busFare: 10,
  taxiFarePerTile: 2,
  rankingDailyCaps: {
    shift: 12,
    contract: 10,
    production: 20,
    construction: 10,
    contribution: 20,
    expansion: 20,
    sale: 0,
  },
  dailyNpcContracts: 6,
  businessRevenuePm: 1300,
  businessRevenuePerLevelPm: 100,
  businessMaxOwned: 3,
  businessShopMarginBp: 1000,
  businessSaleFeeBp: 500,
};

export type FeatureFlag =
  | 'monetization'
  | 'real_prizes'
  | 'championships'
  | 'interiors'
  | 'exchange'
  | 'friends'
  | 'city_founding'
  | 'expansion'
  | 'bot_notifications'
  | 'maintenance';

export const DEFAULT_FLAGS: Record<FeatureFlag, boolean> = {
  monetization: false,
  real_prizes: false,
  championships: true,
  interiors: true,
  exchange: true,
  friends: true,
  city_founding: true,
  expansion: true,
  bot_notifications: true,
  maintenance: false,
};
