import { describe, expect, it } from 'vitest';
import { periodFor } from '@parallel/shared';
import { xpForLevel } from '@parallel/economy';
import { makeWorld } from './helpers';
import { GRANT_MATERIALS } from '../src/routes/admin';

describe('owner grants', () => {
  it('grants PC (ledger stays balanced), items, level and energy; audited, tainted, idempotent', async () => {
    const w = makeWorld();
    const owner = await w.player(999, 'Owner');
    const p = await w.player(100, 'Alice');
    const adm = (await w.req('POST', '/auth/admin/dev', { telegramId: 999 })).body.token as string;
    expect((await w.req('GET', '/admin/me', undefined, adm)).body.publicId).toBe(owner.publicId);
    const before = w.one<{ balance: number }>("SELECT balance FROM wallets WHERE owner_type = 'user' AND owner_id = ? AND kind = 'main'", p.userId).balance;
    w.one('UPDATE player_profiles SET energy = 3 WHERE user_id = ?', p.userId);
    const body = { pc: 5000, items: [{ id: 'bread', qty: 4 }], allMaterials: 7, level: 10, energy: 'full', reason: 'test grant' };
    const r = await w.req('POST', `/admin/players/${p.publicId}/grant`, body, adm, { 'idempotency-key': 'grant-key-0001' });
    expect(r.status).toBe(200);
    expect(w.lastQueries).toBeLessThanOrEqual(45);
    expect(w.ledgerSum()).toBe(0);
    const prof = w.one<{ balance: number; xp: number; level: number; energy: number; tainted_period: string }>(
      "SELECT w.balance, p.xp, p.level, p.energy, p.tainted_period FROM player_profiles p JOIN wallets w ON w.owner_type = 'user' AND w.owner_id = p.user_id AND w.kind = 'main' WHERE p.user_id = ?",
      p.userId,
    );
    expect(prof.balance).toBe(before + 5000);
    expect(prof.level).toBeGreaterThanOrEqual(10);
    expect(prof.xp).toBeGreaterThanOrEqual(xpForLevel(10));
    expect(prof.energy).toBeGreaterThan(3);
    expect(prof.tainted_period).toBe(periodFor(w.clock.now).id);
    expect(w.one<{ qty: number }>("SELECT qty FROM inventory WHERE owner_type = 'user' AND owner_id = ? AND item_id = 'bread'", p.userId).qty).toBeGreaterThanOrEqual(4);
    for (const id of GRANT_MATERIALS) expect(w.one<{ qty: number }>("SELECT qty FROM inventory WHERE owner_type = 'user' AND owner_id = ? AND item_id = ?", p.userId, id).qty).toBeGreaterThanOrEqual(7);
    expect(w.one<{ n: number }>("SELECT COUNT(*) AS n FROM audit_logs WHERE action = 'economy.grant'").n).toBe(1);
    expect(w.one<{ n: number }>("SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND kind = 'admin_grant'", p.userId).n).toBe(1);

    // Same request again: refused, nothing granted twice.
    const again = await w.req('POST', `/admin/players/${p.publicId}/grant`, body, adm, { 'idempotency-key': 'grant-key-0001' });
    expect(again.status).toBe(409);
    expect(w.one<{ balance: number }>("SELECT balance FROM wallets WHERE owner_type = 'user' AND owner_id = ? AND kind = 'main'", p.userId).balance).toBe(before + 5000);

    // Self-grant for testing works the same way.
    expect((await w.req('POST', `/admin/players/${owner.publicId}/grant`, { pc: 100_000, reason: 'self test' }, adm)).status).toBe(200);
    expect(w.ledgerSum()).toBe(0);
  });

  it('refuses non-owners, players and bad input', async () => {
    const w = makeWorld();
    await w.player(999, 'Owner');
    const p = await w.player(100, 'Alice');
    const eco = await w.player(200, 'Eco');
    w.one("INSERT INTO admin_roles (user_id, role, created_at) VALUES (?, 'economy', 0)", eco.userId);
    const ecoAdm = (await w.req('POST', '/auth/admin/dev', { telegramId: 200 })).body.token as string;
    expect((await w.req('POST', `/admin/players/${p.publicId}/grant`, { pc: 10, reason: 'nope' }, ecoAdm)).status).toBe(403);
    expect((await w.req('POST', `/admin/players/${p.publicId}/grant`, { pc: 10, reason: 'nope' }, p.token)).status).toBe(401);
    const adm = (await w.req('POST', '/auth/admin/dev', { telegramId: 999 })).body.token as string;
    expect((await w.req('POST', `/admin/players/${p.publicId}/grant`, { reason: 'nothing' }, adm)).status).toBe(400);
    expect((await w.req('POST', `/admin/players/${p.publicId}/grant`, { items: [{ id: 'no_such', qty: 1 }], reason: 'bad item' }, adm)).status).toBe(400);
    expect((await w.req('POST', `/admin/players/${p.publicId}/grant`, { pc: 10 }, adm)).status).toBe(400);
    expect(w.ledgerSum()).toBe(0);
  });
});
