import { describe, expect, it } from 'vitest';
import { DISPLAYS, RETAIL_PRODUCTS, SELLER_TEMPLATES, generateMission, missionScore, pickTemplate, scoreStep, shopLayout, solveStep } from './missions';

describe('seller missions', () => {
  it('has 8–15 templates with distinct action sequences', () => {
    expect(SELLER_TEMPLATES.length).toBeGreaterThanOrEqual(8);
    expect(SELLER_TEMPLATES.length).toBeLessThanOrEqual(15);
    const seqs = new Set(SELLER_TEMPLATES.map((t) => t.steps.map((s) => s.kind).join('>')));
    expect(seqs.size).toBe(SELLER_TEMPLATES.length);
  });

  it('every generated step is solvable (solution scores 1) and wrong answers score less', () => {
    for (const t of SELLER_TEMPLATES)
      for (let seed = 1; seed < 60; seed++)
        for (const d of [1, 3, 5]) {
          if (d < t.minDifficulty) continue;
          const m = generateMission(t.id, seed * 7919, d, 100 + seed);
          expect(m.steps.length).toBe(t.steps.length);
          for (const s of m.steps) {
            const sol = solveStep(s);
            expect(scoreStep(s, sol), `${t.id} ${s.kind} seed ${seed}`).toBe(1);
            expect(scoreStep(s, [])).toBeLessThan(1);
          }
        }
  });

  it('is deterministic and shelves after a pickup go to that product’s display', () => {
    const a = generateMission('delivery', 42, 3, 7);
    expect(generateMission('delivery', 42, 3, 7)).toEqual(a);
    const pick = a.steps[1]!;
    const shelve = a.steps[2]!;
    const prod = RETAIL_PRODUCTS[(pick.payload as { product: number }).product]!;
    expect(a.layout[DISPLAYS.indexOf(shelve.station as (typeof DISPLAYS)[number])]).toBe(prod.cat);
    expect(pick.room).toBe('storage');
  });

  it('layouts differ between shops and cover all categories', () => {
    const l = shopLayout(1);
    expect(new Set(l).size).toBe(5);
    const many = new Set(Array.from({ length: 20 }, (_, i) => shopLayout(i).join()));
    expect(many.size).toBeGreaterThan(5);
  });

  it('variety engine avoids the last three templates and covers many templates over time', () => {
    const recent: string[] = [];
    const seen = new Set<string>();
    for (let i = 0; i < 40; i++) {
      const t = pickTemplate(i * 2654435761, 5, recent);
      expect(recent.slice(0, 3)).not.toContain(t.id);
      seen.add(t.id);
      recent.unshift(t.id);
    }
    expect(seen.size).toBeGreaterThanOrEqual(8);
    // beginners only get beginner templates
    for (let i = 0; i < 30; i++) expect(pickTemplate(i, 1, []).minDifficulty).toBe(1);
  });

  it('mission score is the mean of all steps and 0 when unfinished', () => {
    expect(missionScore([1, 0.5], 2)).toBe(0.75);
    expect(missionScore([1], 2)).toBe(0);
  });
});
