/**
 * Admin API. Every mutation writes an append-only audit log entry.
 * Admins cannot edit ranking snapshots (DB triggers forbid it) — only flag rewards for review.
 */
import { Hono, type Context } from 'hono';
import { z } from 'zod';
import { DEFAULT_CONFIG, DEFAULT_FLAGS, ErrorCode, ITEMS, RANKING_CATEGORIES, getItem, periodFor, utcDay, type FeatureFlag } from '@parallel/shared';
import { levelForXp, xpForLevel } from '@parallel/economy';
import type { AppEnv } from '../env';
import { idempotencyKey, intParam, invalidateSettings, parseBody } from '../lib/context';
import { ApiError, assertFound, fail } from '../lib/errors';
import { json, profileByPublicId, userWallet } from '../lib/game';
import { setupBot } from '../lib/botsetup';
import { tg } from '../lib/telegram';
import { MINT, Tx } from '../lib/tx';
import { closePeriod } from '../services/periods';
import { revokeOrder } from '../services/payments';

type Area = 'players' | 'moderation' | 'economy' | 'config' | 'rankings' | 'payments' | 'roles' | 'audit' | 'content';
const ROLE_AREAS: Record<string, Area[] | '*'> = {
  owner: '*',
  admin: ['players', 'moderation', 'economy', 'config', 'rankings', 'payments', 'audit', 'content'],
  moderator: ['players', 'moderation', 'audit'],
  economy: ['players', 'economy', 'rankings', 'content'],
};

function requireArea(c: Context<AppEnv>, area: Area) {
  if (!c.var.isAdmin || !c.var.user) throw new ApiError(ErrorCode.UNAUTHORIZED, 'Admin session required');
  const a = ROLE_AREAS[c.var.adminRole ?? ''];
  if (!a || (a !== '*' && !a.includes(area))) throw new ApiError(ErrorCode.NO_PERMISSION, `Requires admin area: ${area}`);
  return c.var.user.id;
}

export const admin = new Hono<AppEnv>();

admin.get('/me', async (c) => {
  if (!c.var.isAdmin) fail(ErrorCode.UNAUTHORIZED, 'Admin session required');
  // The admin's own character (if any) is the target of the owner's quick test grants.
  const own = c.var.user ? await c.var.db.prepare('SELECT public_id FROM player_profiles WHERE user_id = ?').bind(c.var.user.id).first<{ public_id: string }>() : null;
  return c.json({ role: c.var.adminRole, areas: ROLE_AREAS[c.var.adminRole ?? ''], publicId: own?.public_id ?? null });
});

admin.get('/overview', async (c) => {
  requireArea(c, 'players');
  const db = c.var.db;
  const now = c.var.now;
  const day = utcDay(now);
  const [players, dau, mau, sys, reports, appeals, review, usage, orders] = await db.batch([
    db.prepare('SELECT COUNT(*) AS n FROM player_profiles'),
    db.prepare('SELECT COUNT(*) AS n FROM player_profiles WHERE last_active_at > ?').bind(now - 86400_000),
    db.prepare('SELECT COUNT(*) AS n FROM player_profiles WHERE last_active_at > ?').bind(now - 30 * 86400_000),
    db.prepare("SELECT kind, balance FROM wallets WHERE owner_type = 'system'"),
    db.prepare("SELECT COUNT(*) AS n FROM reports WHERE status = 'open'"),
    db.prepare("SELECT COUNT(*) AS n FROM appeals WHERE status = 'open'"),
    db.prepare("SELECT COUNT(*) AS n FROM reward_claims WHERE status = 'review'"),
    db.prepare('SELECT metric, value FROM usage_daily WHERE day = ?').bind(day),
    db.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(price_stars), 0) AS stars FROM shop_orders WHERE status = 'fulfilled' AND fulfilled_at > ?").bind(now - 30 * 86400_000),
  ]);
  const n = (r: typeof players) => (r!.results[0] as { n: number }).n;
  const wallets = Object.fromEntries((sys!.results as { kind: string; balance: number }[]).map((w) => [w.kind, w.balance]));
  return c.json({
    players: n(players),
    dau: n(dau),
    mau: n(mau),
    economy: { issued: -(wallets.mint ?? 0), burned: wallets.sink ?? 0, escrow: wallets.escrow ?? 0, circulating: -(wallets.mint ?? 0) - (wallets.sink ?? 0) - (wallets.escrow ?? 0) },
    openReports: n(reports),
    openAppeals: n(appeals),
    rewardsInReview: n(review),
    usageToday: usage!.results,
    sales30d: orders!.results[0],
    flags: c.var.flags,
  });
});

// ---------- Players & moderation ----------

admin.get('/players', async (c) => {
  requireArea(c, 'players');
  const q = (c.req.query('q') ?? '').trim().toLowerCase().replace(/[%_]/g, '');
  const rows = await c.var.db
    .prepare(
      `SELECT p.user_id, p.public_id, p.name, p.level, p.last_active_at, p.created_at, u.status, p.supporter,
        (SELECT balance FROM wallets WHERE owner_type = 'user' AND owner_id = p.user_id AND kind = 'main') AS balance
       FROM player_profiles p JOIN users u ON u.id = p.user_id WHERE p.name_lower LIKE ? OR p.public_id = ? ORDER BY p.last_active_at DESC LIMIT 50`,
    )
    .bind(`%${q}%`, q.toUpperCase())
    .all();
  return c.json({ items: rows.results });
});

admin.get('/players/:publicId', async (c) => {
  const actor = requireArea(c, 'players');
  const db = c.var.db;
  const t = assertFound(await profileByPublicId(db, c.req.param('publicId')), 'player');
  const [prof, user, ledger, mods, inv, reportsAgainst] = await db.batch([
    db.prepare('SELECT * FROM player_profiles WHERE user_id = ?').bind(t.user_id),
    db.prepare('SELECT id, status, restricted_until, created_at, language_code FROM users WHERE id = ?').bind(t.user_id),
    db.prepare(
      `SELECT l.id, l.type, l.amount, l.provenance, l.created_at, l.memo, CASE WHEN fw.owner_type = 'user' AND fw.owner_id = ? THEN 'out' ELSE 'in' END AS dir
       FROM ledger_transactions l JOIN wallets fw ON fw.id = l.from_wallet JOIN wallets tw ON tw.id = l.to_wallet
       WHERE (fw.owner_type = 'user' AND fw.owner_id = ?) OR (tw.owner_type = 'user' AND tw.owner_id = ?) ORDER BY l.id DESC LIMIT 50`,
    ).bind(t.user_id, t.user_id, t.user_id),
    db.prepare('SELECT * FROM moderation_actions WHERE target_user_id = ? ORDER BY id DESC LIMIT 20').bind(t.user_id),
    db.prepare("SELECT item_id, qty, provenance FROM inventory WHERE owner_type = 'user' AND owner_id = ? AND qty > 0").bind(t.user_id),
    db.prepare("SELECT id, reason, details, status, created_at FROM reports WHERE target_type = 'player' AND target_id = ? ORDER BY id DESC LIMIT 20").bind(t.public_id),
  ]);
  // Viewing private player data is itself audited.
  await db.prepare('INSERT INTO audit_logs (actor_user_id, action, target_type, target_id, details, created_at) VALUES (?, ?, ?, ?, ?, ?)').bind(actor, 'admin.view_player', 'user', String(t.user_id), '{}', c.var.now).run();
  return c.json({ profile: prof!.results[0], user: user!.results[0], ledger: ledger!.results, moderation: mods!.results, inventory: inv!.results, reports: reportsAgainst!.results });
});

const ModerateSchema = z.object({
  action: z.enum(['warn', 'restrict', 'ban', 'unban', 'rename', 'flag_ranking', 'clear_flag']),
  reason: z.string().trim().min(3).max(300),
  hours: z.number().int().min(1).max(24 * 365).optional(),
  newName: z.string().trim().min(3).max(20).optional(),
});

admin.post('/players/:publicId/moderate', async (c) => {
  const actor = requireArea(c, 'moderation');
  const body = await parseBody(c, ModerateSchema);
  const db = c.var.db;
  const now = c.var.now;
  const t = assertFound(await profileByPublicId(db, c.req.param('publicId')), 'player');
  const target = await db.prepare('SELECT a.role FROM admin_roles a WHERE a.user_id = ?').bind(t.user_id).first<{ role: string }>();
  if (target && c.var.adminRole !== 'owner') fail(ErrorCode.NO_PERMISSION, 'Only the owner can moderate staff');
  const until = body.hours ? now + body.hours * 3600_000 : null;
  const tx = new Tx(db, now);
  tx.sql('INSERT INTO moderation_actions (admin_user_id, target_user_id, action, reason, until, created_at) VALUES (?, ?, ?, ?, ?, ?)', actor, t.user_id, body.action, body.reason, until, now);
  switch (body.action) {
    case 'restrict':
      tx.sql("UPDATE users SET status = 'restricted', restricted_until = ? WHERE id = ?", until, t.user_id);
      break;
    case 'ban':
      tx.sql("UPDATE users SET status = 'banned', session_epoch = session_epoch + 1 WHERE id = ?", t.user_id);
      tx.sql("UPDATE market_listings SET status = 'cancelled', closed_at = ? WHERE seller_user_id = ? AND status = 'active'", now, t.user_id);
      tx.sql("UPDATE trade_offers SET status = 'cancelled', updated_at = ? WHERE status = 'open' AND (from_user = ? OR to_user = ?)", now, t.user_id, t.user_id);
      break;
    case 'unban':
      tx.sql("UPDATE users SET status = 'active', restricted_until = NULL WHERE id = ?", t.user_id);
      break;
    case 'rename': {
      const nn = body.newName ?? `Player${t.public_id}`;
      tx.sql('UPDATE player_profiles SET name = ?, name_lower = ? WHERE user_id = ?', nn, nn.toLowerCase(), t.user_id);
      break;
    }
    case 'flag_ranking':
      // Pending ranking rewards of the player go to manual review; snapshots stay untouched.
      tx.sql("UPDATE reward_claims SET status = 'review', history = json_insert(history, '$[#]', json_object('status', 'review', 'by', ?, 'at', ?)) WHERE user_id = ? AND status = 'pending' AND source_type IN ('ranking', 'championship')", actor, now, t.user_id);
      break;
    default:
      break;
  }
  tx.notify(t.user_id, 'moderation', { action: body.action, reason: body.reason, until });
  tx.audit(actor, `moderation.${body.action}`, 'user', t.user_id, { reason: body.reason, until });
  await tx.commit({ onUnique: ErrorCode.NAME_TAKEN, message: 'Name taken' });
  return c.json({ ok: true });
});

// ---------- Owner grants ("накрутка") ----------

/** Raw materials and intermediates: what the "all materials" shortcut gives. */
export const GRANT_MATERIALS = ITEMS.filter((i) => i.category === 'material').map((i) => i.id);

const GrantSchema = z
  .object({
    pc: z.number().int().min(1).max(10_000_000).optional(),
    items: z.array(z.object({ id: z.string().min(1).max(64), qty: z.number().int().min(1).max(10_000) })).max(30).optional(),
    allMaterials: z.number().int().min(1).max(10_000).optional(),
    level: z.number().int().min(2).max(100).optional(),
    energy: z.literal('full').optional(),
    reason: z.string().trim().min(3).max(300),
  })
  .refine((b) => b.pc || b.items?.length || b.allMaterials || b.level || b.energy, { message: 'Nothing to grant' });

/**
 * Owner-only grant of PC, items, level and energy to any player (the owner included, for testing).
 * PC comes from MINT through the double-entry ledger (idempotent per request key); items are marked 'system'.
 * The recipient leaves this month's honest (F2P) ranking, like after a purchase. Audited; the player is told.
 */
admin.post('/players/:publicId/grant', async (c) => {
  const actor = requireArea(c, 'economy');
  if (c.var.adminRole !== 'owner') fail(ErrorCode.NO_PERMISSION, 'Only the owner can grant resources');
  const body = await parseBody(c, GrantSchema);
  const db = c.var.db;
  const now = c.var.now;
  const t = assertFound(await profileByPublicId(db, c.req.param('publicId')), 'player');
  const items = new Map<string, number>();
  for (const it of body.items ?? []) {
    if (!getItem(it.id)) fail(ErrorCode.VALIDATION, `Unknown item: ${it.id}`);
    items.set(it.id, (items.get(it.id) ?? 0) + it.qty);
  }
  if (body.allMaterials) for (const id of GRANT_MATERIALS) items.set(id, (items.get(id) ?? 0) + body.allMaterials);
  if (items.size > 30) fail(ErrorCode.VALIDATION, 'Too many different items at once (max 30)');
  const key = idempotencyKey(c, 'admin_grant');
  const tx = new Tx(db, now);
  // A retried request hits the unique key and the whole batch rolls back (nothing is granted twice).
  tx.sql(
    'INSERT INTO admin_grants (idempotency_key, admin_user_id, user_id, pc, items, level, energy, reason, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    key, actor, t.user_id, body.pc ?? 0, JSON.stringify(Object.fromEntries(items)), body.level ?? null, body.energy ? 1 : 0, body.reason, now,
  );
  if (body.pc) tx.transfer({ from: MINT, to: userWallet(t.user_id), amount: body.pc, type: 'admin_grant', key, initiator: actor, provenance: 'system', memo: body.reason.slice(0, 120) });
  for (const [id, qty] of items) tx.addItem({ type: 'user', id: t.user_id }, id, qty, 'system');
  if (body.level) {
    const xp = xpForLevel(body.level);
    tx.sql('UPDATE player_profiles SET xp = MAX(xp, ?), level = MAX(level, ?) WHERE user_id = ?', xp, levelForXp(xp), t.user_id);
  }
  if (body.energy) tx.sql('UPDATE player_profiles SET energy = MAX(energy, ?), energy_updated_at = ? WHERE user_id = ?', c.var.cfg.energyMax, now, t.user_id);
  tx.sql('UPDATE player_profiles SET tainted_period = ? WHERE user_id = ?', periodFor(now).id, t.user_id);
  const summary = { pc: body.pc ?? 0, items: Object.fromEntries(items), level: body.level ?? null, energy: body.energy ?? null };
  if (t.user_id !== actor) tx.notify(t.user_id, 'admin_grant', { pc: summary.pc, level: summary.level });
  tx.audit(actor, 'economy.grant', 'user', t.user_id, { ...summary, reason: body.reason });
  await tx.commit({ onUnique: ErrorCode.ALREADY_EXISTS, message: 'This grant was already applied' });
  return c.json({ ok: true, granted: summary });
});

/** Hide or restore an organization's public profile (pitch + about). The owner is notified; audited. */
admin.post('/orgs/:id/about', async (c) => {
  const actor = requireArea(c, 'moderation');
  const body = await parseBody(c, z.object({ action: z.enum(['hide', 'restore']), reason: z.string().trim().min(3).max(300) }));
  const db = c.var.db;
  const o = assertFound(await db.prepare('SELECT id, owner_user_id, name FROM organizations WHERE id = ?').bind(intParam(c, 'id')).first<{ id: number; owner_user_id: number; name: string }>(), 'organization');
  const hide = body.action === 'hide';
  const tx = new Tx(db, c.var.now);
  tx.sql('UPDATE organizations SET about_hidden = ? WHERE id = ?', hide ? 1 : 0, o.id);
  tx.sql('INSERT INTO organization_log (org_id, actor_user_id, action, data, created_at) VALUES (?, NULL, ?, ?, ?)', o.id, hide ? 'about_hidden' : 'about_restored', JSON.stringify({ reason: body.reason }), c.var.now);
  tx.notify(o.owner_user_id, 'moderation', { action: hide ? 'org_about_hidden' : 'org_about_restored', org: o.name, reason: body.reason });
  tx.audit(actor, `moderation.org_about_${body.action}`, 'organization', o.id, { reason: body.reason });
  await tx.commit();
  return c.json({ ok: true });
});

admin.get('/reports', async (c) => {
  requireArea(c, 'moderation');
  const rows = await c.var.db
    .prepare("SELECT r.*, p.name AS reporter FROM reports r LEFT JOIN player_profiles p ON p.user_id = r.reporter_id WHERE r.status = ? ORDER BY r.id DESC LIMIT 100")
    .bind(c.req.query('status') ?? 'open')
    .all();
  return c.json({ items: rows.results });
});

admin.post('/reports/:id/resolve', async (c) => {
  const actor = requireArea(c, 'moderation');
  const { status } = await parseBody(c, z.object({ status: z.enum(['resolved', 'dismissed']) }));
  const tx = new Tx(c.var.db, c.var.now);
  tx.sql("UPDATE reports SET status = ?, resolved_by = ?, resolved_at = ? WHERE id = ? AND status = 'open'", status, actor, c.var.now, intParam(c, 'id')).assertChanged();
  tx.audit(actor, `report.${status}`, 'report', intParam(c, 'id'));
  await tx.commit({ onAssert: ErrorCode.INVALID_STATE });
  return c.json({ ok: true });
});

/** Hide (or restore) a private chat message, usually after a report; audited, the sender is told. No text in the audit log. */
admin.post('/chat/messages/:id', async (c) => {
  const actor = requireArea(c, 'moderation');
  const body = await parseBody(c, z.object({ action: z.enum(['hide', 'restore']), reason: z.string().trim().min(3).max(300) }));
  const db = c.var.db;
  const m = assertFound(await db.prepare('SELECT id, sender_id, thread_id FROM dm_messages WHERE id = ?').bind(intParam(c, 'id')).first<{ id: number; sender_id: number; thread_id: number }>(), 'message');
  const hide = body.action === 'hide';
  const tx = new Tx(db, c.var.now);
  tx.sql('UPDATE dm_messages SET hidden = ? WHERE id = ?', hide ? 1 : 0, m.id);
  if (hide) tx.notify(m.sender_id, 'moderation', { action: 'chat_message_hidden', reason: body.reason });
  tx.audit(actor, `moderation.chat_message_${body.action}`, 'message', m.id, { reason: body.reason, sender: m.sender_id, thread: m.thread_id });
  await tx.commit();
  return c.json({ ok: true });
});

admin.get('/appeals', async (c) => {
  requireArea(c, 'moderation');
  const rows = await c.var.db
    .prepare("SELECT a.*, m.action, m.reason, p.name, p.public_id FROM appeals a JOIN moderation_actions m ON m.id = a.action_id JOIN player_profiles p ON p.user_id = a.user_id WHERE a.status = 'open' ORDER BY a.id LIMIT 100")
    .all();
  return c.json({ items: rows.results });
});

admin.post('/appeals/:id/resolve', async (c) => {
  const actor = requireArea(c, 'moderation');
  const { accept } = await parseBody(c, z.object({ accept: z.boolean() }));
  const db = c.var.db;
  const ap = assertFound(await db.prepare("SELECT a.id, a.user_id, m.action FROM appeals a JOIN moderation_actions m ON m.id = a.action_id WHERE a.id = ? AND a.status = 'open'").bind(intParam(c, 'id')).first<{ id: number; user_id: number; action: string }>(), 'appeal');
  const tx = new Tx(db, c.var.now);
  tx.sql("UPDATE appeals SET status = ?, resolved_by = ?, resolved_at = ? WHERE id = ? AND status = 'open'", accept ? 'accepted' : 'rejected', actor, c.var.now, ap.id).assertChanged();
  if (accept && (ap.action === 'ban' || ap.action === 'restrict')) tx.sql("UPDATE users SET status = 'active', restricted_until = NULL WHERE id = ?", ap.user_id);
  tx.notify(ap.user_id, 'appeal_result', { accepted: accept });
  tx.audit(actor, accept ? 'appeal.accepted' : 'appeal.rejected', 'appeal', ap.id);
  await tx.commit();
  return c.json({ ok: true });
});

// ---------- Config & feature flags ----------

admin.get('/config', (c) => {
  requireArea(c, 'config');
  return c.json({ config: c.var.cfg, defaults: DEFAULT_CONFIG, flags: c.var.flags });
});

admin.put('/flags/:key', async (c) => {
  const actor = requireArea(c, 'config');
  const key = c.req.param('key') as FeatureFlag;
  if (!(key in DEFAULT_FLAGS)) fail(ErrorCode.BAD_REQUEST, 'Unknown flag');
  const { enabled } = await parseBody(c, z.object({ enabled: z.boolean() }));
  if ((key === 'monetization' || key === 'real_prizes') && c.var.adminRole !== 'owner') fail(ErrorCode.NO_PERMISSION, 'Only the owner can change this flag');
  const tx = new Tx(c.var.db, c.var.now);
  tx.sql('INSERT INTO feature_flags (key, enabled, updated_by, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT (key) DO UPDATE SET enabled = excluded.enabled, updated_by = excluded.updated_by, updated_at = excluded.updated_at', key, enabled ? 1 : 0, actor, c.var.now);
  tx.audit(actor, 'flag.set', 'flag', key, { enabled, previous: c.var.flags[key] });
  await tx.commit();
  invalidateSettings();
  return c.json({ ok: true });
});

admin.put('/config/:key', async (c) => {
  const actor = requireArea(c, 'config');
  const key = c.req.param('key');
  if (!(key in DEFAULT_CONFIG)) fail(ErrorCode.BAD_REQUEST, 'Unknown config key');
  const { value } = await parseBody(c, z.object({ value: z.unknown() }));
  const def = (DEFAULT_CONFIG as unknown as Record<string, unknown>)[key];
  const ok =
    typeof def === 'number'
      ? typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 1e9
      : typeof def === 'object' && def !== null && typeof value === 'object' && value !== null && Object.entries(value as Record<string, unknown>).every(([k, v]) => k in (def as object) && typeof v === 'number' && Number.isInteger(v) && v >= 0);
  if (!ok) fail(ErrorCode.VALIDATION, 'Value has the wrong shape');
  const merged = typeof def === 'object' ? { ...(def as object), ...(value as object) } : value;
  const tx = new Tx(c.var.db, c.var.now);
  tx.sql('INSERT INTO game_config (key, value, updated_by, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at', key, JSON.stringify(merged), actor, c.var.now);
  tx.audit(actor, 'config.set', 'config', key, { value: merged, previous: (c.var.cfg as unknown as Record<string, unknown>)[key] });
  await tx.commit();
  invalidateSettings();
  return c.json({ ok: true });
});

// ---------- Economy ----------

admin.get('/economy', async (c) => {
  requireArea(c, 'economy');
  const db = c.var.db;
  const since = c.var.now - 7 * 86400_000;
  const [flows, top, prices] = await db.batch([
    db.prepare(
      `SELECT l.type, fw.kind AS from_kind, fw.owner_type AS from_type, tw.kind AS to_kind, tw.owner_type AS to_type, COUNT(*) AS n, SUM(l.amount) AS total
       FROM ledger_transactions l JOIN wallets fw ON fw.id = l.from_wallet JOIN wallets tw ON tw.id = l.to_wallet WHERE l.created_at > ? GROUP BY l.type ORDER BY total DESC LIMIT 40`,
    ).bind(since),
    db.prepare("SELECT w.owner_id, p.name, w.balance FROM wallets w JOIN player_profiles p ON p.user_id = w.owner_id WHERE w.owner_type = 'user' AND w.kind = 'main' ORDER BY w.balance DESC LIMIT 20"),
    db.prepare('SELECT item_id, day, close, volume FROM price_history WHERE day >= ? ORDER BY item_id, day').bind(utcDay(since)),
  ]);
  return c.json({ flows7d: flows!.results, richest: top!.results, prices: prices!.results });
});

// ---------- Rankings & rewards ----------

admin.get('/periods', async (c) => {
  requireArea(c, 'rankings');
  const rows = await c.var.db.prepare('SELECT * FROM ranking_periods ORDER BY id DESC LIMIT 24').all();
  const bands = await c.var.db.prepare('SELECT * FROM ranking_rewards').all<{ bands: string }>();
  return c.json({ periods: rows.results, rewardBands: bands.results.map((b) => ({ ...b, bands: json(b.bands, []) })) });
});

admin.post('/periods/:id/close', async (c) => {
  const actor = requireArea(c, 'rankings');
  const ok = await closePeriod(c.var.db, c.var.now, c.req.param('id'));
  if (!ok) fail(ErrorCode.INVALID_STATE, 'Period is not finished or already closed');
  await c.var.db.prepare('INSERT INTO audit_logs (actor_user_id, action, target_type, target_id, details, created_at) VALUES (?, ?, ?, ?, ?, ?)').bind(actor, 'period.close_manual', 'ranking_period', c.req.param('id'), '{}', c.var.now).run();
  return c.json({ ok: true });
});

const BandsSchema = z.array(z.object({ from: z.number().int().min(1), to: z.number().int().min(1).max(100), reward: z.object({ pc: z.number().int().min(0).max(1_000_000).optional(), items: z.record(z.string(), z.number().int().min(1).max(100)).optional(), title: z.string().max(40).optional() }) })).max(10);

/** Reward bands apply to FUTURE period closes only (closed periods are immutable). */
admin.put('/reward-bands/:category', async (c) => {
  const actor = requireArea(c, 'rankings');
  const cat = c.req.param('category');
  if (![...RANKING_CATEGORIES, 'supporters'].includes(cat as never)) fail(ErrorCode.BAD_REQUEST, 'Unknown category');
  const { bands } = await parseBody(c, z.object({ bands: BandsSchema }));
  const tx = new Tx(c.var.db, c.var.now);
  tx.sql('INSERT INTO ranking_rewards (category, bands, updated_at, updated_by) VALUES (?, ?, ?, ?) ON CONFLICT (category) DO UPDATE SET bands = excluded.bands, updated_at = excluded.updated_at, updated_by = excluded.updated_by', cat, JSON.stringify(bands), c.var.now, actor);
  tx.audit(actor, 'reward_bands.set', 'ranking_rewards', cat, { bands });
  await tx.commit();
  return c.json({ ok: true });
});

admin.get('/rewards', async (c) => {
  requireArea(c, 'rankings');
  const rows = await c.var.db
    .prepare('SELECT r.*, p.name, p.public_id FROM reward_claims r JOIN player_profiles p ON p.user_id = r.user_id WHERE r.status = ? ORDER BY r.id DESC LIMIT 100')
    .bind(c.req.query('status') ?? 'review')
    .all();
  return c.json({ items: rows.results });
});

admin.post('/rewards/:id/decision', async (c) => {
  const actor = requireArea(c, 'rankings');
  const { decision, note } = await parseBody(c, z.object({ decision: z.enum(['approve', 'reject', 'delivered']), note: z.string().max(300).default('') }));
  const db = c.var.db;
  const r = assertFound(await db.prepare('SELECT id, user_id, reward_type, status FROM reward_claims WHERE id = ?').bind(intParam(c, 'id')).first<{ id: number; user_id: number; reward_type: string; status: string }>(), 'reward');
  const next = decision === 'reject' ? 'rejected' : decision === 'delivered' ? 'delivered' : r.reward_type === 'virtual' ? 'pending' : 'review';
  if (decision === 'delivered' && r.reward_type !== 'real') fail(ErrorCode.BAD_REQUEST, 'Only real prizes are delivered');
  const tx = new Tx(db, c.var.now);
  tx.sql("UPDATE reward_claims SET status = ?, history = json_insert(history, '$[#]', json_object('status', ?, 'by', ?, 'at', ?, 'note', ?)) WHERE id = ? AND status = ?", next, next, actor, c.var.now, note, r.id, r.status).assertChanged();
  tx.audit(actor, `reward.${decision}`, 'reward_claim', r.id, { note });
  await tx.commit({ onAssert: ErrorCode.CONFLICT });
  return c.json({ ok: true, status: next });
});

// ---------- Content: championships, prizes, products ----------

const ChampSchema = z.object({
  title: z.string().trim().min(3).max(60),
  kind: z.enum(['sort', 'route', 'cashier', 'sequence']),
  startsAt: z.number().int(),
  endsAt: z.number().int(),
  rules: z.object({ attemptsPerDay: z.number().int().min(1).max(10).default(3), difficulty: z.number().int().min(1).max(5).default(3), rewards: BandsSchema.default([]) }),
  prizeId: z.number().int().positive().optional(),
});

admin.post('/championships', async (c) => {
  const actor = requireArea(c, 'content');
  const b = await parseBody(c, ChampSchema);
  if (b.endsAt <= b.startsAt || b.endsAt - b.startsAt > 31 * 86400_000) fail(ErrorCode.VALIDATION, 'Bad schedule');
  if (b.prizeId && !c.var.flags.real_prizes) fail(ErrorCode.FEATURE_DISABLED, 'Real prizes are disabled');
  const seed = crypto.getRandomValues(new Uint32Array(1))[0]! >>> 1;
  const tx = new Tx(c.var.db, c.var.now);
  tx.sql('INSERT INTO championships (title, kind, seed, rules, starts_at, ends_at, status, prize_id, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', b.title, b.kind, seed, JSON.stringify(b.rules), b.startsAt, b.endsAt, b.startsAt <= c.var.now ? 'active' : 'scheduled', b.prizeId ?? null, actor, c.var.now);
  tx.audit(actor, 'championship.create', 'championship', null, { title: b.title });
  await tx.commit();
  return c.json({ ok: true }, 201);
});

admin.post('/championships/:id/cancel', async (c) => {
  const actor = requireArea(c, 'content');
  const tx = new Tx(c.var.db, c.var.now);
  tx.sql("UPDATE championships SET status = 'cancelled' WHERE id = ? AND status IN ('scheduled', 'active')", intParam(c, 'id')).assertChanged();
  tx.audit(actor, 'championship.cancel', 'championship', intParam(c, 'id'));
  await tx.commit({ onAssert: ErrorCode.INVALID_STATE });
  return c.json({ ok: true });
});

admin.post('/prizes', async (c) => {
  const actor = requireArea(c, 'content');
  if (c.var.adminRole !== 'owner') fail(ErrorCode.NO_PERMISSION, 'Only the owner manages real prizes');
  const b = await parseBody(c, z.object({ sponsor: z.string().min(2).max(80), description: z.string().min(3).max(300), kind: z.string().min(2).max(40), quantity: z.number().int().min(1).max(100), terms: z.string().max(4000), regions: z.array(z.string().length(2)).max(50), minAge: z.number().int().min(13).max(21).default(18) }));
  const tx = new Tx(c.var.db, c.var.now);
  tx.sql('INSERT INTO sponsored_prizes (sponsor, description, kind, quantity, terms, regions, min_age, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', b.sponsor, b.description, b.kind, b.quantity, b.terms, JSON.stringify(b.regions), b.minAge, actor, c.var.now);
  tx.audit(actor, 'prize.create', 'prize', null, b);
  await tx.commit();
  return c.json({ ok: true }, 201);
});

admin.put('/prizes/:id/status', async (c) => {
  const actor = requireArea(c, 'content');
  if (c.var.adminRole !== 'owner') fail(ErrorCode.NO_PERMISSION, 'Only the owner manages real prizes');
  const { status, funded } = await parseBody(c, z.object({ status: z.enum(['draft', 'approved', 'active', 'closed']), funded: z.boolean() }));
  if (status === 'active' && (!funded || !c.var.flags.real_prizes)) fail(ErrorCode.INVALID_STATE, 'A prize can be active only when funded and real prizes are enabled');
  const tx = new Tx(c.var.db, c.var.now);
  tx.sql('UPDATE sponsored_prizes SET status = ?, funded = ? WHERE id = ?', status, funded ? 1 : 0, intParam(c, 'id')).assertChanged();
  tx.audit(actor, 'prize.status', 'prize', intParam(c, 'id'), { status, funded });
  await tx.commit();
  return c.json({ ok: true });
});

admin.get('/products', async (c) => {
  requireArea(c, 'economy');
  const rows = await c.var.db.prepare('SELECT * FROM shop_products ORDER BY sort').all();
  return c.json({ items: rows.results });
});

admin.put('/products/:id', async (c) => {
  const actor = requireArea(c, 'economy');
  const b = await parseBody(c, z.object({ priceStars: z.number().int().min(1).max(100_000), active: z.boolean() }));
  const id = c.req.param('id');
  const tx = new Tx(c.var.db, c.var.now);
  tx.sql('UPDATE shop_products SET price_stars = ?, active = ?, updated_at = ? WHERE id = ?', b.priceStars, b.active ? 1 : 0, c.var.now, id).assertChanged();
  tx.sql('INSERT INTO shop_price_history (product_id, price_stars, changed_by, changed_at) VALUES (?, ?, ?, ?)', id, b.priceStars, actor, c.var.now);
  tx.audit(actor, 'product.update', 'product', id, b);
  await tx.commit({ onAssert: ErrorCode.NOT_FOUND });
  return c.json({ ok: true });
});

// ---------- Payments ----------

admin.get('/payments', async (c) => {
  requireArea(c, 'payments');
  const rows = await c.var.db
    .prepare('SELECT pay.id, pay.order_id, pay.amount, pay.currency, pay.created_at, o.product_id, o.status, p.name, p.public_id FROM payments pay JOIN shop_orders o ON o.id = pay.order_id LEFT JOIN player_profiles p ON p.user_id = pay.user_id ORDER BY pay.id DESC LIMIT 100')
    .all();
  const events = await c.var.db.prepare("SELECT * FROM payment_events WHERE kind <> 'successful_payment' ORDER BY id DESC LIMIT 50").all();
  return c.json({ items: rows.results, anomalies: events.results });
});

admin.post('/payments/:id/refund', async (c) => {
  const actor = requireArea(c, 'payments');
  const { reason } = await parseBody(c, z.object({ reason: z.string().trim().min(3).max(300) }));
  const db = c.var.db;
  const pay = assertFound(await db.prepare('SELECT pay.id, pay.order_id, pay.telegram_charge_id, u.telegram_id FROM payments pay JOIN users u ON u.id = pay.user_id WHERE pay.id = ?').bind(intParam(c, 'id')).first<{ id: number; order_id: string; telegram_charge_id: string; telegram_id: string }>(), 'payment');
  const r = await tg(c.env, 'refundStarPayment', { user_id: Number(pay.telegram_id), telegram_payment_charge_id: pay.telegram_charge_id });
  if (!r.ok) fail(ErrorCode.INTERNAL, `Telegram refused the refund: ${r.description ?? 'unknown'}`);
  await revokeOrder(db, c.var.now, pay.order_id, actor, reason);
  return c.json({ ok: true });
});

// ---------- Staff roles & audit ----------

admin.put('/roles/:publicId', async (c) => {
  const actor = requireArea(c, 'roles');
  const { role } = await parseBody(c, z.object({ role: z.enum(['admin', 'moderator', 'economy']).nullable() }));
  const t = assertFound(await profileByPublicId(c.var.db, c.req.param('publicId')), 'player');
  if (t.user_id === actor) fail(ErrorCode.BAD_REQUEST, 'Cannot change your own role');
  const tx = new Tx(c.var.db, c.var.now);
  if (role) tx.sql('INSERT INTO admin_roles (user_id, role, granted_by, created_at) VALUES (?, ?, ?, ?) ON CONFLICT (user_id) DO UPDATE SET role = excluded.role, granted_by = excluded.granted_by WHERE admin_roles.role <> \'owner\'', t.user_id, role, actor, c.var.now);
  else tx.sql("DELETE FROM admin_roles WHERE user_id = ? AND role <> 'owner'", t.user_id);
  tx.sql('UPDATE users SET session_epoch = session_epoch + 1 WHERE id = ?', t.user_id);
  tx.audit(actor, 'role.set', 'user', t.user_id, { role });
  await tx.commit();
  return c.json({ ok: true });
});

admin.get('/audit', async (c) => {
  requireArea(c, 'audit');
  const cursor = Number(c.req.query('cursor') ?? 0);
  const rows = await c.var.db
    .prepare(`SELECT a.*, p.name AS actor FROM audit_logs a LEFT JOIN player_profiles p ON p.user_id = a.actor_user_id ${cursor > 0 ? 'WHERE a.id < ?' : ''} ORDER BY a.id DESC LIMIT 100`)
    .bind(...(cursor > 0 ? [cursor] : []))
    .all<{ id: number; details: string }>();
  return c.json({ items: rows.results.map((r) => ({ ...r, details: json(r.details, {}) })), nextCursor: rows.results.length === 100 ? rows.results[99]!.id : null });
});


// ---------- Telegram bot setup (owner) ----------

/** Re-runs the bot setup (webhook, commands, menu button) from Worker secrets. Owner only; audited. */
admin.post('/telegram/setup', async (c) => {
  const actor = requireArea(c, 'config');
  if (c.var.adminRole !== 'owner') fail(ErrorCode.NO_PERMISSION, 'Only the owner can configure the bot');
  if (!c.env.BOT_TOKEN || !c.env.WEBHOOK_SECRET) fail(ErrorCode.INVALID_STATE, 'BOT_TOKEN and WEBHOOK_SECRET must be set as Worker secrets');
  const r = await setupBot(c.env, new URL(c.req.url).origin);
  const tx = new Tx(c.var.db, c.var.now);
  tx.audit(actor, 'bot.setup', 'bot', null, { steps: r.steps, webhook: r.webhook });
  await tx.commit();
  return c.json(r);
});
