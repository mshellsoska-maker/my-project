import { describe, expect, it } from 'vitest';
import { generateMission, solveStep, type Mission } from '@parallel/game-engine';
import { makeWorld } from './helpers';

async function sellerAtShop() {
  const w = makeWorld();
  const a = await w.player(1001, 'Alice');
  const jc = w.one<{ id: number }>("SELECT id FROM buildings WHERE type = 'job_center'");
  await w.req('POST', '/travel', { buildingId: jc.id, mode: 'walk' }, a.token);
  expect((await w.req('POST', '/jobs/profession', { profession: 'seller' }, a.token)).status).toBe(200);
  const shop = w.one<{ id: number }>("SELECT id FROM buildings WHERE type = 'grocery' AND status = 'active' LIMIT 1");
  await w.req('POST', '/travel', { buildingId: shop.id, mode: 'walk' }, a.token);
  return { w, a, shop };
}

describe('seller missions (Mission Engine)', () => {
  it('plays a mission step by step at a shop and gets paid once', async () => {
    const { w, a, shop } = await sellerAtShop();
    const st = await w.req('POST', '/jobs/shift/start', { buildingId: shop.id }, a.token);
    expect(st.status).toBe(201);
    const sh = st.body.shift;
    expect(sh.template).toBeTruthy();
    const m = sh.mission as Mission;
    // the client can regenerate the exact same mission
    const row = w.one<{ seed: number; difficulty: number }>('SELECT seed, difficulty FROM job_shifts WHERE id = ?', sh.shiftId);
    expect(generateMission(sh.template, row.seed, row.difficulty, shop.id)).toEqual(m);
    expect((await w.req('POST', '/jobs/shift/step', { shiftId: sh.shiftId, step: 1, answer: [] }, a.token)).status).toBe(409);
    w.advance(25_000);
    expect((await w.req('POST', '/jobs/shift/complete', { shiftId: sh.shiftId, answer: [] }, a.token)).body.error.code).toBe('invalid_state');
    for (let i = 0; i < m.steps.length; i++) {
      const r = await w.req('POST', '/jobs/shift/step', { shiftId: sh.shiftId, step: i, answer: solveStep(m.steps[i]!) }, a.token);
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      expect(r.body.score).toBe(1);
      expect(w.lastQueries).toBeLessThanOrEqual(45);
      // the same step twice is refused
      expect((await w.req('POST', '/jobs/shift/step', { shiftId: sh.shiftId, step: i, answer: [] }, a.token)).status).toBe(409);
    }
    const done = await w.req('POST', '/jobs/shift/complete', { shiftId: sh.shiftId, answer: [] }, a.token);
    expect(done.status).toBe(200);
    expect(done.body.score).toBe(1);
    expect(done.body.pay).toBeGreaterThan(0);
    expect((await w.req('POST', '/jobs/shift/complete', { shiftId: sh.shiftId, answer: [] }, a.token)).status).toBeGreaterThanOrEqual(400);
    expect(w.ledgerSum()).toBe(0);
  });

  it('wrong answers earn less, and the next missions avoid the last templates', async () => {
    const { w, a, shop } = await sellerAtShop();
    const seen: string[] = [];
    for (let k = 0; k < 4; k++) {
      w.one('UPDATE player_profiles SET energy = 100 WHERE user_id = ?', a.userId);
      const st = await w.req('POST', '/jobs/shift/start', { buildingId: shop.id }, a.token);
      expect(st.status, JSON.stringify(st.body)).toBe(201);
      const sh = st.body.shift;
      expect(seen.slice(-3)).not.toContain(sh.template);
      seen.push(sh.template);
      const m = sh.mission as Mission;
      w.advance(25_000);
      for (let i = 0; i < m.steps.length; i++) await w.req('POST', '/jobs/shift/step', { shiftId: sh.shiftId, step: i, answer: [] }, a.token);
      const done = await w.req('POST', '/jobs/shift/complete', { shiftId: sh.shiftId, answer: [] }, a.token);
      expect(done.status).toBe(200);
      expect(done.body.score).toBeLessThan(1);
    }
    expect(new Set(seen).size).toBe(4);
    expect(w.ledgerSum()).toBe(0);
  });

  it('other professions keep their classic shift task', async () => {
    const w = makeWorld();
    const a = await w.player(1002, 'Bob');
    const jc = w.one<{ id: number }>("SELECT id FROM buildings WHERE type = 'job_center'");
    await w.req('POST', '/travel', { buildingId: jc.id, mode: 'walk' }, a.token);
    await w.req('POST', '/jobs/profession', { profession: 'courier' }, a.token);
    const wh = w.one<{ id: number }>("SELECT id FROM buildings WHERE type = 'warehouse' LIMIT 1");
    await w.req('POST', '/travel', { buildingId: wh.id, mode: 'walk' }, a.token);
    const st = await w.req('POST', '/jobs/shift/start', { buildingId: wh.id }, a.token);
    expect(st.status).toBe(201);
    expect(st.body.shift.template ?? null).toBeNull();
    expect(st.body.shift.payload).toBeTruthy();
  });
});
