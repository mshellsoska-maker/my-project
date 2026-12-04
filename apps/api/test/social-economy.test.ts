import { afterEach, describe, expect, it } from 'vitest';
import { makeWorld } from './helpers';
import { finalizeDueProjects } from '../src/services/projects';
import { runCron } from '../src/services/cron';
import { setTgFetch } from '../src/lib/telegram';

type W = ReturnType<typeof makeWorld>;
const give = (w: W, userId: number, itemId: string, qty: number) =>
  w.db.raw.prepare("INSERT INTO inventory (owner_type, owner_id, item_id, qty, provenance, updated_at) VALUES ('user', ?, ?, ?, 'earned', 0) ON CONFLICT (owner_type, owner_id, item_id) DO UPDATE SET qty = qty + excluded.qty").run(userId, itemId, qty);
const fund = (w: W, userId: number, amount: number) => {
  // Test helper: a balanced mint→user ledger entry, exactly like a game payout.
  w.db.raw.prepare("UPDATE wallets SET balance = balance - ? WHERE owner_type = 'system' AND kind = 'mint'").run(amount);
  w.db.raw.prepare("UPDATE wallets SET balance = balance + ? WHERE owner_type = 'user' AND owner_id = ? AND kind = 'main'").run(amount, userId);
};
const setLevel = (w: W, userId: number, xp: number) => w.db.raw.prepare('UPDATE player_profiles SET xp = ?, level = 10 WHERE user_id = ?').run(xp, userId);

describe('construction', () => {
  it('buys a plot, funds a house together and completes it lazily', async () => {
    const w = makeWorld();
    const a = await w.player(1001, 'Alice');
    const b = await w.player(1002, 'Bobby');
    const plot = w.one<{ id: number; price: number }>("SELECT id, price FROM land_plots WHERE status = 'available' ORDER BY price LIMIT 1");
    const buy = await w.req('POST', `/plots/${plot.id}/buy`, {}, a.token);
    expect(buy.status, JSON.stringify(buy.body)).toBe(200);
    // Second buyer loses
    expect((await w.req('POST', `/plots/${plot.id}/buy`, {}, b.token)).status).toBe(409);
    const st = await w.req('POST', '/construction', { plotId: plot.id, buildingType: 'house', variant: 1 }, a.token);
    expect(st.status, JSON.stringify(st.body)).toBe(201);
    const projectId = st.body.projectId ?? w.one<{ id: number }>('SELECT id FROM construction_projects ORDER BY id DESC LIMIT 1').id;
    give(w, b.userId, 'planks', 15);
    give(w, a.userId, 'stone_blocks', 10);
    fund(w, a.userId, 5000);
    const c1 = await w.req('POST', `/projects/${projectId}/contribute`, { items: [{ itemId: 'planks', qty: 20 }] }, b.token);
    expect(c1.status, JSON.stringify(c1.body)).toBe(200);
    expect(w.one<{ qty: number }>("SELECT qty FROM inventory WHERE owner_id = ? AND item_id = 'planks'", b.userId).qty).toBe(0); // capped at 15
    const c2 = await w.req('POST', `/projects/${projectId}/contribute`, { pc: 2500, items: [{ itemId: 'stone_blocks', qty: 10 }] }, a.token);
    expect(c2.status, JSON.stringify(c2.body)).toBe(200);
    expect(w.one<{ status: string }>('SELECT status FROM construction_projects WHERE id = ?', projectId).status).toBe('building');
    w.advance(181_000);
    expect(await finalizeDueProjects(w.db, w.clock.now)).toBe(1);
    expect(await finalizeDueProjects(w.db, w.clock.now)).toBe(0);
    expect(w.one<{ status: string }>('SELECT status FROM buildings WHERE plot_id = ?', plot.id).status).toBe('active');
    // contributors got builder points
    expect(w.all("SELECT * FROM ranking_scores WHERE category = 'builders'").length).toBe(2);
    expect(w.ledgerSum()).toBe(0);
  });
});

describe('organizations', () => {
  it('founds an org, invites, enforces RBAC on the treasury', async () => {
    const w = makeWorld();
    const a = await w.player(1001, 'Alice');
    const b = await w.player(1002, 'Bobby');
    setLevel(w, a.userId, 1000);
    const o = await w.req('POST', '/orgs', { name: 'Acme', type: 'company', description: '', logo: { shape: 0, color: 1, symbol: 2 } }, a.token);
    expect(o.status, JSON.stringify(o.body)).toBe(201);
    const id = o.body.org.id;
    expect((await w.req('POST', `/orgs/${id}/invites`, { player: b.publicId }, a.token)).status).toBe(201);
    const mine = await w.req('GET', '/orgs/mine', undefined, b.token);
    const inv = mine.body.invites[0].id;
    expect((await w.req('POST', `/orgs/invites/${inv}/accept`, {}, b.token)).status).toBe(200);
    expect((await w.req('POST', `/orgs/${id}/deposit`, { amount: 1000 }, b.token)).status).toBe(200);
    // Employee cannot withdraw
    const wd = await w.req('POST', `/orgs/${id}/withdraw`, { amount: 100 }, b.token);
    expect(wd.body.error.code).toBe('no_permission');
    const pay = await w.req('POST', `/orgs/${id}/withdraw`, { amount: 400, to: b.publicId }, a.token);
    expect(pay.status, JSON.stringify(pay.body)).toBe(200);
    const detail = await w.req('GET', `/orgs/${id}`, undefined, a.token);
    expect(detail.body.private.balance).toBe(600);
    expect(detail.body.private.log.length).toBeGreaterThanOrEqual(4);
    // outsiders do not see private data
    const c = await w.player(1003, 'Carol');
    expect((await w.req('GET', `/orgs/${id}`, undefined, c.token)).body.private).toBeNull();
    expect(w.ledgerSum()).toBe(0);
  });
});

describe('cities', () => {
  it('founds a city far from others and builds the founding district', async () => {
    const w = makeWorld();
    const a = await w.player(1001, 'Alice');
    setLevel(w, a.userId, 5000);
    fund(w, a.userId, 30000);
    const near = await w.req('POST', '/cities', { name: 'Neartown', cx: 2, cy: 2, coat: { shape: 0, primary: 1, secondary: 2, symbol: 3 } }, a.token);
    expect(near.status).toBeGreaterThanOrEqual(400);
    const r = await w.req('POST', '/cities', { name: 'Riverside', cx: 8, cy: 1, coat: { shape: 0, primary: 1, secondary: 2, symbol: 3 } }, a.token);
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    w.clock.now = r.body.readyAt + 1;
    await finalizeDueProjects(w.db, w.clock.now);
    expect(w.one<{ status: string }>('SELECT status FROM world_chunks WHERE cx = 8 AND cy = 1').status).toBe('developed');
    expect(w.one<{ n: number }>('SELECT COUNT(*) AS n FROM land_plots WHERE cx = 8 AND cy = 1').n).toBeGreaterThan(0);
    const city = await w.req('GET', `/cities/${r.body.cityId}`, undefined, a.token);
    expect(city.body.myRole).toBe('mayor');
    expect((await w.req('PUT', `/cities/${r.body.cityId}/tax`, { taxBp: 800 }, a.token)).status).toBe(200);
    expect(w.ledgerSum()).toBe(0);
  });
});

describe('rankings & seasons', () => {
  it('closes a month once, snapshots immutably and grants rewards once', async () => {
    const w = makeWorld(Date.UTC(2026, 10, 28, 12));
    const a = await w.player(1001, 'Alice');
    const b = await w.player(1002, 'Bobby');
    const ins = w.db.raw.prepare("INSERT INTO ranking_scores (period_id, category, subject_type, subject_id, points, updated_at) VALUES ('2026-11', ?, 'user', ?, ?, 0)");
    w.db.raw.prepare("INSERT INTO ranking_periods (id, starts_at, ends_at) VALUES ('2026-11', ?, ?)").run(Date.UTC(2026, 10, 1), Date.UTC(2026, 11, 1));
    ins.run('global', a.userId, 500);
    ins.run('global', b.userId, 300);
    ins.run('f2p', a.userId, 500);
    ins.run('f2p', b.userId, 300);
    // b bought something this month → excluded from F2P
    w.db.raw.prepare("UPDATE player_profiles SET tainted_period = '2026-11', supporter = 1 WHERE user_id = ?").run(b.userId);
    const live = await w.req('GET', '/rankings?category=f2p', undefined, a.token);
    expect(live.body.items.map((i: { name: string }) => i.name)).toEqual(['Alice']);
    w.clock.now = Date.UTC(2026, 11, 1, 0, 5);
    await w.req('GET', '/rankings', undefined, a.token); // lazy close
    await runCron(w.env, w.clock.now); // second close attempt is a no-op
    const snap = w.all("SELECT category, rank, name FROM ranking_snapshots WHERE period_id = '2026-11' ORDER BY category, rank");
    expect(snap).toEqual([
      { category: 'f2p', rank: 1, name: 'Alice' },
      { category: 'global', rank: 1, name: 'Alice' },
      { category: 'global', rank: 2, name: 'Bobby' },
      { category: 'supporters', rank: 1, name: 'Bobby' },
    ]);
    expect(() => w.db.raw.prepare("UPDATE ranking_snapshots SET points = 1").run()).toThrow();
    const claims = w.all<{ user_id: number; category: string }>("SELECT user_id, category FROM reward_claims WHERE period_id = '2026-11'");
    expect(claims.length).toBe(3); // global #1, #2 and f2p #1 (no supporters bands configured)
    const before = w.one<{ balance: number }>("SELECT balance FROM wallets WHERE owner_type='user' AND owner_id = ?", a.userId).balance;
    await w.req('GET', '/me', undefined, a.token); // auto-grant
    await w.req('GET', '/me', undefined, a.token);
    const after = w.one<{ balance: number }>("SELECT balance FROM wallets WHERE owner_type='user' AND owner_id = ?", a.userId).balance;
    expect(after - before).toBe(20000 + 15000);
    const arch = await w.req('GET', '/rankings/archive/2026-11?category=global', undefined, a.token);
    expect(arch.body.items.length).toBe(2);
    expect(w.ledgerSum()).toBe(0);
  });

  it('claims season tiers sequentially, never twice', async () => {
    const w = makeWorld();
    const a = await w.player(1001, 'Alice');
    expect((await w.req('POST', '/seasons/claim', {}, a.token)).status).toBe(422);
    const sid = (await w.req('GET', '/seasons/current', undefined, a.token)).body.season.id;
    w.db.raw.prepare('INSERT INTO season_progress (season_id, user_id, points) VALUES (?, ?, 60)').run(sid, a.userId);
    const [r1, r2] = await Promise.all([w.req('POST', '/seasons/claim', {}, a.token), w.req('POST', '/seasons/claim', {}, a.token)]);
    expect([r1.status, r2.status].filter((x) => x === 200).length).toBe(1);
    expect(r1.status === 200 ? r2.body.error.code : r1.body.error.code).toMatch(/conflict|invalid_state/);
    w.db.raw.prepare('UPDATE season_progress SET points = 160 WHERE user_id = ?').run(a.userId);
    expect((await w.req('POST', '/seasons/claim', {}, a.token)).status).toBe(200); // tier 2 (150)
    expect((await w.req('POST', '/seasons/claim', {}, a.token)).status).toBe(422); // tier 3 needs 300
    expect(w.ledgerSum()).toBe(0);
  });
});

describe('payments (Telegram Stars)', () => {
  afterEach(() => setTgFetch((u, i) => fetch(u, i)));
  it('is disabled by default and fulfils exactly once from the webhook', async () => {
    const w = makeWorld();
    const a = await w.player(1001, 'Alice');
    expect((await w.req('POST', '/premium/orders', { productId: 'pc_pack_s' }, a.token)).body.error.code).toBe('feature_disabled');
    w.db.raw.prepare("INSERT INTO feature_flags (key, enabled, updated_at) VALUES ('monetization', 1, 0)").run();
    const { invalidateSettings } = await import('../src/lib/context');
    invalidateSettings();
    const calls: { method: string; body: Record<string, unknown> }[] = [];
    setTgFetch(async (url, init) => {
      const method = url.split('/').pop()!;
      calls.push({ method, body: JSON.parse(String(init.body)) });
      return new Response(JSON.stringify({ ok: true, result: method === 'createInvoiceLink' ? 'https://t.me/$invoice' : true }));
    });
    const o = await w.req('POST', '/premium/orders', { productId: 'pc_pack_s' }, a.token);
    expect(o.status).toBe(201);
    expect(calls[0]!.body.currency).toBe('XTR');
    const hook = (body: unknown, secret = 'whsecret') => w.req('POST', '/telegram/webhook', body, undefined, { 'x-telegram-bot-api-secret-token': secret });
    expect((await hook({ update_id: 1 }, 'wrong')).status).toBe(401);
    await hook({ update_id: 2, pre_checkout_query: { id: 'q1', from: { id: 1001 }, currency: 'XTR', total_amount: 50, invoice_payload: o.body.orderId } });
    expect(calls.at(-1)!.body.ok).toBe(true);
    await hook({ update_id: 3, pre_checkout_query: { id: 'q2', from: { id: 1001 }, currency: 'XTR', total_amount: 1, invoice_payload: o.body.orderId } });
    expect(calls.at(-1)!.body.ok).toBe(false);
    const paid = { update_id: 4, message: { message_id: 1, chat: { id: 1001, type: 'private' }, from: { id: 1001 }, successful_payment: { currency: 'XTR', total_amount: 50, invoice_payload: o.body.orderId, telegram_payment_charge_id: 'ch_1' } } };
    await hook(paid);
    await hook(paid);
    await hook({ ...paid, update_id: 5 });
    const bal = w.one<{ balance: number }>("SELECT balance FROM wallets WHERE owner_type='user' AND owner_id = ?", a.userId).balance;
    expect(bal).toBe(5000 + 4000);
    const prof = w.one<{ supporter: number; tainted_period: string }>('SELECT supporter, tainted_period FROM player_profiles WHERE user_id = ?', a.userId);
    expect(prof.supporter).toBe(1);
    expect(prof.tainted_period).toBe('2026-12');
    expect(w.one<{ provenance: string }>("SELECT provenance FROM ledger_transactions WHERE type = 'purchase'").provenance).toBe('purchased');
    expect(w.ledgerSum()).toBe(0);
  });
});

describe('bot & admin', () => {
  afterEach(() => setTgFetch((u, i) => fetch(u, i)));
  it('answers commands and issues single-use admin codes', async () => {
    const w = makeWorld();
    const sent: Record<string, unknown>[] = [];
    setTgFetch(async (_u, init) => {
      sent.push(JSON.parse(String(init.body)));
      return new Response(JSON.stringify({ ok: true, result: true }));
    });
    const hook = (text: string, from = 999) => w.req('POST', '/telegram/webhook', { update_id: Math.floor(Math.random() * 1e9), message: { message_id: 1, chat: { id: from, type: 'private' }, from: { id: from, language_code: 'ru' }, text } }, undefined, { 'x-telegram-bot-api-secret-token': 'whsecret' });
    await hook('/start city_1');
    expect(String(sent.at(-1)!.text)).toContain('PARALLEL');
    const admin = await w.player(999, 'Owner');
    void admin;
    await hook('/admin');
    expect(String(sent.at(-1)!.text)).toContain('админка');
    // the web admin code comes from the menu button
    await w.req('POST', '/telegram/webhook', { update_id: 7, callback_query: { id: 'cb-code-0001', from: { id: 999 }, message: { message_id: 5, chat: { id: 999, type: 'private' } }, data: 'ad:code' } }, undefined, { 'x-telegram-bot-api-secret-token': 'whsecret' });
    const code = /<code>([^<]+)<\/code>/.exec(String(sent.at(-1)!.text))![1]!;
    const s = await w.req('POST', '/auth/admin', { code });
    expect(s.status).toBe(200);
    expect((await w.req('POST', '/auth/admin', { code })).status).toBe(401);
    // a game token is NOT an admin token
    expect((await w.req('GET', '/admin/overview', undefined, admin.token)).status).toBe(401);
    const ov = await w.req('GET', '/admin/overview', undefined, s.body.token);
    expect(ov.status).toBe(200);
    // moderation is audited and blocks the target
    const bad = await w.player(1500, 'Spammer');
    expect((await w.req('POST', `/admin/players/${bad.publicId}/moderate`, { action: 'ban', reason: 'spam bots' }, s.body.token)).status).toBe(200);
    expect((await w.req('GET', '/me', undefined, bad.token)).status).toBe(401);
    expect(w.all("SELECT * FROM audit_logs WHERE action = 'moderation.ban'").length).toBe(1);
    expect(() => w.db.raw.prepare('DELETE FROM audit_logs').run()).toThrow();
  });
});

describe('bot setup', () => {
  afterEach(() => setTgFetch((u, i) => fetch(u, i)));
  it('registers the webhook with its secret from cron and from the owner-only admin action', async () => {
    const w = makeWorld();
    const calls: { method: string; body: Record<string, unknown> }[] = [];
    let current = '';
    let updates: unknown = undefined;
    setTgFetch(async (url, init) => {
      const method = url.split('/').pop()!;
      const body = JSON.parse(String(init.body)) as Record<string, unknown>;
      calls.push({ method, body });
      if (method === 'setWebhook') [current, updates] = [String(body.url), body.allowed_updates];
      return new Response(JSON.stringify({ ok: true, result: method === 'getWebhookInfo' ? { url: current, allowed_updates: updates } : true }));
    });
    // no WEBAPP_URL: cron leaves the bot alone
    await runCron(w.env, w.clock.now);
    expect(calls.length).toBe(0);
    w.env.WEBAPP_URL = 'https://game.example.dev/';
    await runCron(w.env, w.clock.now);
    const hook = calls.find((x) => x.method === 'setWebhook')!;
    expect(hook.body.url).toBe('https://game.example.dev/api/v1/telegram/webhook');
    expect(hook.body.secret_token).toBe('whsecret');
    expect(hook.body.allowed_updates).toContain('callback_query');
    expect(calls.some((x) => x.method === 'setChatMenuButton')).toBe(true);
    // already configured: only the cheap check runs
    const n = calls.length;
    await runCron(w.env, w.clock.now);
    expect(calls.slice(n).map((x) => x.method)).toEqual(['getWebhookInfo']);
    // admin action: owner only, audited
    await w.player(999, 'Owner');
    await w.req('POST', '/telegram/webhook', { update_id: 77, message: { message_id: 1, chat: { id: 999, type: 'private' }, from: { id: 999 }, text: '/admin' } }, undefined, { 'x-telegram-bot-api-secret-token': 'whsecret' });
    await w.req('POST', '/telegram/webhook', { update_id: 78, callback_query: { id: 'cb-code-0002', from: { id: 999 }, message: { message_id: 5, chat: { id: 999, type: 'private' } }, data: 'ad:code' } }, undefined, { 'x-telegram-bot-api-secret-token': 'whsecret' });
    const code = /<code>([^<]+)<\/code>/.exec(String(calls.filter((x) => x.method === 'sendMessage').at(-1)!.body.text))![1]!;
    const s = await w.req('POST', '/auth/admin', { code });
    const r = await w.req('POST', '/admin/telegram/setup', {}, s.body.token);
    expect(r.status).toBe(200);
    expect(r.body.ok).toBe(true);
    expect(w.all("SELECT * FROM audit_logs WHERE action = 'bot.setup'").length).toBe(1);
    const p = await w.player(1001, 'Alice');
    expect((await w.req('POST', '/admin/telegram/setup', {}, p.token)).status).toBe(401);
  });
});

describe('D1 query budget', () => {
  it('keeps heavy requests under the 50-statement per-invocation limit', async () => {
    const w = makeWorld();
    const a = await w.player(1001, 'Alice');
    const b = await w.player(1002, 'Bobby');
    for (const path of ['/me', '/world/meta', '/world/chunks?keys=0:0,1:0,0:1,1:1', '/jobs', '/bank', '/inventory', '/rankings', '/seasons/current', '/properties', '/market/listings', '/orgs', '/cities', '/notifications']) {
      const r = await w.req('GET', path, undefined, a.token);
      expect(r.status, path).toBe(200);
      expect(w.lastQueries, path).toBeLessThanOrEqual(45);
    }
    const t = await w.req('POST', '/trades', { toPlayer: b.publicId, items: [], pc: 10 }, a.token);
    await w.req('POST', `/trades/${t.body.trade.id}/confirm`, { revision: 0 }, a.token);
    await w.req('POST', `/trades/${t.body.trade.id}/confirm`, { revision: 0 }, b.token);
    expect(w.maxQueries).toBeLessThanOrEqual(45);
  });
});
