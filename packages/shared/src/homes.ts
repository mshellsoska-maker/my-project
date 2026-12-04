/**
 * Homes: city houses (the whole building) and apartments (units in apartment blocks and residential towers) that
 * players buy, enlarge (home level → more rooms), renovate (finishes) and furnish (furniture items into decor
 * slots). A home makes energy regenerate faster; level, renovation and comfort add to that bonus.
 */
import { getBuilding } from './catalog/buildings';

export interface HomeOffer {
  /** Whole building (a house) or one unit of a block. */
  kind: 'house' | 'apartment';
  price: number;
  /** Units for sale in this building (1 for a house). */
  units: number;
}

/** City-owned residential buildings and what they sell. */
export const HOME_OFFERS: Readonly<Record<string, HomeOffer>> = {
  house_sys: { kind: 'house', price: 9_000, units: 1 },
  apartment_sys: { kind: 'apartment', price: 4_000, units: 24 },
  tower_res: { kind: 'apartment', price: 6_500, units: 40 },
  villa: { kind: 'house', price: 22_000, units: 1 },
  sky_residence: { kind: 'apartment', price: 12_000, units: 60 },
};

/** Player-built homes (owned with the building). */
export const BUILT_HOME_TYPES: readonly string[] = ['house', 'cottage', 'apartment_block', 'tower_block'];

export const isHomeType = (type: string) => type in HOME_OFFERS || BUILT_HOME_TYPES.includes(type);

export const HOME_MAX_LEVEL = 5;
export const RENOVATION_MAX = 3;

/** Rooms a home gets with its level (the base three come with level 1). */
export const HOME_LEVEL_ROOMS: readonly (readonly string[])[] = [[], ['study'], ['guest'], ['gym'], ['cinema']];

/** Enlarging a home from `level` to `level + 1`. */
export function homeUpgradeCost(level: number) {
  return { pc: 3_000 * level, items: { planks: 10 * level, stone_blocks: 10 * level } as Record<string, number> };
}

/** Renovating finishes from `r` to `r + 1` (homes). Businesses pay a share of their price instead. */
export function renovationCost(r: number) {
  return { pc: 1_500 * (r + 1), items: { planks: 5 * (r + 1), fabric: 5 * (r + 1) } as Record<string, number> };
}
export function businessRenovationCost(price: number, r: number) {
  return { pc: Math.ceil((price * (r + 1)) / 10), items: { planks: 10 * (r + 1), fabric: 5 * (r + 1), parts: 2 * (r + 1) } as Record<string, number> };
}

/** Comfort points of furniture placed at home (energy regen +1% each, capped). */
export const COMFORT: Readonly<Record<string, number>> = {
  furniture_chair: 1,
  furniture_table: 1,
  furniture_lamp: 1,
  furniture_plant: 1,
  furniture_rug: 1,
  furniture_bookshelf: 2,
  furniture_sofa: 2,
  furniture_bed: 3,
  furniture_tv: 3,
};
export const COMFORT_CAP = 30;

/** Energy regeneration bonus (percent) of a home. */
export function homeRegenPct(base: number, level: number, renovation: number, decor: Record<string, string>): number {
  const comfort = Math.min(COMFORT_CAP, Object.values(decor).reduce((s, id) => s + (COMFORT[id] ?? 0), 0));
  return base + 5 * (Math.max(1, level) - 1) + 5 * renovation + comfort;
}

/** Each renovation level of a business adds this much to the revenue per shift (permille). */
export const BUSINESS_RENOVATION_PM = 50;

export function homeOfferFor(type: string): HomeOffer | null {
  return HOME_OFFERS[type] ?? null;
}

/** Units a residential building has (for city blocks: their housing). */
export function unitsOf(type: string): number {
  return HOME_OFFERS[type]?.units ?? (getBuilding(type)?.housing ? 1 : 0);
}
