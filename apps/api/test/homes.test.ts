import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, HOME_OFFERS, homeUpgradeCost, planInterior, renovationCost } from '@parallel/shared';
import { makeWorld } from './helpers';
import { interiorSeed } from '../src/routes/homes';

type W = ReturnType<typeof makeWorld>;
const fund = (w: W, userId: number, amount: number) => {
  w.db.raw.prepare("UPDATE wallets SET balance = balance - ? WHERE owner_type = 'system' AND kind = 'mint'").run(amount);
  w.db.raw.prepare("UPDATE wallets SET balance = balance + ? WHERE owner_type = 'user' AND owner_id = ? AND kind = 'main'").run(amount, userId);
};
const give = (w: W, userId: number, items: Record<string, number>) => {
  for (const [k, v] of Object.entries(items))
    w.db.raw.prepare("INSERT INTO inventory (owner_type, owner_id, item_id, qty, provenance, updated_at) VALUES ('user', ?, ?, ?, 'earned', 0) ON CONFLICT (owner_type, owner_id, item_id) DO UPDATE SET qty = qty + excluded.qty").run(userId, k, v);
};
const qty = (w: W, userId: number, itemId: string) => w.all<{ qty: number }>("SELECT qty FROM inventory WHERE owner_type = 'user' AND owner_id = ? AND item_id = ?", userId, itemId)[0]?.qty ?? 0;
const bal = (w: W, userId: number) => w.one<{ balance: number }>("SELECT balance FROM wallets WHERE owner_type = 'user' AND owner_id = ? AND kind = 'main'", userId).balance;

describe('homes & interiors', () => {
  it('buy a city house, open it to guests, enlarge, renovate, furnish, sell back', async () => {
    const w = makeWorld();
    const a = await w.player(1001, 'Alice');
    const bob = await w.player(1002, 'Bob');
    fund(w, a.userId, 50_000);
    const house = w.one<{ id: number }>("SELECT id FROM buildings WHERE type = 'house_sys' ORDER BY id DESC LIMIT 1");
    const regen0 = (await w.req('GET', '/me', undefined, a.token)).body.profile.energyRegenSeconds;

    // a city house is a show home with a price
    const show = await w.req('GET', `/buildings/${house.id}/interior`, undefined, bob.token);
    expect(show.status, JSON.stringify(show.body)).toBe(200);
    expect(show.body.interior).toMatchObject({ home: true, owner: null, editor: null, offer: { kind: 'house', price: HOME_OFFERS.house_sys!.price, free: 1 } });

    const buy = await w.req('POST', `/buildings/${house.id}/home/buy`, {}, a.token);
    expect(buy.status, JSON.stringify(buy.body)).toBe(200);
    expect(w.one('SELECT owner_type, owner_id FROM buildings WHERE id = ?', house.id)).toEqual({ owner_type: 'user', owner_id: a.userId });
    expect(w.one('SELECT home_building_id FROM player_profiles WHERE user_id = ?', a.userId).home_building_id).toBe(house.id);
    // a home regenerates energy faster
    expect((await w.req('GET', '/me', undefined, a.token)).body.profile.energyRegenSeconds).toBeLessThan(regen0);
    // only one bought home
    const flat = w.one<{ id: number }>("SELECT id FROM buildings WHERE type = 'apartment_sys' LIMIT 1");
    expect((await w.req('POST', `/buildings/${flat.id}/home/buy`, {}, a.token)).body.error.code).toBe('limit_reached');

    // private by default; public lets anyone look in
    expect((await w.req('GET', `/buildings/${house.id}/interior`, undefined, bob.token)).body.error.code).toBe('forbidden');
    expect((await w.req('PUT', `/buildings/${house.id}/interior/visibility`, { visibility: 'public' }, bob.token)).body.error.code).toBe('not_owner');
    expect((await w.req('PUT', `/buildings/${house.id}/interior/visibility`, { visibility: 'public' }, a.token)).status).toBe(200);
    const seen = await w.req('GET', `/buildings/${house.id}/interior`, undefined, bob.token);
    expect(seen.body.interior).toMatchObject({ owner: { name: 'Alice' }, editor: null, level: 1 });

    // enlarge: money + materials → a new room
    expect((await w.req('POST', `/buildings/${house.id}/interior/upgrade`, { unit: 0 }, a.token)).body.error.code).toBe('insufficient_items');
    give(w, a.userId, homeUpgradeCost(1).items);
    expect((await w.req('POST', `/buildings/${house.id}/interior/upgrade`, { unit: 0 }, a.token)).body.level).toBe(2);
    const mine = (await w.req('GET', `/buildings/${house.id}/interior`, undefined, a.token)).body.interior;
    expect(mine).toMatchObject({ editor: 'home', level: 2, costs: { upgrade: homeUpgradeCost(2), renovate: renovationCost(0) } });

    // renovate
    give(w, a.userId, renovationCost(0).items);
    expect((await w.req('POST', `/buildings/${house.id}/interior/renovate`, { unit: 0 }, a.token)).body.renovation).toBe(1);

    // furnish: a bed goes into a big enough spot; comfort adds to the regen bonus
    const plan = planInterior({ type: 'house_sys', seed: interiorSeed(house.id, 0), level: 2, renovation: 1 })!;
    expect(plan.rooms.some((r) => r.id === 'study')).toBe(true);
    const big = plan.slots.find((s) => s.w >= 2 && s.d >= 2)!;
    expect((await w.req('PUT', `/buildings/${house.id}/interior/decor`, { unit: 0, slot: big.id, itemId: 'furniture_bed' }, a.token)).body.error.code).toBe('insufficient_items');
    give(w, a.userId, { furniture_bed: 1 });
    const small = plan.slots.find((s) => s.w < 2 || s.d < 2);
    if (small) expect((await w.req('PUT', `/buildings/${house.id}/interior/decor`, { unit: 0, slot: small.id, itemId: 'furniture_bed' }, a.token)).body.error.code).toBe('bad_request');
    expect((await w.req('PUT', `/buildings/${house.id}/interior/decor`, { unit: 0, slot: 'nope:9', itemId: 'furniture_bed' }, a.token)).body.error.code).toBe('bad_request');
    const regen1 = (await w.req('GET', `/buildings/${house.id}/interior`, undefined, a.token)).body.interior.regenPct;
    const put = await w.req('PUT', `/buildings/${house.id}/interior/decor`, { unit: 0, slot: big.id, itemId: 'furniture_bed' }, a.token);
    expect(put.body.decor, JSON.stringify(put.body)).toEqual({ [big.id]: 'furniture_bed' });
    expect(qty(w, a.userId, 'furniture_bed')).toBe(0);
    expect((await w.req('GET', `/buildings/${house.id}/interior`, undefined, a.token)).body.interior.regenPct).toBe(regen1 + 3);
    // remove → back to the inventory, put again for the sale test
    await w.req('PUT', `/buildings/${house.id}/interior/decor`, { unit: 0, slot: big.id, itemId: null }, a.token);
    expect(qty(w, a.userId, 'furniture_bed')).toBe(1);
    await w.req('PUT', `/buildings/${house.id}/interior/decor`, { unit: 0, slot: big.id, itemId: 'furniture_bed' }, a.token);

    // sell back to the city: 60% of everything spent, furniture returns
    const invested = HOME_OFFERS.house_sys!.price + homeUpgradeCost(1).pc + renovationCost(0).pc;
    expect((await w.req('GET', `/buildings/${house.id}/interior`, undefined, a.token)).body.interior.sellBack).toBe(Math.floor(invested * 0.6));
    const before = bal(w, a.userId);
    const sold = await w.req('POST', '/homes/mine/sell', {}, a.token);
    expect(sold.body.refund).toBe(Math.floor(invested * 0.6));
    expect(bal(w, a.userId) - before).toBe(sold.body.refund);
    expect(qty(w, a.userId, 'furniture_bed')).toBe(1);
    expect(w.one('SELECT owner_type FROM buildings WHERE id = ?', house.id).owner_type).toBe('system');
    expect(bal(w, a.userId)).toBe(DEFAULT_CONFIG.startingBalance + 50_000 - invested + sold.body.refund);
    expect(w.ledgerSum()).toBe(0);
  });

  it('apartments: each buyer gets the next free unit with its own interior', async () => {
    const w = makeWorld();
    const a = await w.player(1001, 'Alice');
    const bob = await w.player(1002, 'Bob');
    const block = w.one<{ id: number }>("SELECT id FROM buildings WHERE type = 'apartment_sys' LIMIT 1");
    const r1 = await w.req('POST', `/buildings/${block.id}/home/buy`, {}, a.token);
    const r2 = await w.req('POST', `/buildings/${block.id}/home/buy`, {}, bob.token);
    expect([r1.body.unit, r2.body.unit]).toEqual([1, 2]);
    // the building stays the city's; each opens their own flat
    expect(w.one('SELECT owner_type FROM buildings WHERE id = ?', block.id).owner_type).toBe('system');
    const ia = (await w.req('GET', `/buildings/${block.id}/interior`, undefined, a.token)).body.interior;
    const ib = (await w.req('GET', `/buildings/${block.id}/interior`, undefined, bob.token)).body.interior;
    expect([ia.unit, ia.editor, ib.unit, ib.editor]).toEqual([1, 'home', 2, 'home']);
    expect(ia.seed).not.toBe(ib.seed);
    expect(ia.offer).toMatchObject({ kind: 'apartment', free: HOME_OFFERS.apartment_sys!.units - 2 });
    // someone else's flat is private
    expect((await w.req('GET', `/buildings/${block.id}/interior?unit=1`, undefined, bob.token)).body.error.code).toBe('forbidden');
    expect(w.ledgerSum()).toBe(0);
  });

  it('business owners renovate their premises and earn more per shift; workers on shift are inside', async () => {
    const w = makeWorld();
    const a = await w.player(1001, 'Alice');
    const bob = await w.player(1002, 'Bob');
    fund(w, a.userId, 100_000);
    const cafe = w.one<{ id: number }>("SELECT id FROM buildings WHERE type = 'cafe' ORDER BY id LIMIT 1");
    expect((await w.req('POST', `/buildings/${cafe.id}/interior/renovate`, { unit: 0 }, a.token)).body.error.code).toBe('not_owner');
    await w.req('POST', `/buildings/${cafe.id}/buy`, {}, a.token);
    const rev0 = (await w.req('GET', `/buildings/${cafe.id}/business`, undefined, a.token)).body.business.example.revenue;
    const cost = (await w.req('GET', `/buildings/${cafe.id}/interior`, undefined, a.token)).body.interior.costs.renovate;
    give(w, a.userId, cost.items);
    const r = await w.req('POST', `/buildings/${cafe.id}/interior/renovate`, { unit: 0 }, a.token);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect((await w.req('GET', `/buildings/${cafe.id}/business`, undefined, a.token)).body.business.example.revenue).toBe(rev0 + Math.floor((140 * 50) / 1000));
    // furniture slots are for homes only
    expect((await w.req('PUT', `/buildings/${cafe.id}/interior/decor`, { unit: 0, slot: 'floor:0', itemId: 'furniture_plant' }, a.token)).body.error.code).toBe('bad_request');

    // Bob works a shift there: he is shown inside as a worker
    await w.req('POST', `/buildings/${cafe.id}/till`, { action: 'deposit', amount: 1000 }, a.token);
    const jc = w.one<{ id: number }>("SELECT id FROM buildings WHERE type = 'job_center'");
    await w.req('POST', '/travel', { buildingId: jc.id, mode: 'walk' }, bob.token);
    await w.req('POST', '/jobs/profession', { profession: 'seller' }, bob.token);
    await w.req('POST', '/travel', { buildingId: cafe.id, mode: 'walk' }, bob.token);
    expect((await w.req('POST', '/jobs/shift/start', { buildingId: cafe.id }, bob.token)).status).toBe(201);
    const inside = (await w.req('GET', `/buildings/${cafe.id}/interior`, undefined, a.token)).body.interior;
    expect(inside.occupants).toEqual([expect.objectContaining({ name: 'Bob', role: 'worker', profession: 'seller' })]);
    expect(inside.renovation).toBe(1);
    expect(w.ledgerSum()).toBe(0);
  });
});
