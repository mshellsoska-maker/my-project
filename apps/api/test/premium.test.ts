import { afterEach, describe, expect, it } from 'vitest';
import { BOOST_PCT, FOUNDER_CAPITAL, FOUNDER_ITEMS, PREMIUM_PRODUCTS, VIP_PERKS, getBuilding, getProfession, perksFor, withBonus, withTimeCut } from '@parallel/shared';
import { professionLevel, shiftPay } from '@parallel/economy';
import { makeWorld } from './helpers';
import { invalidateSettings } from '../src/lib/context';
import { setTgFetch } from '../src/lib/telegram';

type W = ReturnType<typeof makeWorld>;
const H = 3600_000;

/** Owner switched the store on (and optionally changed config); Telegram is faked. */
function openStore(w: W, cfg: Record<string, unknown> = {}) {
  w.db.raw.prepare("INSERT INTO feature_flags (key, enabled, updated_at) VALUES ('monetization', 1, 0)").run();
  for (const [k, v] of Object.entries(cfg)) w.db.raw.prepare('INSERT INTO game_config (key, value, updated_at) VALUES (?, ?, 0)').run(k, JSON.stringify(v));
  invalidateSettings();
  setTgFetch(async (url) => new Response(JSON.stringify({ ok: true, result: url.endsWith('createInvoiceLink') ? 'https://t.me/$invoice' : true })));
}

/** Opens an invoice and completes it the way Telegram's successful_payment would (dev-only endpoint). */
async function buy(w: W, token: string, productId: string): Promise<string> {
  const o = await w.req('POST', '/premium/orders', { productId }, token);
  expect(o.status, JSON.stringify(o.body)).toBe(201);
  const done = await w.req('POST', `/premium/orders/${o.body.orderId}/dev-complete`, {}, token);
  expect(done.body.result, JSON.stringify(done.body)).toBe('fulfilled');
  return o.body.orderId;
}

const give = (w: W, userId: number, itemId: string, qty: number) =>
  w.db.raw.prepare("INSERT INTO inventory (owner_type, owner_id, item_id, qty, provenance, updated_at) VALUES ('user', ?, ?, ?, 'earned', 0) ON CONFLICT (owner_type, owner_id, item_id) DO UPDATE SET qty = qty + excluded.qty").run(userId, itemId, qty);
const fund = (w: W, userId: number, amount: number) => {
  w.db.raw.prepare("UPDATE wallets SET balance = balance - ? WHERE owner_type = 'system' AND kind = 'mint'").run(amount);
  w.db.raw.prepare("UPDATE wallets SET balance = balance + ? WHERE owner_type = 'user' AND owner_id = ? AND kind = 'main'").run(amount, userId);
};
const qty = (w: W, userId: number, itemId: string) => w.all<{ qty: number }>("SELECT qty FROM inventory WHERE owner_type = 'user' AND owner_id = ? AND item_id = ?", userId, itemId)[0]?.qty ?? 0;

afterEach(() => setTgFetch((u, i) => fetch(u, i)));

describe('paid perks', () => {
  it('adds up VIP and boost bonuses, ignores expired ones and caps time cuts', () => {
    const now = 1_000_000;
    expect(perksFor(null, {}, now)).toMatchObject({ vip: false, xpPct: 0, payPct: 0, buildPct: 0, energyMaxBonus: 0, outfitSlots: 4, listingsBonus: 0 });
    expect(perksFor(now + 1, { xp: now - 1 }, now)).toMatchObject({ vip: true, boosts: {}, xpPct: VIP_PERKS.xpPct, payPct: VIP_PERKS.payPct, energyMaxBonus: VIP_PERKS.energyMaxBonus, outfitSlots: VIP_PERKS.outfitSlots });
    const all = perksFor(now + 1, { xp: now + H, pay: now + H, build: now + H }, now);
    expect(all.xpPct).toBe(VIP_PERKS.xpPct + BOOST_PCT.xp);
    expect(all.payPct).toBe(VIP_PERKS.payPct + BOOST_PCT.pay);
    expect(all.buildPct).toBeLessThanOrEqual(75);
    expect(withBonus(101, 50)).toBe(151);
    expect(withBonus(101, 0)).toBe(101);
    expect(withTimeCut(1000, 90)).toBe(250); // never more than 75% off
  });

  it('sells exactly the catalog products (the migration matches the catalog)', () => {
    const w = makeWorld();
    const rows = w.all<{ id: string; category: string; price_stars: number; contents: string; limits: string }>('SELECT * FROM shop_products WHERE active = 1 ORDER BY sort');
    expect(rows.map((r) => r.id)).toEqual([...PREMIUM_PRODUCTS].sort((a, b) => a.sort - b.sort).map((p) => p.id));
    for (const p of PREMIUM_PRODUCTS) {
      const r = rows.find((x) => x.id === p.id)!;
      expect({ category: r.category, stars: r.price_stars, contents: JSON.parse(r.contents), perUser: JSON.parse(r.limits).perUser }, p.id).toEqual({ category: p.category, stars: p.stars, contents: p.contents, perUser: p.perUser });
    }
  });
});

describe('premium purchases', () => {
  it('a pay boost raises shift pay, stacks, and a refund takes the bought hours back', async () => {
    const w = makeWorld();
    openStore(w);
    const a = await w.player(1001, 'Alice');
    const t0 = w.clock.now;
    const first = await buy(w, a.token, 'boost_pay_24h');
    expect((await w.req('GET', '/me', undefined, a.token)).body.profile.boosts).toEqual({ pay: t0 + 24 * H });
    await buy(w, a.token, 'boost_pay_24h');
    expect((await w.req('GET', '/me', undefined, a.token)).body.profile.boosts.pay).toBe(t0 + 48 * H);

    // work a shift: pay = base formula + 50%
    const jc = w.one<{ id: number }>("SELECT id FROM buildings WHERE type = 'job_center'");
    await w.req('POST', '/travel', { buildingId: jc.id, mode: 'walk' }, a.token);
    expect((await w.req('POST', '/jobs/profession', { profession: 'courier' }, a.token)).status).toBe(200);
    const workplace = w.one<{ id: number }>("SELECT id FROM buildings WHERE type IN ('warehouse','job_center') ORDER BY type = 'warehouse' DESC LIMIT 1");
    if (workplace.id !== jc.id) await w.req('POST', '/travel', { buildingId: workplace.id, mode: 'walk' }, a.token);
    const st = await w.req('POST', '/jobs/shift/start', { buildingId: workplace.id }, a.token);
    expect(st.status, JSON.stringify(st.body)).toBe(201);
    w.advance(25_000);
    const done = await w.req('POST', '/jobs/shift/complete', { shiftId: st.body.shift.shiftId, answer: [0, 1, 2, 3] }, a.token);
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    const base = shiftPay(getProfession('courier')!.basePay, professionLevel(0), done.body.score);
    expect(done.body.pay).toBe(withBonus(base, BOOST_PCT.pay));
    expect(done.body.pay).toBeGreaterThan(base);

    // refund of the first order: the boost loses exactly 24 hours, the purchase is audited
    const adm = await w.req('POST', '/auth/admin/dev', { telegramId: 999 });
    const pay = w.one<{ id: number }>('SELECT id FROM payments WHERE order_id = ?', first);
    const r = await w.req('POST', `/admin/payments/${pay.id}/refund`, { reason: 'requested by player' }, adm.body.token);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect((await w.req('GET', '/me', undefined, a.token)).body.profile.boosts.pay).toBe(t0 + 24 * H);
    expect(w.one<{ status: string }>('SELECT status FROM shop_orders WHERE id = ?', first).status).toBe('refunded');
    expect(w.ledgerSum()).toBe(0);
  });

  it('VIP raises max energy; an energy cell refills it and is not tradable', async () => {
    const w = makeWorld();
    openStore(w);
    const a = await w.player(1001, 'Alice');
    const b = await w.player(1002, 'Bobby');
    const base = (await w.req('GET', '/me', undefined, a.token)).body.profile.energyMax;
    w.db.raw.prepare('UPDATE player_profiles SET energy = 5, energy_updated_at = ? WHERE user_id = ?').run(w.clock.now, a.userId);
    expect((await w.req('POST', '/inventory/use', { itemId: 'energy_cell' }, a.token)).body.error.code).toBe('insufficient_items');
    await buy(w, a.token, 'energy_pack');
    expect(qty(w, a.userId, 'energy_cell')).toBe(5);
    const used = await w.req('POST', '/inventory/use', { itemId: 'energy_cell' }, a.token);
    expect(used.body, JSON.stringify(used.body)).toMatchObject({ energy: base, gained: base - 5 });
    expect(qty(w, a.userId, 'energy_cell')).toBe(4);
    expect((await w.req('POST', '/inventory/use', { itemId: 'energy_cell' }, a.token)).body.error.code).toBe('invalid_state'); // already full
    expect((await w.req('POST', '/inventory/gift', { toPlayer: b.publicId, itemId: 'energy_cell', qty: 1 }, a.token)).body.error.code).toBe('bad_request');

    await buy(w, a.token, 'vip_30');
    const me = await w.req('GET', '/me', undefined, a.token);
    expect(me.body.profile.vipUntil).toBe(w.clock.now + 30 * 86400_000);
    expect(me.body.profile.energyMax).toBe(base + VIP_PERKS.energyMaxBonus);
    w.db.raw.prepare('UPDATE player_profiles SET energy = 0, energy_updated_at = ? WHERE user_id = ?').run(w.clock.now, a.userId);
    expect((await w.req('POST', '/inventory/use', { itemId: 'energy_cell' }, a.token)).body.energy).toBe(base + VIP_PERKS.energyMaxBonus);
    // any purchase takes the buyer off this month's F2P board
    expect(w.one<{ tainted_period: string }>('SELECT tainted_period FROM player_profiles WHERE user_id = ?', a.userId).tainted_period).toBe('2026-12');
  });

  it('a build boost shortens construction and production; speed-up tokens finish them', async () => {
    const w = makeWorld();
    openStore(w);
    const a = await w.player(1001, 'Alice');
    const b = await w.player(1002, 'Bobby');
    await buy(w, a.token, 'boost_build_24h');

    // construction: the project is created with a shorter build time
    const plot = w.one<{ id: number }>("SELECT id FROM land_plots WHERE status = 'available' ORDER BY price LIMIT 1");
    expect((await w.req('POST', `/plots/${plot.id}/buy`, {}, a.token)).status).toBe(200);
    const st = await w.req('POST', '/construction', { plotId: plot.id, buildingType: 'house', variant: 1 }, a.token);
    expect(st.status, JSON.stringify(st.body)).toBe(201);
    const pr = w.one<{ id: number; build_seconds: number }>('SELECT id, build_seconds FROM construction_projects ORDER BY id DESC LIMIT 1');
    expect(pr.build_seconds).toBe(Math.max(10, Math.round(withTimeCut(getBuilding('house')!.buildSeconds * 1000, BOOST_PCT.build) / 1000)));
    const need = (await w.req('GET', `/projects/${pr.id}`, undefined, a.token)).body.project.requirements as { resource: string; required: number }[];
    fund(w, a.userId, 50_000);
    for (const r of need) if (r.resource !== 'pc') give(w, a.userId, r.resource, r.required);
    const pcNeed = need.find((r) => r.resource === 'pc')?.required ?? 0;
    const c1 = await w.req('POST', `/projects/${pr.id}/contribute`, { ...(pcNeed ? { pc: pcNeed } : {}), items: need.filter((r) => r.resource !== 'pc').map((r) => ({ itemId: r.resource, qty: r.required })) }, a.token);
    expect(c1.status, JSON.stringify(c1.body)).toBe(200);
    expect(w.one<{ status: string }>('SELECT status FROM construction_projects WHERE id = ?', pr.id).status).toBe('building');

    // anyone may spend a token on it; without one it is refused
    expect((await w.req('POST', `/projects/${pr.id}/speedup`, {}, b.token)).body.error.code).toBe('insufficient_items');
    await buy(w, a.token, 'speedup_pack');
    const sp = await w.req('POST', `/projects/${pr.id}/speedup`, {}, a.token);
    expect(sp.status, JSON.stringify(sp.body)).toBe(200);
    expect(sp.body.completeAt).toBe(w.clock.now); // the house takes far less than an hour
    expect(w.one<{ status: string }>('SELECT status FROM construction_projects WHERE id = ?', pr.id).status).toBe('completed');
    expect(qty(w, a.userId, 'token_speedup')).toBe(4);
    expect((await w.req('POST', `/projects/${pr.id}/speedup`, {}, a.token)).body.error.code).toBe('invalid_state');

    // production: a lumber camp of Alice's runs 50% faster and a token finishes it
    const camp = w.one<{ id: number }>("SELECT id FROM buildings WHERE type = 'warehouse' ORDER BY id LIMIT 1").id;
    w.db.raw.prepare("UPDATE buildings SET type = 'lumber_camp', owner_type = 'user', owner_id = ? WHERE id = ?").run(a.userId, camp);
    const prod = await w.req('POST', `/buildings/${camp}/production`, { recipeId: 'cut_wood', cycles: 5 }, a.token);
    expect(prod.status, JSON.stringify(prod.body)).toBe(201);
    expect(prod.body.completeAt).toBe(w.clock.now + withTimeCut(5 * 120_000, BOOST_PCT.build));
    expect((await w.req('POST', `/buildings/${camp}/production/speedup`, {}, b.token)).body.error.code).toBe('not_owner');
    const ps = await w.req('POST', `/buildings/${camp}/production/speedup`, {}, a.token);
    expect(ps.body.completeAt).toBe(w.clock.now);
    const col = await w.req('POST', `/buildings/${camp}/production/collect`, {}, a.token);
    expect(col.status, JSON.stringify(col.body)).toBe(200);
    expect(qty(w, a.userId, 'token_speedup')).toBe(3);
    expect(w.ledgerSum()).toBe(0);
  });

  it('the founder pack founds an organization without fee or level, with starting capital', async () => {
    const w = makeWorld();
    openStore(w);
    const a = await w.player(1001, 'Alice');
    const logo = { shape: 0, color: 1, symbol: 2 };
    expect((await w.req('POST', '/orgs', { name: 'Early Bird', type: 'company', logo }, a.token)).body.error.code).toBe('level_too_low');
    await buy(w, a.token, 'founder_pack');
    const me = (await w.req('GET', '/me', undefined, a.token)).body.profile;
    expect(me.founderCredits).toBe(1);
    expect(me.vipUntil).toBe(w.clock.now + 7 * 86400_000);
    const wallet0 = w.one<{ balance: number }>("SELECT balance FROM wallets WHERE owner_type = 'user' AND owner_id = ?", a.userId).balance;
    const o = await w.req('POST', '/orgs', { name: 'Early Bird', type: 'company', logo }, a.token);
    expect(o.status, JSON.stringify(o.body)).toBe(201);
    const orgId = o.body.org.id;
    expect(w.one<{ balance: number }>("SELECT balance FROM wallets WHERE owner_type = 'user' AND owner_id = ?", a.userId).balance).toBe(wallet0); // no fee
    expect(w.one<{ balance: number }>("SELECT balance FROM wallets WHERE owner_type = 'org' AND owner_id = ?", orgId).balance).toBe(FOUNDER_CAPITAL);
    for (const [item, n] of Object.entries(FOUNDER_ITEMS)) expect(w.one<{ qty: number }>("SELECT qty FROM inventory WHERE owner_type = 'org' AND owner_id = ? AND item_id = ?", orgId, item).qty).toBe(n);
    expect(w.one<{ provenance: string }>("SELECT provenance FROM ledger_transactions WHERE type = 'founder_capital'").provenance).toBe('purchased');
    expect((await w.req('GET', '/me', undefined, a.token)).body.profile.founderCredits).toBe(0);
    expect(w.ledgerSum()).toBe(0);
  });

  it('limits spending per day and founder packs per player', async () => {
    const w = makeWorld();
    openStore(w, { starsDailyCap: 1599 });
    w.advance(10 * 60_000); // the per-minute rate limiter is process-wide; start in a fresh minute
    const a = await w.player(1001, 'Alice');
    await buy(w, a.token, 'founder_pack'); // 750
    await buy(w, a.token, 'founder_pack'); // 1500
    // 1500 + 750 > 1599: refused until the day rolls over
    expect((await w.req('POST', '/premium/orders', { productId: 'founder_pack' }, a.token)).body.error.code).toBe('limit_reached');
    // an opened, unpaid invoice counts for 15 minutes only
    expect((await w.req('POST', '/premium/orders', { productId: 'pc_pack_s' }, a.token)).status).toBe(201); // 1550
    expect((await w.req('POST', '/premium/orders', { productId: 'pc_pack_s' }, a.token)).body.error.code).toBe('limit_reached');
    w.advance(16 * 60_000);
    expect((await w.req('POST', '/premium/orders', { productId: 'pc_pack_s' }, a.token)).status).toBe(201);
    w.advance(24 * H);
    await buy(w, a.token, 'founder_pack');
    // three founder packs per player, ever
    w.advance(24 * H);
    expect((await w.req('POST', '/premium/orders', { productId: 'founder_pack' }, a.token)).body.error.code).toBe('limit_reached');
    expect(w.one<{ founder_credits: number }>('SELECT founder_credits FROM player_profiles WHERE user_id = ?', a.userId).founder_credits).toBe(3);
  });
});
