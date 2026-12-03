import { describe, expect, it } from 'vitest';
import { feeBp } from '@parallel/economy';
import { makeWorld } from './helpers';

function give(w: ReturnType<typeof makeWorld>, userId: number, itemId: string, qty: number) {
  w.db.raw.prepare("INSERT INTO inventory (owner_type, owner_id, item_id, qty, provenance, updated_at) VALUES ('user', ?, ?, ?, 'earned', 0) ON CONFLICT (owner_type, owner_id, item_id) DO UPDATE SET qty = qty + excluded.qty").run(userId, itemId, qty);
}
const qtyOf = (w: ReturnType<typeof makeWorld>, userId: number, itemId: string) =>
  (w.one<{ qty: number } | undefined>("SELECT qty FROM inventory WHERE owner_type = 'user' AND owner_id = ? AND item_id = ?", userId, itemId)?.qty ?? 0);
const bal = (w: ReturnType<typeof makeWorld>, userId: number) => w.one<{ balance: number }>("SELECT balance FROM wallets WHERE owner_type = 'user' AND owner_id = ? AND kind = 'main'", userId).balance;

describe('marketplace', () => {
  it('lists, buys with fee and keeps the ledger balanced', async () => {
    const w = makeWorld();
    const a = await w.player(1001, 'Alice');
    const b = await w.player(1002, 'Bobby');
    give(w, a.userId, 'planks', 10);
    const l = await w.req('POST', '/market/listings', { itemId: 'planks', qty: 10, pricePerUnit: 30 }, a.token);
    expect(l.status).toBe(201);
    expect(qtyOf(w, a.userId, 'planks')).toBe(0);
    const list = await w.req('GET', '/market/listings?itemId=planks', undefined, b.token);
    const id = list.body.items[0].id;
    expect((await w.req('POST', `/market/listings/${id}/buy`, { qty: 4 }, a.token)).status).toBe(400);
    const buy = await w.req('POST', `/market/listings/${id}/buy`, { qty: 4 }, b.token);
    expect(buy.status).toBe(200);
    expect(qtyOf(w, b.userId, 'planks')).toBe(4);
    expect(bal(w, b.userId)).toBe(5000 - 120);
    expect(bal(w, a.userId)).toBe(5000 + 120 - feeBp(120, 300));
    // cancel returns the rest
    expect((await w.req('DELETE', `/market/listings/${id}`, undefined, a.token)).status).toBe(200);
    expect(qtyOf(w, a.userId, 'planks')).toBe(6);
    expect(w.ledgerSum()).toBe(0);
  });

  it('two concurrent buyers cannot oversell a listing', async () => {
    const w = makeWorld();
    const a = await w.player(1001, 'Alice');
    const b = await w.player(1002, 'Bobby');
    const c = await w.player(1003, 'Carol');
    give(w, a.userId, 'planks', 5);
    await w.req('POST', '/market/listings', { itemId: 'planks', qty: 5, pricePerUnit: 30 }, a.token);
    const id = w.one<{ id: number }>('SELECT id FROM market_listings').id;
    const [r1, r2] = await Promise.all([
      w.req('POST', `/market/listings/${id}/buy`, { qty: 5 }, b.token),
      w.req('POST', `/market/listings/${id}/buy`, { qty: 5 }, c.token),
    ]);
    expect([r1.status, r2.status].filter((s) => s === 200).length).toBe(1);
    expect(qtyOf(w, b.userId, 'planks') + qtyOf(w, c.userId, 'planks')).toBe(5);
    expect(w.ledgerSum()).toBe(0);
  });

  it('the same idempotency key never charges twice', async () => {
    const w = makeWorld();
    const a = await w.player(1001, 'Alice');
    const b = await w.player(1002, 'Bobby');
    give(w, a.userId, 'planks', 10);
    await w.req('POST', '/market/listings', { itemId: 'planks', qty: 10, pricePerUnit: 30 }, a.token);
    const id = w.one<{ id: number }>('SELECT id FROM market_listings').id;
    const h = { 'idempotency-key': 'k-12345678' };
    const r1 = await w.req('POST', `/market/listings/${id}/buy`, { qty: 1 }, b.token, h);
    const r2 = await w.req('POST', `/market/listings/${id}/buy`, { qty: 1 }, b.token, h);
    expect(r1.status).toBe(200);
    expect(r2.status).toBe(409);
    expect(qtyOf(w, b.userId, 'planks')).toBe(1);
  });
});

describe('direct trades', () => {
  it('swaps atomically only when both confirm the same revision', async () => {
    const w = makeWorld();
    const a = await w.player(1001, 'Alice');
    const b = await w.player(1002, 'Bobby');
    give(w, a.userId, 'planks', 5);
    give(w, b.userId, 'stone', 7);
    const t = await w.req('POST', '/trades', { toPlayer: b.publicId, items: [{ itemId: 'planks', qty: 5 }], pc: 100 }, a.token);
    expect(t.status).toBe(201);
    const id = t.body.trade.id;
    const u = await w.req('PUT', `/trades/${id}`, { items: [{ itemId: 'stone', qty: 7 }], pc: 0 }, b.token);
    expect(u.body.trade.revision).toBe(1);
    expect((await w.req('POST', `/trades/${id}/confirm`, { revision: 0 }, a.token)).status).toBe(409);
    const c1 = await w.req('POST', `/trades/${id}/confirm`, { revision: 1 }, a.token);
    expect(c1.body.trade.status).toBe('open');
    // B changes the offer -> A's confirmation resets
    const u2 = await w.req('PUT', `/trades/${id}`, { items: [{ itemId: 'stone', qty: 6 }], pc: 0 }, b.token);
    expect(u2.body.trade.from.confirmed).toBe(false);
    await w.req('POST', `/trades/${id}/confirm`, { revision: 2 }, b.token);
    const done = await w.req('POST', `/trades/${id}/confirm`, { revision: 2 }, a.token);
    expect(done.body.trade.status).toBe('completed');
    expect(qtyOf(w, b.userId, 'planks')).toBe(5);
    expect(qtyOf(w, a.userId, 'stone')).toBe(6);
    expect(qtyOf(w, b.userId, 'stone')).toBe(1);
    expect(bal(w, b.userId)).toBe(5100);
    expect(w.ledgerSum()).toBe(0);
  });

  it('fails as a whole if a side no longer has the items', async () => {
    const w = makeWorld();
    const a = await w.player(1001, 'Alice');
    const b = await w.player(1002, 'Bobby');
    give(w, a.userId, 'planks', 5);
    const t = await w.req('POST', '/trades', { toPlayer: b.publicId, items: [{ itemId: 'planks', qty: 5 }], pc: 0 }, a.token);
    const id = t.body.trade.id;
    await w.req('PUT', `/trades/${id}`, { items: [], pc: 50 }, b.token);
    await w.req('POST', `/trades/${id}/confirm`, { revision: 1 }, a.token);
    w.db.raw.prepare("UPDATE inventory SET qty = 0 WHERE owner_id = ? AND item_id = 'planks'").run(a.userId);
    const r = await w.req('POST', `/trades/${id}/confirm`, { revision: 1 }, b.token);
    expect(r.status).toBeGreaterThanOrEqual(400);
    expect(bal(w, b.userId)).toBe(5000);
    expect(bal(w, a.userId)).toBe(5000);
  });
});

describe('exchange', () => {
  it('matches a buy order against resting sells', async () => {
    const w = makeWorld();
    const a = await w.player(1001, 'Alice');
    const b = await w.player(1002, 'Bobby');
    give(w, a.userId, 'wood', 20);
    expect((await w.req('POST', '/exchange/orders', { itemId: 'wood', side: 'sell', price: 12, qty: 20 }, a.token)).status).toBe(201);
    const r = await w.req('POST', '/exchange/orders', { itemId: 'wood', side: 'buy', price: 14, qty: 25 }, b.token);
    expect(r.body).toEqual({ filled: 20, remaining: 5 });
    expect(qtyOf(w, b.userId, 'wood')).toBe(20);
    expect(bal(w, b.userId)).toBe(5000 - 240 - 70);
    const ob = await w.req('GET', '/exchange/wood', undefined, b.token);
    expect(ob.body.bids[0]).toMatchObject({ price: 14, qty: 5 });
    const mine = ob.body.mine[0].id;
    expect((await w.req('DELETE', `/exchange/orders/${mine}`, undefined, b.token)).status).toBe(200);
    expect(bal(w, b.userId)).toBe(5000 - 240);
    expect(w.ledgerSum()).toBe(0);
  });
});
