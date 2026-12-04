import { PROFESSIONS } from './professions';

/**
 * Businesses: workplaces any player can own. The owner earns from the work their employees do there.
 * Civic buildings (city hall, bank, job center, …) belong to the city and are never for sale.
 */
export const CIVIC_TYPES: readonly string[] = ['city_hall', 'bank', 'job_center', 'community_center', 'construction_center', 'market', 'bus_station'];

/** Price of a city-owned business bought from Nova City (paid to the city treasury). */
export const BUSINESS_PRICES: Readonly<Record<string, number>> = {
  cafe: 12_000,
  greenhouse: 14_000,
  grocery: 15_000,
  clothing_store: 18_000,
  home_store: 22_000,
  warehouse: 26_000,
  car_dealer: 40_000,
  factory: 45_000,
  business_tower: 120_000,
  skyscraper: 250_000,
};

const WORKPLACE_TYPES = new Set(PROFESSIONS.flatMap((p) => p.workplaces));

/** Any building where some profession works, except civic ones. */
export function isBusinessType(type: string): boolean {
  return WORKPLACE_TYPES.has(type) && !CIVIC_TYPES.includes(type);
}

/** Professions that can be hired at this business type. */
export function professionsAt(type: string): string[] {
  return PROFESSIONS.filter((p) => p.workplaces.includes(type)).map((p) => p.id);
}

/** Wage the owner pays, permille of the standard city pay for the same shift. */
export const WAGE_PM = { min: 500, max: 1500, default: 1000 } as const;

/** Wallet "till" of a business: money from customers, wages come out of it. */
export const TILL_KIND = 'till';

/**
 * Organization headquarters. Every organization has a building: a new one the city puts up on a free plot when
 * the organization is founded, or a building the founder already owns (a bought business, an office they built).
 * Homes, parks and civic buildings cannot be headquarters.
 */
export const ORG_HQ_TYPE = 'org_hq';
const HQ_CATEGORIES = new Set(['commercial', 'industrial', 'storage']);
export function canBeHq(type: string, category: string): boolean {
  return HQ_CATEGORIES.has(category) && !CIVIC_TYPES.includes(type);
}
