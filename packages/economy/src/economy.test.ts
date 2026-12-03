import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, ITEMS, SHOPS, getItem, npcBuyPrice, shopPrice } from '@parallel/shared';
import {
  accruedIncome, cappedPoints, currentEnergy, demandPermille, energyFullAt, expansionRequirements, feeBp,
  levelForXp, npcContractsForDay, planBatch, plotPrice, shiftPay, xpForLevel,
} from './index';

describe('progression', () => {
  it('xp curve is monotonic and invertible', () => {
    for (let l = 1; l < 50; l++) {
      expect(xpForLevel(l + 1)).toBeGreaterThan(xpForLevel(l));
      expect(levelForXp(xpForLevel(l))).toBe(l);
      expect(levelForXp(xpForLevel(l + 1) - 1)).toBe(l);
    }
  });
});

describe('energy', () => {
  it('regenerates lazily and keeps partial progress', () => {
    const s = { energy: 50, updatedAt: 0 };
    const r = currentEnergy(s, 90_000 * 3 + 500, 100, 90);
    expect(r.energy).toBe(53);
    expect(r.updatedAt).toBe(270_000);
    expect(currentEnergy(s, 10_000_000, 100, 90).energy).toBe(100);
    expect(energyFullAt(s, 100, 90)).toBe(50 * 90_000);
  });
});

describe('money math is integer and bounded', () => {
  it('fees', () => {
    expect(feeBp(1000, 300)).toBe(30);
    expect(feeBp(1, 300)).toBe(1);
    expect(feeBp(1000, 0)).toBe(0);
  });
  it('shift pay', () => {
    expect(shiftPay(140, 1, 1)).toBe(140);
    expect(shiftPay(140, 1, 0)).toBe(70);
    expect(Number.isInteger(shiftPay(157, 7, 0.37))).toBe(true);
  });
  it('NPC buyback is always below NPC sell price (no arbitrage loop)', () => {
    for (const shop of SHOPS)
      for (const s of shop.sells) {
        const item = getItem(s.itemId)!;
        for (const day of ['2026-01-01', '2026-06-15', '2026-12-31']) {
          expect(npcBuyPrice(item, demandPermille(item.id, day))).toBeLessThan(shopPrice(item, s.markup));
        }
      }
    for (const item of ITEMS) expect(Number.isInteger(item.value)).toBe(true);
  });
  it('production never creates value from nothing instantly', () => {
    const b = planBatch('planks', 10, false)!;
    expect(b.inputs.wood).toBe(20);
    expect(b.outputs.planks).toBe(10);
    expect(b.durationMs).toBe(400_000);
    expect(planBatch('cut_wood', 4, true)!.outputs.wood).toBe(20);
  });
  it('income caps', () => {
    expect(accruedIncome(60, 12, 0, 3_600_000)).toBe(60);
    expect(accruedIncome(60, 12, 0, 100 * 3_600_000)).toBe(720);
  });
  it('plot price decreases with distance', () => {
    expect(plotPrice(DEFAULT_CONFIG, 30, 30)).toBeGreaterThan(plotPrice(DEFAULT_CONFIG, 200, 200));
    expect(plotPrice(DEFAULT_CONFIG, 1000, 1000) % 50).toBe(0);
  });
  it('expansion costs grow with ring', () => {
    const a = expansionRequirements(DEFAULT_CONFIG, 2, 0, 4);
    const b = expansionRequirements(DEFAULT_CONFIG, 6, 0, 4);
    expect(b.pc).toBeGreaterThan(a.pc);
  });
  it('daily caps', () => {
    expect(cappedPoints(5, 1, 12)).toBe(5);
    expect(cappedPoints(5, 13, 12)).toBe(0);
  });
  it('npc contracts are deterministic per day', () => {
    expect(npcContractsForDay('2026-12-03', 6)).toEqual(npcContractsForDay('2026-12-03', 6));
    expect(npcContractsForDay('2026-12-03', 6)).toHaveLength(6);
  });
});

describe('business shift', () => {
  it('splits revenue between city tax, wage and the owner', async () => {
    const { businessShift, businessUpgradeCost } = await import('./index');
    const r = businessShift({ pay: 140, level: 1, wagePm: 1000, taxBp: 500, revenuePm: 1300, perLevelPm: 100 });
    expect(r).toEqual({ revenue: 182, tax: 9, wage: 140, profit: 33 });
    const hi = businessShift({ pay: 140, level: 3, wagePm: 1500, taxBp: 500, revenuePm: 1300, perLevelPm: 100 });
    expect(hi.revenue).toBe(210);
    expect(hi.profit).toBeLessThan(0);
    expect(businessUpgradeCost(12000, 2)).toEqual({ pc: 6000, items: { planks: 20, stone_blocks: 20, parts: 4 } });
  });
});
