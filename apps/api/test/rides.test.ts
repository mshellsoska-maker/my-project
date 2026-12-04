import { describe, expect, it } from 'vitest';
import { RIDES_PER_DAY, getBuilding } from '@parallel/shared';
import { makeWorld } from './helpers';

describe('rides at the amusement park', () => {
  it('a player at the ferris wheel pays the city, gets a little energy, and the daily limit holds', async () => {
    const w = makeWorld();
    const a = await w.player(2001, 'Rider');
    const wheel = w.one<{ id: number }>("SELECT id FROM buildings WHERE type = 'ferris_wheel'");
    const cafe = w.one<{ id: number }>("SELECT id FROM buildings WHERE type = 'cafe' LIMIT 1");
    const price = getBuilding('ferris_wheel')!.ride!.price;
    const bal = () => w.one<{ balance: number }>("SELECT balance FROM wallets WHERE owner_type = 'user' AND owner_id = ? AND kind = 'main'", a.userId).balance;
    const city = () => w.one<{ balance: number }>("SELECT balance FROM wallets WHERE owner_type = 'city' AND owner_id = 1 AND kind = 'main'").balance;

    // must stand at the ride; a cafe is not a ride
    expect((await w.req('POST', `/rides/${wheel.id}`, {}, a.token)).body.error.code).toBe('not_at_location');
    await w.req('POST', '/travel', { buildingId: cafe.id, mode: 'walk' }, a.token);
    expect((await w.req('POST', `/rides/${cafe.id}`, {}, a.token)).body.error.code).toBe('bad_request');
    expect((await w.req('POST', '/travel', { buildingId: wheel.id, mode: 'walk' }, a.token)).status).toBe(200);

    w.db.raw.prepare('UPDATE player_profiles SET energy = 50, energy_updated_at = ? WHERE user_id = ?').run(w.clock.now, a.userId);
    const b0 = bal();
    const c0 = city();
    const r = await w.req('POST', `/rides/${wheel.id}`, {}, a.token);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body).toMatchObject({ price, gained: getBuilding('ferris_wheel')!.ride!.energy, ridesLeft: RIDES_PER_DAY - 1 });
    expect(bal()).toBe(b0 - price);
    expect(city()).toBe(c0 + price);
    expect(w.lastQueries).toBeLessThanOrEqual(45);

    for (let i = 1; i < RIDES_PER_DAY; i++) expect((await w.req('POST', `/rides/${wheel.id}`, {}, a.token)).status).toBe(200);
    expect((await w.req('POST', `/rides/${wheel.id}`, {}, a.token)).body.error.code).toBe('limit_reached');
    expect(w.ledgerSum()).toBe(0);
  });
});
