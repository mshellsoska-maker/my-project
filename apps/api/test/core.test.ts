import { describe, expect, it } from 'vitest';
import { DEFAULT_APPEARANCE } from '@parallel/shared';
import { makeWorld } from './helpers';
import { invalidateSettings } from '../src/lib/context';

describe('auth & character', () => {
  it('rejects unauthenticated and creates a character with starting grant', async () => {
    const w = makeWorld();
    expect((await w.req('GET', '/me')).status).toBe(401);
    const s = await w.login(1001, 'Alice');
    const me0 = await w.req('GET', '/me', undefined, s.token);
    expect(me0.status).toBe(200);
    expect(me0.body.character ?? null).toBeNull();
    const r = await w.req('POST', '/characters', { name: 'Alice', language: 'en', appearance: DEFAULT_APPEARANCE }, s.token);
    expect([200, 201]).toContain(r.status);
    const me = await w.req('GET', '/me', undefined, s.token);
    expect(me.body.wallet.balance).toBe(5000);
    // second creation is refused
    expect((await w.req('POST', '/characters', { name: 'Alice2', language: 'en', appearance: DEFAULT_APPEARANCE }, s.token)).status).toBeGreaterThanOrEqual(400);
    // name uniqueness (case-insensitive)
    const s2 = await w.login(1002, 'Bob');
    expect((await w.req('POST', '/characters', { name: 'alice', language: 'en', appearance: DEFAULT_APPEARANCE }, s2.token)).status).toBe(409);
    expect(w.ledgerSum()).toBe(0);
  });

  it('never accepts a forged token and dev auth is impossible in production', async () => {
    const w = makeWorld();
    const s = await w.login(1001);
    const forged = s.token.slice(0, -2) + (s.token.endsWith('aa') ? 'bb' : 'aa');
    expect((await w.req('GET', '/me', undefined, forged)).status).toBe(401);
    w.env.ENVIRONMENT = 'production';
    expect((await w.req('POST', '/auth/dev', { telegramId: 5 })).status).toBe(403);
  });

  it('logout-all revokes existing tokens', async () => {
    const w = makeWorld();
    const s = await w.login(1001);
    expect((await w.req('POST', '/auth/logout-all', {}, s.token)).status).toBe(200);
    expect((await w.req('GET', '/me', undefined, s.token)).status).toBe(401);
  });
});

describe('world', () => {
  it('serves meta, chunks with ETag and building details', async () => {
    const w = makeWorld();
    const a = await w.player(1001, 'Alice');
    const meta = await w.req('GET', '/world/meta', undefined, a.token);
    expect(meta.status).toBe(200);
    const ch = await w.req('GET', '/world/chunks?keys=0:0,1:0', undefined, a.token);
    expect(ch.status).toBe(200);
    expect(ch.body.chunks.length).toBe(2);
    expect(ch.body.chunks[0].buildings.length).toBeGreaterThan(0);
    const b = ch.body.chunks[0].buildings[0];
    expect((await w.req('GET', `/world/buildings/${b.id}`, undefined, a.token)).status).toBe(200);
  });
});

describe('travel, jobs, shops', () => {
  it('walks when the owner turns teleport travel off', async () => {
    const w = makeWorld();
    w.db.raw.prepare("INSERT INTO game_config (key, value, updated_at) VALUES ('teleportTravel', '0', 0)").run();
    invalidateSettings();
    const a = await w.player(1001, 'Alice');
    expect((await w.req('GET', '/me', undefined, a.token)).body.teleport).toBe(false);
    const jc = w.one<{ id: number }>("SELECT id FROM buildings WHERE type = 'job_center'");
    const t = await w.req('POST', '/travel', { buildingId: jc.id, mode: 'walk' }, a.token);
    expect(t.status).toBe(200);
    expect(t.body.trip.arriveAt).toBeGreaterThan(w.clock.now);
    // cannot act while traveling
    const early = await w.req('POST', '/jobs/profession', { profession: 'courier' }, a.token);
    expect(early.body.error.code).toBe('not_at_location');
    w.clock.now = t.body.trip.arriveAt + 1;
    expect((await w.req('POST', '/jobs/profession', { profession: 'courier' }, a.token)).status).toBe(200);
  });

  it('teleports to the job center, works a shift, buys food', async () => {
    const w = makeWorld();
    const a = await w.player(1001, 'Alice');
    expect((await w.req('GET', '/me', undefined, a.token)).body.teleport).toBe(true);
    const jc = w.one<{ id: number }>("SELECT id FROM buildings WHERE type = 'job_center'");
    const t = await w.req('POST', '/travel', { buildingId: jc.id, mode: 'walk' }, a.token);
    expect(t.status).toBe(200);
    // teleport: no trip, the player is there at once and nothing is charged
    expect(t.body.trip).toBeNull();
    expect(t.body.fare).toBe(0);
    expect(t.body.teleport).toMatchObject({ buildingId: jc.id, at: w.clock.now });
    const pos = w.one<{ pos_x: number; pos_y: number; location_building_id: number }>('SELECT pos_x, pos_y, location_building_id FROM player_profiles WHERE user_id = ?', a.userId);
    expect([pos.pos_x, pos.pos_y]).toEqual(t.body.teleport.to);
    expect(pos.location_building_id).toBe(jc.id);
    expect((await w.req('POST', '/travel', { buildingId: jc.id, mode: 'walk' }, a.token)).body.error.code).toBe('bad_request');
    const prof = await w.req('POST', '/jobs/profession', { profession: 'courier' }, a.token);
    expect(prof.status).toBe(200);
    const jobs = await w.req('GET', '/jobs', undefined, a.token);
    expect(jobs.status).toBe(200);
    const workplace = w.one<{ id: number }>("SELECT id FROM buildings WHERE type IN ('warehouse','job_center') ORDER BY type = 'warehouse' DESC LIMIT 1");
    if (workplace.id !== jc.id) expect((await w.req('POST', '/travel', { buildingId: workplace.id, mode: 'walk' }, a.token)).body.teleport.buildingId).toBe(workplace.id);
    const st = await w.req('POST', '/jobs/shift/start', { buildingId: workplace.id }, a.token);
    expect(st.status).toBe(201);
    // completing too early is refused
    const early2 = await w.req('POST', '/jobs/shift/complete', { shiftId: st.body.shift.shiftId, answer: [] }, a.token);
    expect(early2.body.error?.code, JSON.stringify(early2.body)).toBe('invalid_state');
    w.advance(25_000);
    const done = await w.req('POST', '/jobs/shift/complete', { shiftId: st.body.shift.shiftId, answer: [0, 1, 2, 3] }, a.token);
    expect(done.status).toBe(200);
    expect(done.body.pay).toBeGreaterThan(0);
    // second completion is refused
    expect((await w.req('POST', '/jobs/shift/complete', { shiftId: st.body.shift.shiftId, answer: [] }, a.token)).status).toBeGreaterThanOrEqual(400);
    expect(w.ledgerSum()).toBe(0);
  });
});
