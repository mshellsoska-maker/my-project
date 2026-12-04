import { describe, expect, it } from 'vitest';
import { BUSINESS_PRICES, DEFAULT_CONFIG, ORG_HQ_TYPE } from '@parallel/shared';
import { makeWorld } from './helpers';

type W = ReturnType<typeof makeWorld>;
const logo = { shape: 0, color: 1, symbol: 2 };
const fund = (w: W, userId: number, amount: number) => {
  w.db.raw.prepare("UPDATE wallets SET balance = balance - ? WHERE owner_type = 'system' AND kind = 'mint'").run(amount);
  w.db.raw.prepare("UPDATE wallets SET balance = balance + ? WHERE owner_type = 'user' AND owner_id = ? AND kind = 'main'").run(amount, userId);
};
const setLevel = (w: W, userId: number) => w.db.raw.prepare('UPDATE player_profiles SET xp = 1000, level = 10 WHERE user_id = ?').run(userId);
const bal = (w: W, userId: number) => w.one<{ balance: number }>("SELECT balance FROM wallets WHERE owner_type = 'user' AND owner_id = ? AND kind = 'main'", userId).balance;

describe('organization headquarters', () => {
  it('founding puts up a new headquarters on the nearest free plot, paid with the fee', async () => {
    const w = makeWorld();
    const a = await w.player(1001, 'Alice');
    setLevel(w, a.userId);
    fund(w, a.userId, 10_000);
    const before = bal(w, a.userId);
    const free = w.one<{ n: number }>("SELECT COUNT(*) AS n FROM land_plots WHERE status = 'available'").n;
    const o = await w.req('POST', '/orgs', { name: 'Nova Build', type: 'construction', logo }, a.token);
    expect(o.status, JSON.stringify(o.body)).toBe(201);
    const hq = o.body.org.hq;
    expect(hq).toMatchObject({ type: ORG_HQ_TYPE });
    const b = w.one<{ type: string; owner_type: string; owner_id: number; name: string; status: string; plot_id: number }>('SELECT * FROM buildings WHERE id = ?', hq.buildingId);
    expect(b).toMatchObject({ type: ORG_HQ_TYPE, owner_type: 'org', owner_id: o.body.org.id, name: 'Nova Build', status: 'active' });
    const plot = w.one<{ owner_type: string; owner_id: number; price: number }>('SELECT * FROM land_plots WHERE id = ?', b.plot_id);
    expect(plot).toMatchObject({ owner_type: 'org', owner_id: o.body.org.id });
    expect(bal(w, a.userId)).toBe(before - DEFAULT_CONFIG.orgFoundFee - plot.price);
    expect(w.one<{ n: number }>("SELECT COUNT(*) AS n FROM land_plots WHERE status = 'available'").n).toBe(free - 1);
    // the world shows it as headquarters
    const card = await w.req('GET', `/world/buildings/${hq.buildingId}`, undefined, a.token);
    expect(card.body.building?.hq ?? card.body.hq).toBe(true);
    // members are staff inside: the ticket opens staff rooms
    const t = await w.req('POST', '/rt/ticket', { buildingId: hq.buildingId }, a.token);
    expect(t.status, JSON.stringify(t.body)).toBe(200);
    expect(w.ledgerSum()).toBe(0);
  });

  it('a player can buy a building first and found the organization in it', async () => {
    const w = makeWorld();
    const a = await w.player(1001, 'Alice');
    const b = await w.player(1002, 'Bobby');
    setLevel(w, a.userId);
    setLevel(w, b.userId);
    fund(w, a.userId, 30_000);
    const cafe = w.one<{ id: number }>("SELECT id FROM buildings WHERE type = 'cafe' ORDER BY id LIMIT 1");
    // not yours yet
    expect((await w.req('POST', '/orgs', { name: 'Cafe Co', type: 'company', logo, hq: { kind: 'building', buildingId: cafe.id } }, a.token)).body.error.code).toBe('not_owner');
    expect((await w.req('POST', `/buildings/${cafe.id}/buy`, {}, a.token)).status).toBe(200);
    const free = w.one<{ n: number }>("SELECT COUNT(*) AS n FROM land_plots WHERE status = 'available'").n;
    const before = bal(w, a.userId);
    const o = await w.req('POST', '/orgs', { name: 'Cafe Co', type: 'company', logo, hq: { kind: 'building', buildingId: cafe.id } }, a.token);
    expect(o.status, JSON.stringify(o.body)).toBe(201);
    expect(o.body.org.hq.buildingId).toBe(cafe.id);
    expect(bal(w, a.userId)).toBe(before - DEFAULT_CONFIG.orgFoundFee); // no plot to pay for
    expect(w.one<{ n: number }>("SELECT COUNT(*) AS n FROM land_plots WHERE status = 'available'").n).toBe(free);
    expect(w.one('SELECT owner_type, owner_id, name FROM buildings WHERE id = ?', cafe.id)).toMatchObject({ owner_type: 'org', owner_id: o.body.org.id, name: 'Cafe Co' });
    // homes and civic buildings cannot be headquarters; one building, one organization
    const house = w.one<{ id: number }>("SELECT id FROM buildings WHERE type = 'job_center' LIMIT 1");
    fund(w, b.userId, 10_000);
    expect((await w.req('POST', '/orgs', { name: 'Job Co', type: 'company', logo, hq: { kind: 'building', buildingId: house.id } }, b.token)).body.error.code).toBe('not_owner');
    expect((await w.req('POST', '/orgs', { name: 'Steal Co', type: 'company', logo, hq: { kind: 'building', buildingId: cafe.id } }, b.token)).body.error.code).toBe('not_owner');
    // dissolving returns the building to the founder, who can found again in it
    expect((await w.req('POST', `/orgs/${o.body.org.id}/dissolve`, {}, a.token)).status).toBe(200);
    expect(w.one('SELECT owner_type, owner_id FROM buildings WHERE id = ?', cafe.id)).toMatchObject({ owner_type: 'user', owner_id: a.userId });
    const again = await w.req('POST', '/orgs', { name: 'Cafe Two', type: 'company', logo, hq: { kind: 'building', buildingId: cafe.id } }, a.token);
    expect(again.status, JSON.stringify(again.body)).toBe(201);
    expect(BUSINESS_PRICES.cafe).toBeGreaterThan(0);
    expect(w.ledgerSum()).toBe(0);
  });

  it('an organization without headquarters can get one from its funds', async () => {
    const w = makeWorld();
    const a = await w.player(1001, 'Alice');
    setLevel(w, a.userId);
    fund(w, a.userId, 10_000);
    const o = await w.req('POST', '/orgs', { name: 'Old Org', type: 'company', logo }, a.token);
    const id = o.body.org.id;
    // simulate an organization from before headquarters existed
    w.db.raw.prepare('UPDATE organizations SET hq_building_id = NULL WHERE id = ?').run(id);
    expect((await w.req('POST', `/orgs/${id}/hq`, { kind: 'new' }, a.token)).body.error.code).toBe('insufficient_funds');
    expect((await w.req('POST', `/orgs/${id}/deposit`, { amount: 3000 }, a.token)).status).toBeLessThan(300);
    const r = await w.req('POST', `/orgs/${id}/hq`, { kind: 'new' }, a.token);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.org.hq.type).toBe(ORG_HQ_TYPE);
    expect((await w.req('POST', `/orgs/${id}/hq`, { kind: 'new' }, a.token)).body.error.code).toBe('invalid_state');
    expect(w.ledgerSum()).toBe(0);
  });
});

describe('headquarters options', () => {
  it('lists the plot a new building would take and the owned buildings that qualify', async () => {
    const w = makeWorld();
    const a = await w.player(1001, 'Alice');
    fund(w, a.userId, 30_000);
    const cafe = w.one<{ id: number }>("SELECT id FROM buildings WHERE type = 'cafe' ORDER BY id LIMIT 1");
    await w.req('POST', `/buildings/${cafe.id}/buy`, {}, a.token);
    const r = await w.req('GET', '/orgs/hq-options', undefined, a.token);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.fee).toBe(DEFAULT_CONFIG.orgFoundFee);
    expect(r.body.newPlot.price).toBeGreaterThan(0);
    expect(r.body.buildings.map((b: { id: number }) => b.id)).toEqual([cafe.id]);
  });
});
