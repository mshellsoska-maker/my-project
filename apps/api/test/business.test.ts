import { describe, expect, it } from 'vitest';
import { BUSINESS_PRICES, DEFAULT_CONFIG, isBusinessType } from '@parallel/shared';
import { businessShift } from '@parallel/economy';
import { makeWorld } from './helpers';
import { invalidateSettings } from '../src/lib/context';

type W = ReturnType<typeof makeWorld>;

const fund = (w: W, userId: number, amount: number) => {
  w.db.raw.prepare("UPDATE wallets SET balance = balance - ? WHERE owner_type = 'system' AND kind = 'mint'").run(amount);
  w.db.raw.prepare("UPDATE wallets SET balance = balance + ? WHERE owner_type = 'user' AND owner_id = ? AND kind = 'main'").run(amount, userId);
};
const bal = (w: W, type: string, id: number, kind = 'main') => w.all<{ balance: number }>('SELECT balance FROM wallets WHERE owner_type = ? AND owner_id = ? AND kind = ?', type, id, kind)[0]?.balance ?? 0;
const till = (w: W, buildingId: number) => bal(w, 'system', buildingId, 'till');

/** A player picks a profession at the Job Center and teleports to the workplace. */
async function hire(w: W, token: string, profession: string, buildingId: number) {
  const jc = w.one<{ id: number }>("SELECT id FROM buildings WHERE type = 'job_center'");
  await w.req('POST', '/travel', { buildingId: jc.id, mode: 'walk' }, token);
  expect((await w.req('POST', '/jobs/profession', { profession }, token)).status).toBe(200);
  await w.req('POST', '/travel', { buildingId, mode: 'walk' }, token);
}

describe('businesses', () => {
  it('only workplaces are businesses; civic buildings are never for sale', async () => {
    expect(isBusinessType('cafe')).toBe(true);
    expect(isBusinessType('factory')).toBe(true);
    expect(isBusinessType('job_center')).toBe(false);
    expect(isBusinessType('house_sys')).toBe(false);
    const w = makeWorld();
    const a = await w.player(1001, 'Alice');
    fund(w, a.userId, 1_000_000);
    const jc = w.one<{ id: number }>("SELECT id FROM buildings WHERE type = 'job_center'");
    expect((await w.req('POST', `/buildings/${jc.id}/buy`, {}, a.token)).body.error.code).toBe('invalid_state');
    const market = await w.req('GET', '/business/market', undefined, a.token);
    expect(market.body.items.length).toBeGreaterThan(5);
    expect(market.body.items.every((i: { type: string; price: number }) => isBusinessType(i.type) && i.price === BUSINESS_PRICES[i.type])).toBe(true);
  });

  it('owner buys a café, funds the till, sets wages; employees’ shifts bring revenue; sells it to another player', async () => {
    const w = makeWorld();
    const a = await w.player(1001, 'Alice');
    const bob = await w.player(1002, 'Bob');
    const carol = await w.player(1003, 'Carol');
    fund(w, a.userId, 20_000);
    const cafe = w.one<{ id: number; city_id: number }>("SELECT id, city_id FROM buildings WHERE type = 'cafe' ORDER BY id LIMIT 1");
    const cityBefore = bal(w, 'city', cafe.city_id);

    // buy from the city: the price goes to the city treasury
    const info0 = await w.req('GET', `/buildings/${cafe.id}/business`, undefined, a.token);
    expect(info0.body.business).toMatchObject({ price: BUSINESS_PRICES.cafe!, mine: false, owner: null });
    expect(info0.body.business.professions).toContain('seller');
    const buy = await w.req('POST', `/buildings/${cafe.id}/buy`, {}, a.token);
    expect(buy.status, JSON.stringify(buy.body)).toBe(200);
    expect(bal(w, 'user', a.userId)).toBe(DEFAULT_CONFIG.startingBalance + 20_000 - BUSINESS_PRICES.cafe!);
    expect(bal(w, 'city', cafe.city_id)).toBe(cityBefore + BUSINESS_PRICES.cafe!);
    expect(w.one('SELECT owner_type, owner_id FROM buildings WHERE id = ?', cafe.id)).toMatchObject({ owner_type: 'user', owner_id: a.userId });
    expect((await w.req('POST', `/buildings/${cafe.id}/buy`, {}, a.token)).body.error.code).toBe('bad_request');

    // an empty till cannot pay wages: nobody can start a shift
    await hire(w, bob.token, 'seller', cafe.id);
    expect((await w.req('POST', '/jobs/shift/start', { buildingId: cafe.id }, bob.token)).body.error.code).toBe('insufficient_funds');

    // only the owner manages the till and terms
    expect((await w.req('POST', `/buildings/${cafe.id}/till`, { action: 'withdraw', amount: 1 }, bob.token)).body.error.code).toBe('not_owner');
    expect((await w.req('PUT', `/buildings/${cafe.id}/business`, { wagePm: 1200 }, bob.token)).body.error.code).toBe('not_owner');
    expect((await w.req('POST', `/buildings/${cafe.id}/till`, { action: 'deposit', amount: 1000 }, a.token)).body.till).toBe(1000);
    expect((await w.req('PUT', `/buildings/${cafe.id}/business`, { wagePm: 1200 }, a.token)).status).toBe(200);
    expect((await w.req('PUT', `/buildings/${cafe.id}/business`, { wagePm: 2000 }, a.token)).status).toBe(400);

    // the Work tab shows the owner and the wage
    const jobs = await w.req('GET', '/jobs', undefined, bob.token);
    expect(jobs.body.workplaces.find((x: { id: number }) => x.id === cafe.id)).toMatchObject({ owner: 'Alice', wagePm: 1200 });

    // starting holds a full wage from the till
    const st = await w.req('POST', '/jobs/shift/start', { buildingId: cafe.id }, bob.token);
    expect(st.status, JSON.stringify(st.body)).toBe(201);
    const held = w.one<{ reserved: number; wage_pm: number }>('SELECT reserved, wage_pm FROM job_shifts WHERE id = ?', st.body.shift.shiftId);
    expect(held).toEqual({ reserved: Math.floor(140 * 1.2), wage_pm: 1200 });
    expect(till(w, cafe.id)).toBe(1000 - held.reserved);
    // the owner cannot take out money held for wages
    expect((await w.req('POST', `/buildings/${cafe.id}/till`, { action: 'withdraw', amount: 1000 }, a.token)).body.error.code).toBe('insufficient_funds');
    // the wage rate is fixed when the shift starts
    expect((await w.req('PUT', `/buildings/${cafe.id}/business`, { wagePm: 500 }, a.token)).status).toBe(200);

    const bobBefore = bal(w, 'user', bob.userId);
    const cityMid = bal(w, 'city', cafe.city_id);
    w.advance(25_000);
    const done = await w.req('POST', '/jobs/shift/complete', { shiftId: st.body.shift.shiftId, answer: [] }, bob.token);
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    const s = w.one<{ revenue: number; wage: number; tax: number; pay: number; reserved: number }>('SELECT revenue, wage, tax, pay, reserved FROM job_shifts WHERE id = ?', st.body.shift.shiftId);
    // a score-0 shift is worth half the base pay (70 PC) at the standard rate
    const { profit: _p, ...m } = businessShift({ pay: 70, level: 1, wagePm: 1200, taxBp: 500, revenuePm: 1300, perLevelPm: 100 });
    expect(s).toMatchObject({ ...m, pay: s.wage, reserved: 0 });
    expect(done.body.pay).toBe(s.wage);
    expect(bal(w, 'user', bob.userId) - bobBefore).toBe(s.wage);
    expect(bal(w, 'city', cafe.city_id) - cityMid).toBe(s.tax);
    // till: what was left + revenue after tax + the unused part of the hold
    expect(till(w, cafe.id)).toBe(1000 - s.wage + s.revenue - s.tax);
    expect(w.ledgerSum()).toBe(0);

    // the owner sees the day's numbers
    const info = await w.req('GET', `/buildings/${cafe.id}/business`, undefined, a.token);
    expect(info.body.business).toMatchObject({ mine: true, wagePm: 500, till: till(w, cafe.id), today: { shifts: 1, workers: 1, revenue: s.revenue, wages: s.wage, tax: s.tax, profit: s.revenue - s.tax - s.wage } });
    // strangers do not see the till
    expect((await w.req('GET', `/buildings/${cafe.id}/business`, undefined, bob.token)).body.business.till).toBeUndefined();

    // abandoning a shift releases the held wage back to the till
    const tillNow = till(w, cafe.id);
    expect((await w.req('POST', '/jobs/shift/start', { buildingId: cafe.id }, bob.token)).status).toBe(201);
    expect(till(w, cafe.id)).toBe(tillNow - 70);
    await w.req('POST', '/jobs/shift/abandon', {}, bob.token);
    expect(till(w, cafe.id)).toBe(tillNow);

    // sale to another player: seller gets the price minus 5% and the till
    expect((await w.req('POST', `/buildings/${cafe.id}/buy`, {}, carol.token)).body.error.code).toBe('invalid_state');
    expect((await w.req('PUT', `/buildings/${cafe.id}/business`, { salePrice: 15_000 }, a.token)).status).toBe(200);
    fund(w, carol.userId, 20_000);
    const aBefore = bal(w, 'user', a.userId);
    const sold = await w.req('POST', `/buildings/${cafe.id}/buy`, {}, carol.token);
    expect(sold.status, JSON.stringify(sold.body)).toBe(200);
    expect(bal(w, 'user', a.userId) - aBefore).toBe(15_000 - 750 + tillNow);
    expect(till(w, cafe.id)).toBe(0);
    expect(w.one('SELECT owner_id, sale_price, wage_pm FROM buildings WHERE id = ?', cafe.id)).toEqual({ owner_id: carol.userId, sale_price: null, wage_pm: 1000 });
    expect(w.all("SELECT kind FROM notifications WHERE user_id = ? AND kind = 'business_sold'", a.userId)).toHaveLength(1);
    expect(w.ledgerSum()).toBe(0);
  });

  it('owners keep a margin on shop sales, can upgrade, and own a limited number', async () => {
    const w = makeWorld();
    w.db.raw.prepare("INSERT INTO game_config (key, value, updated_at) VALUES ('businessMaxOwned', '1', 0)").run();
    invalidateSettings();
    const a = await w.player(1001, 'Alice');
    const bob = await w.player(1002, 'Bob');
    fund(w, a.userId, 100_000);
    const [cafe, other] = w.all<{ id: number }>("SELECT id FROM buildings WHERE type = 'cafe' ORDER BY id LIMIT 2");
    expect((await w.req('POST', `/buildings/${cafe!.id}/buy`, {}, a.token)).status).toBe(200);
    expect((await w.req('POST', `/buildings/${other!.id}/buy`, {}, a.token)).body.error.code).toBe('limit_reached');

    // Bob buys a coffee in Alice's café: 10% of the price lands in her till
    await w.req('POST', '/travel', { buildingId: cafe!.id, mode: 'walk' }, bob.token);
    const shop = await w.req('GET', `/shops/${cafe!.id}`, undefined, bob.token);
    const item = shop.body.items[0] as { itemId: string; price: number };
    const r = await w.req('POST', `/shops/${cafe!.id}/buy`, { itemId: item.itemId, qty: 2 }, bob.token);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(till(w, cafe!.id)).toBe(Math.floor((item.price * 2 * 1000) / 10_000));

    // upgrade: a quarter of the price per level plus materials; revenue per shift grows
    const cost = await w.req('GET', `/buildings/${cafe!.id}/upgrade-cost`, undefined, a.token);
    expect(cost.body).toMatchObject({ level: 1, pc: BUSINESS_PRICES.cafe! / 4, items: { planks: 10, stone_blocks: 10, parts: 2 } });
    for (const [k, v] of Object.entries(cost.body.items as Record<string, number>))
      w.db.raw.prepare("INSERT INTO inventory (owner_type, owner_id, item_id, qty, provenance, updated_at) VALUES ('user', ?, ?, ?, 'earned', 0)").run(a.userId, k, v);
    const up = await w.req('POST', `/buildings/${cafe!.id}/upgrade`, {}, a.token);
    expect(up.status, JSON.stringify(up.body)).toBe(200);
    const info = await w.req('GET', `/buildings/${cafe!.id}/business`, undefined, a.token);
    expect(info.body.business.level).toBe(2);
    expect(info.body.business.example.revenue).toBe(Math.floor((140 * 1400) / 1000));
    // city buildings nobody bought cannot be upgraded
    expect((await w.req('GET', `/buildings/${other!.id}/upgrade-cost`, undefined, a.token)).body.error.code).toBe('invalid_state');
    expect(w.ledgerSum()).toBe(0);
  });
});
