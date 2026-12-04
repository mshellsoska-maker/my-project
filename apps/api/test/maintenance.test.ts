import { describe, expect, it } from 'vitest';
import { makeWorld } from './helpers';

describe('maintenance mode', () => {
  it('closes the game for players, keeps it open for staff (role checked on the server)', async () => {
    const w = makeWorld();
    const owner = await w.player(999, 'Owner');
    const p = await w.player(100, 'Alice');
    const adm = (await w.req('POST', '/auth/admin/dev', { telegramId: 999 })).body.token as string;
    expect((await w.req('PUT', '/admin/flags/maintenance', { enabled: true }, adm)).status).toBe(200);
    w.advance(120_000); // past any settings cache

    const r = await w.req('GET', '/me', undefined, p.token);
    expect(r.status).toBe(503);
    expect(r.body.error.code).toBe('maintenance');
    // health and login still answer
    expect((await w.req('GET', '/health')).status).toBe(200);
    // the owner can still play from the game itself
    expect((await w.req('GET', '/me', undefined, owner.token)).status).toBe(200);

    expect((await w.req('PUT', '/admin/flags/maintenance', { enabled: false }, adm)).status).toBe(200);
    w.advance(120_000);
    expect((await w.req('GET', '/me', undefined, p.token)).status).toBe(200);
  });
});
