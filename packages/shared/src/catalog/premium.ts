/**
 * Paid advantages for Telegram Stars (owner decision 2026-12-03: pay-to-win is allowed). Every offer is a fixed
 * price with a fixed, visible effect: no random paid rewards, no timers that pressure the buyer. Real-world prizes
 * stay in equal-condition championships only (paid perks do not apply there).
 * Products live in the `shop_products` table (seeded by migrations; the admin panel can edit prices). This file is
 * the reference for what each effect does.
 */

export type BoostKind = 'xp' | 'pay' | 'build';

/** Effect bundle granted by a purchase. Applied atomically by the payment fulfilment. */
export interface ProductContents {
  pc?: number;
  items?: Record<string, number>;
  vipDays?: number;
  supporter?: boolean;
  /** 24h-style boosts: kind → hours. Stack by extending the end time. */
  boosts?: Partial<Record<BoostKind, number>>;
  /** Credits to found an organization without the fee and level requirement, with starting capital. */
  founder?: number;
}

export interface PremiumProductDef {
  id: string;
  category: 'currency' | 'resources' | 'vip' | 'boost' | 'energy' | 'speedup' | 'founder' | 'clothing' | 'decorations' | 'support';
  stars: number;
  contents: ProductContents;
  sort: number;
  /** Lifetime purchase limit per player (founder pack). */
  perUser?: number;
}

/** Everything a VIP subscription changes, in one place (also shown in the store). */
export const VIP_PERKS = {
  xpPct: 25,
  payPct: 20,
  energyMaxBonus: 50,
  regenPct: 50,
  buildPct: 25,
  listingsBonus: 10,
  outfitSlots: 12,
} as const;

/** Bonus of each boost while active. */
export const BOOST_PCT: Record<BoostKind, number> = { xp: 100, pay: 50, build: 50 };
/** Time reductions never exceed this share. */
export const MAX_TIME_CUT_PCT = 75;
/** A speed-up token removes this much remaining construction or production time. */
export const SPEEDUP_MS = 60 * 60_000;
/** Starting treasury of an organization founded with a founder credit (minted, provenance `purchased`). */
export const FOUNDER_CAPITAL = 25_000;
export const FOUNDER_ITEMS: Record<string, number> = { planks: 40, stone_blocks: 40, parts: 10 };

export const PREMIUM_PRODUCTS: PremiumProductDef[] = [
  { id: 'pc_pack_s', category: 'currency', stars: 50, contents: { pc: 4000 }, sort: 1 },
  { id: 'pc_pack_m', category: 'currency', stars: 200, contents: { pc: 18000 }, sort: 2 },
  { id: 'pc_pack_l', category: 'currency', stars: 500, contents: { pc: 50000 }, sort: 3 },
  { id: 'pc_pack_xl', category: 'currency', stars: 1000, contents: { pc: 110000 }, sort: 4 },
  { id: 'founder_pack', category: 'founder', stars: 750, contents: { founder: 1, vipDays: 7 }, sort: 5, perUser: 3 },
  { id: 'vip_30', category: 'vip', stars: 250, contents: { vipDays: 30 }, sort: 6 },
  { id: 'boost_xp_24h', category: 'boost', stars: 60, contents: { boosts: { xp: 24 } }, sort: 7 },
  { id: 'boost_pay_24h', category: 'boost', stars: 60, contents: { boosts: { pay: 24 } }, sort: 8 },
  { id: 'boost_build_24h', category: 'boost', stars: 60, contents: { boosts: { build: 24 } }, sort: 9 },
  { id: 'energy_pack', category: 'energy', stars: 40, contents: { items: { energy_cell: 5 } }, sort: 10 },
  { id: 'speedup_pack', category: 'speedup', stars: 80, contents: { items: { token_speedup: 5 } }, sort: 11 },
  { id: 'materials_builder', category: 'resources', stars: 120, contents: { items: { planks: 60, stone_blocks: 60, parts: 15 } }, sort: 12 },
  { id: 'materials_industry', category: 'resources', stars: 200, contents: { items: { metal: 60, parts: 40, fabric: 30 } }, sort: 13 },
  { id: 'outfit_gentleman', category: 'clothing', stars: 75, contents: { items: { clothing_top_suit: 1, clothing_hat_tophat: 1, clothing_shoes_formal: 1 } }, sort: 30 },
  { id: 'decor_monument', category: 'decorations', stars: 90, contents: { items: { decor_statue: 1, decor_fountain: 1 } }, sort: 40 },
  { id: 'supporter_badge', category: 'support', stars: 100, contents: { items: { badge_supporter: 1 }, supporter: true }, sort: 50 },
];

export interface Perks {
  vip: boolean;
  /** Active boosts and their end times. */
  boosts: Partial<Record<BoostKind, number>>;
  xpPct: number;
  payPct: number;
  energyMaxBonus: number;
  regenPct: number;
  buildPct: number;
  listingsBonus: number;
  outfitSlots: number;
}

/** Perks a player has right now, from the VIP end time and the boost end times stored on the profile. */
export function perksFor(vipUntil: number | null | undefined, boosts: Partial<Record<BoostKind, number>> | null | undefined, now: number): Perks {
  const vip = (vipUntil ?? 0) > now;
  const active: Partial<Record<BoostKind, number>> = {};
  for (const k of ['xp', 'pay', 'build'] as BoostKind[]) {
    const until = boosts?.[k];
    if (until && until > now) active[k] = until;
  }
  const v = (n: number) => (vip ? n : 0);
  return {
    vip,
    boosts: active,
    xpPct: v(VIP_PERKS.xpPct) + (active.xp ? BOOST_PCT.xp : 0),
    payPct: v(VIP_PERKS.payPct) + (active.pay ? BOOST_PCT.pay : 0),
    energyMaxBonus: v(VIP_PERKS.energyMaxBonus),
    regenPct: v(VIP_PERKS.regenPct),
    buildPct: Math.min(MAX_TIME_CUT_PCT, v(VIP_PERKS.buildPct) + (active.build ? BOOST_PCT.build : 0)),
    listingsBonus: v(VIP_PERKS.listingsBonus),
    outfitSlots: vip ? VIP_PERKS.outfitSlots : 4,
  };
}

/** Applies a percentage bonus to an integer amount (pay, XP). */
export const withBonus = (amount: number, pct: number) => (pct > 0 ? Math.floor((amount * (100 + pct)) / 100) : amount);
/** Shortens a duration by a percentage (construction, production). */
export const withTimeCut = (ms: number, pct: number) => (pct > 0 ? Math.round((ms * (100 - Math.min(MAX_TIME_CUT_PCT, pct))) / 100) : ms);
