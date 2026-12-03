/**
 * Pure, deterministic economy rules shared by server (authoritative) and client (previews).
 * All money values are integer PC. No floating point is persisted.
 */
import { hash32 } from '@parallel/game-engine';
import {
  CHUNK_SIZE,
  NOVA_CITY,
  getRecipe,
  type GameConfig,
  type RecipeDef,
} from '@parallel/shared';

// ---------- Progression ----------

/** Total XP required to reach `level` (level 1 = 0). */
export function xpForLevel(level: number): number {
  if (level <= 1) return 0;
  return Math.floor(120 * Math.pow(level - 1, 1.65));
}

export function levelForXp(xp: number): number {
  let lvl = 1;
  while (lvl < 100 && xpForLevel(lvl + 1) <= xp) lvl++;
  return lvl;
}

/** Profession level from completed-shift XP (independent track). */
export function professionLevel(profXp: number): number {
  let lvl = 1;
  while (lvl < 20 && Math.floor(60 * Math.pow(lvl, 1.5)) <= profXp) lvl++;
  return lvl;
}

// ---------- Energy (lazy regeneration) ----------

export interface EnergyState {
  energy: number;
  updatedAt: number;
}

export function regenSeconds(cfg: GameConfig, ownsHome: boolean, homeBonusPct?: number): number {
  const base = cfg.energyRegenSeconds;
  // A home regenerates faster; a bigger, renovated, furnished home even more (homeBonusPct, see homeRegenPct).
  const pct = homeBonusPct ?? cfg.homeRegenBonusPct;
  return ownsHome ? Math.max(10, Math.floor((base * 100) / (100 + pct))) : base;
}

/** Current energy given the stored snapshot. Returns new snapshot preserving partial progress. */
export function currentEnergy(s: EnergyState, now: number, max: number, regenSec: number): EnergyState {
  if (s.energy >= max) return { energy: s.energy, updatedAt: now };
  const elapsed = Math.max(0, now - s.updatedAt);
  const gained = Math.floor(elapsed / (regenSec * 1000));
  if (gained <= 0) return s;
  const energy = Math.min(max, s.energy + gained);
  const updatedAt = energy >= max ? now : s.updatedAt + gained * regenSec * 1000;
  return { energy, updatedAt };
}

export function energyFullAt(s: EnergyState, max: number, regenSec: number): number {
  if (s.energy >= max) return s.updatedAt;
  return s.updatedAt + (max - s.energy) * regenSec * 1000;
}

// ---------- Work ----------

export function shiftPay(basePay: number, profLevel: number, score: number): number {
  const s = Math.min(1, Math.max(0, score));
  // (0.5 + 0.5*score) * base * (1 + 6% per level above 1), integer math in permille.
  const scorePm = 500 + Math.round(500 * s);
  const levelPm = 1000 + 60 * (profLevel - 1);
  return Math.floor((basePay * scorePm * levelPm) / 1_000_000);
}

/**
 * Money flow of one shift at a player-owned business. `pay` is the standard city pay for the shift (no perks).
 * Customers pay `revenue` into the business till, the city takes `tax` of it, the employee gets `wage`
 * (the rate the owner set when the shift started). Profit = revenue − tax − wage, can be negative.
 */
export function businessShift(o: { pay: number; level: number; wagePm: number; taxBp: number; revenuePm: number; perLevelPm: number }) {
  const revenue = Math.floor((o.pay * (o.revenuePm + o.perLevelPm * (Math.max(1, o.level) - 1))) / 1000);
  const tax = Math.floor((revenue * o.taxBp) / 10_000);
  const wage = Math.floor((o.pay * o.wagePm) / 1000);
  return { revenue, tax, wage, profit: revenue - tax - wage };
}

/** Upgrading a bought city business: a quarter of its price per level plus materials. */
export function businessUpgradeCost(price: number, level: number) {
  return { pc: Math.ceil((price * level) / 4), items: { planks: 10 * level, stone_blocks: 10 * level, parts: 2 * level } as Record<string, number> };
}

export function shiftXp(score: number): number {
  return 8 + Math.round(12 * Math.min(1, Math.max(0, score)));
}

// ---------- Taxes & fees ----------

/** Fee in basis points, rounded up so small trades still pay at least 1 PC when fee > 0. */
export function feeBp(amount: number, bp: number): number {
  if (bp <= 0 || amount <= 0) return 0;
  return Math.ceil((amount * bp) / 10_000);
}

/** Daily NPC demand factor per item in permille (850..1150), deterministic per UTC day. */
export function demandPermille(itemId: string, day: string): number {
  let h = 0;
  for (let i = 0; i < itemId.length; i++) h = (h * 31 + itemId.charCodeAt(i)) | 0;
  const d = Number(day.replaceAll('-', ''));
  return 850 + (hash32(h, d) % 301);
}

// ---------- Land ----------

const CENTER = NOVA_CITY.originX + NOVA_CITY.size / 2;

/** Plot price: Nova City center is most expensive; remote land is cheaper (floor 60%). */
export function plotPrice(cfg: GameConfig, x: number, y: number): number {
  const d = Math.hypot(x + 2 - CENTER, y + 2 - CENTER);
  const factorPm = d <= 48 ? 1600 - Math.round((d / 48) * 600) : Math.max(600, 1000 - Math.round((d - 48) * 2));
  return Math.round((cfg.plotBasePrice * factorPm) / 1000 / 50) * 50;
}

/** Chebyshev ring distance of a chunk from Nova City. */
export function chunkRing(cx: number, cy: number): number {
  const n = NOVA_CITY.size / CHUNK_SIZE;
  const ox = NOVA_CITY.originX / CHUNK_SIZE;
  const oy = NOVA_CITY.originY / CHUNK_SIZE;
  const dx = cx < ox ? ox - cx : Math.max(0, cx - (ox + n - 1));
  const dy = cy < oy ? oy - cy : Math.max(0, cy - (oy + n - 1));
  return Math.max(dx, dy);
}

/** Requirements for a territory expansion project; grows with distance and world size. */
export function expansionRequirements(cfg: GameConfig, cx: number, cy: number, developedCount: number) {
  const ring = Math.max(1, chunkRing(cx, cy));
  const scalePm = 1000 + (ring - 1) * 400 + Math.min(developedCount, 200) * 10;
  const items: Record<string, number> = {};
  for (const [k, v] of Object.entries(cfg.expansionBaseItems)) items[k] = Math.ceil((v * scalePm) / 1000);
  return { pc: Math.ceil((cfg.expansionBasePc * scalePm) / 1000 / 100) * 100, items };
}

// ---------- Production (lazy, batch-based) ----------

export interface BatchPlan {
  recipe: RecipeDef;
  cycles: number;
  inputs: Record<string, number>;
  outputs: Record<string, number>;
  fee: number;
  durationMs: number;
}

export function planBatch(recipeId: string, cycles: number, biomeBonus: boolean): BatchPlan | null {
  const recipe = getRecipe(recipeId);
  if (!recipe || cycles < 1) return null;
  const inputs: Record<string, number> = {};
  const outputs: Record<string, number> = {};
  for (const [k, v] of Object.entries(recipe.inputs)) inputs[k] = v * cycles;
  for (const [k, v] of Object.entries(recipe.outputs)) {
    const base = v * cycles;
    outputs[k] = biomeBonus ? base + Math.floor(base / 4) : base;
  }
  return { recipe, cycles, inputs, outputs, fee: recipe.fee * cycles, durationMs: recipe.seconds * cycles * 1000 };
}

// ---------- Passive income ----------

export function accruedIncome(pcPerHour: number, capHours: number, lastCollectedAt: number, now: number): number {
  const hours = Math.min(capHours * 3_600_000, Math.max(0, now - lastCollectedAt));
  return Math.floor((pcPerHour * hours) / 3_600_000);
}

// ---------- Ranking points ----------

/** Points granted for the n-th (1-based) action of the day under a cap: full until the cap, zero after. */
export function cappedPoints(points: number, countToday: number, cap: number): number {
  if (cap <= 0) return 0;
  return countToday <= cap ? points : 0;
}

/** Diminishing XP for repeated identical actions: 100% for first 10/day, then 50%, then 20% after 30. */
export function diminishingFactorPm(countToday: number): number {
  if (countToday <= 10) return 1000;
  if (countToday <= 30) return 500;
  return 200;
}

// ---------- Savings ----------

export function savingsInterest(cfg: GameConfig, balance: number, days: number): number {
  if (days <= 0 || balance <= 0) return 0;
  const perDay = Math.min(cfg.savingsInterestCapPerDay, Math.floor((balance * cfg.savingsInterestBpPerDay) / 10_000));
  return perDay * Math.min(days, 7);
}

// ---------- Contracts ----------

export interface NpcContractSpec {
  slot: number;
  itemId: string;
  qty: number;
  rewardPerUnit: number;
  xp: number;
}

const CONTRACT_POOL: { itemId: string; min: number; max: number; value: number }[] = [
  { itemId: 'planks', min: 10, max: 40, value: 25 },
  { itemId: 'stone_blocks', min: 10, max: 40, value: 30 },
  { itemId: 'parts', min: 5, max: 20, value: 50 },
  { itemId: 'flour', min: 15, max: 50, value: 15 },
  { itemId: 'bread', min: 10, max: 40, value: 22 },
  { itemId: 'fabric', min: 10, max: 40, value: 20 },
  { itemId: 'garment', min: 5, max: 20, value: 60 },
  { itemId: 'furniture_chair', min: 3, max: 10, value: 70 },
  { itemId: 'furniture_table', min: 2, max: 8, value: 100 },
  { itemId: 'grain', min: 30, max: 120, value: 6 },
  { itemId: 'wood', min: 30, max: 100, value: 10 },
  { itemId: 'stone', min: 30, max: 100, value: 12 },
];

/** City-issued NPC delivery contracts for a UTC day (deterministic). Pays 125% of value. */
export function npcContractsForDay(day: string, count: number): NpcContractSpec[] {
  const d = Number(day.replaceAll('-', ''));
  const out: NpcContractSpec[] = [];
  const used = new Set<number>();
  for (let slot = 0; out.length < count && slot < count * 4; slot++) {
    const pick = hash32(d, slot, 77) % CONTRACT_POOL.length;
    if (used.has(pick)) continue;
    used.add(pick);
    const p = CONTRACT_POOL[pick]!;
    const qty = p.min + (hash32(d, slot, 78) % (p.max - p.min + 1));
    out.push({ slot: out.length, itemId: p.itemId, qty, rewardPerUnit: Math.ceil((p.value * 125) / 100), xp: 2 });
  }
  return out;
}
