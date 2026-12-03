import { Hono } from 'hono';
import { z } from 'zod';
import {
  AppealSchema,
  ErrorCode,
  FriendRequestSchema,
  InteriorSchema,
  ReportSchema,
  getItem,
  type Appearance,
  type InteriorData,
  type NotificationDTO,
  type PublicProfileDTO,
} from '@parallel/shared';
import { levelForXp } from '@parallel/economy';
import type { Db } from '@parallel/database';
import type { AppEnv } from '../env';
import { parseBody, rateLimit, requireActive, requireFlag, requireUser } from '../lib/context';
import { assertFound, fail } from '../lib/errors';
import { json, profileByPublicId } from '../lib/game';
import { Tx } from '../lib/tx';

type Rel = PublicProfileDTO['friendship'];

export async function relation(db: Db, viewer: number | null, target: number): Promise<Rel> {
  if (!viewer) return 'none';
  if (viewer === target) return 'self';
  const r = await db.prepare('SELECT status FROM friendships WHERE user_id = ? AND friend_id = ?').bind(viewer, target).first<{ status: string }>();
  if (!r) return 'none';
  return r.status === 'accepted' ? 'friends' : (r.status as Rel);
}

// ======================= Public profiles =======================

export const players = new Hono<AppEnv>();

players.get('/search', async (c) => {
  const q = (c.req.query('q') ?? '').trim().toLowerCase().replace(/[%_]/g, '').slice(0, 20);
  if (q.length < 2) return c.json({ items: [] });
  const rows = await c.var.db
    .prepare("SELECT p.public_id, p.name, p.level FROM player_profiles p JOIN users u ON u.id = p.user_id AND u.status <> 'banned' WHERE p.name_lower LIKE ? ORDER BY p.name_lower = ? DESC, p.level DESC LIMIT 20")
    .bind(`${q}%`, q)
    .all();
  return c.json({ items: rows.results });
});

players.get('/:publicId', async (c) => {
  const db = c.var.db;
  const t = assertFound(await profileByPublicId(db, c.req.param('publicId')), 'player');
  const [prof, app, ach, settings, city, org, user] = await db.batch([
    db.prepare('SELECT * FROM player_profiles WHERE user_id = ?').bind(t.user_id),
    db.prepare('SELECT data FROM character_appearance WHERE user_id = ?').bind(t.user_id),
    db.prepare('SELECT achievement_id FROM player_achievements WHERE user_id = ? ORDER BY unlocked_at DESC LIMIT 40').bind(t.user_id),
    db.prepare('SELECT data FROM player_settings WHERE user_id = ?').bind(t.user_id),
    db.prepare('SELECT c.id, c.name FROM cities c JOIN player_profiles p ON p.city_id = c.id WHERE p.user_id = ?').bind(t.user_id),
    db.prepare("SELECT o.id, o.name FROM organizations o JOIN organization_members m ON m.org_id = o.id WHERE m.user_id = ? AND o.status = 'active'").bind(t.user_id),
    db.prepare('SELECT status FROM users WHERE id = ?').bind(t.user_id),
  ]);
  if ((user!.results[0] as { status: string } | undefined)?.status === 'banned') fail(ErrorCode.NOT_FOUND, 'player not found');
  const p = prof!.results[0] as { name: string; public_id: string; xp: number; title: string | null; profession: string | null; supporter: number; created_at: number };
  const s = json<{ privacy?: string; showSupporter?: boolean }>((settings!.results[0] as { data: string } | undefined)?.data, {});
  const rel = await relation(db, c.var.user?.id ?? null, t.user_id);
  const hidden = rel !== 'self' && (s.privacy === 'private' || (s.privacy === 'friends' && rel !== 'friends'));
  const achievements = (ach!.results as { achievement_id: string }[]).map((r) => r.achievement_id);
  const dto: PublicProfileDTO = {
    publicId: p.public_id,
    name: p.name,
    level: levelForXp(p.xp),
    title: p.title,
    profession: hidden ? null : p.profession,
    appearance: json<Appearance>((app!.results[0] as { data: string } | undefined)?.data, {} as Appearance),
    city: hidden ? null : ((city!.results[0] as { id: number; name: string } | undefined) ?? null),
    org: hidden ? null : ((org!.results[0] as { id: number; name: string } | undefined) ?? null),
    achievements: hidden ? [] : achievements.filter((a) => !a.startsWith('badge_')),
    badges: hidden ? [] : achievements.filter((a) => a.startsWith('badge_')),
    supporter: p.supporter === 1 && s.showSupporter !== false,
    createdAt: p.created_at,
    friendship: rel,
    hidden,
  };
  return c.json({ profile: dto });
});

// ======================= Friends & blocks =======================

export const friends = new Hono<AppEnv>();

friends.get('/', async (c) => {
  const u = requireUser(c);
  const rows = await c.var.db
    .prepare(
      `SELECT f.status, f.updated_at, p.public_id, p.name, p.level, p.last_active_at, p.location_building_id,
        (SELECT data FROM character_appearance WHERE user_id = f.friend_id) AS appearance
       FROM friendships f JOIN player_profiles p ON p.user_id = f.friend_id WHERE f.user_id = ? ORDER BY f.status, p.last_active_at DESC LIMIT 200`,
    )
    .bind(u.id)
    .all<{ status: string; appearance: string | null; last_active_at: number; location_building_id: number | null }>();
  const now = c.var.now;
  return c.json({
    items: rows.results.map((r) => ({
      ...r,
      appearance: json(r.appearance, null),
      online: now - r.last_active_at < 10 * 60_000,
      // location only for accepted friends
      location_building_id: r.status === 'accepted' ? r.location_building_id : null,
    })),
  });
});

friends.post('/request', async (c) => {
  requireActive(c);
  requireFlag(c, 'friends');
  const u = requireUser(c);
  rateLimit(`friend:${u.id}`, 20, c.var.now);
  const { player } = await parseBody(c, FriendRequestSchema);
  const db = c.var.db;
  const t = assertFound(await profileByPublicId(db, player), 'player');
  if (t.user_id === u.id) fail(ErrorCode.BAD_REQUEST, 'That is you');
  const [mine, theirs] = await db.batch([
    db.prepare('SELECT status FROM friendships WHERE user_id = ? AND friend_id = ?').bind(u.id, t.user_id),
    db.prepare('SELECT status FROM friendships WHERE user_id = ? AND friend_id = ?').bind(t.user_id, u.id),
  ]);
  const m = (mine!.results[0] as { status: string } | undefined)?.status;
  const th = (theirs!.results[0] as { status: string } | undefined)?.status;
  if (m === 'blocked') fail(ErrorCode.INVALID_STATE, 'Unblock this player first');
  if (th === 'blocked') fail(ErrorCode.FORBIDDEN, 'You cannot add this player');
  const now = c.var.now;
  const tx = new Tx(db, now);
  if (m === 'pending_in') {
    // Mutual request = accept.
    tx.sql("UPDATE friendships SET status = 'accepted', updated_at = ? WHERE user_id = ? AND friend_id = ? AND status = 'pending_in'", now, u.id, t.user_id).assertChanged();
    tx.sql("UPDATE friendships SET status = 'accepted', updated_at = ? WHERE user_id = ? AND friend_id = ? AND status = 'pending_out'", now, t.user_id, u.id).assertChanged();
    tx.notify(t.user_id, 'friend_accepted', { player: (await db.prepare('SELECT name FROM player_profiles WHERE user_id = ?').bind(u.id).first<{ name: string }>())?.name });
  } else if (!m) {
    const count = await db.prepare("SELECT COUNT(*) AS n FROM friendships WHERE user_id = ? AND status IN ('accepted', 'pending_out')").bind(u.id).first<{ n: number }>();
    if ((count?.n ?? 0) >= 200) fail(ErrorCode.LIMIT_REACHED, 'Friend list is full');
    tx.sql("INSERT INTO friendships (user_id, friend_id, status, created_at, updated_at) VALUES (?, ?, 'pending_out', ?, ?)", u.id, t.user_id, now, now);
    tx.sql("INSERT INTO friendships (user_id, friend_id, status, created_at, updated_at) VALUES (?, ?, 'pending_in', ?, ?)", t.user_id, u.id, now, now);
    tx.notify(t.user_id, 'friend_request', { from: (await db.prepare('SELECT name, public_id FROM player_profiles WHERE user_id = ?').bind(u.id).first()) ?? {} });
  } else return c.json({ status: m });
  await tx.commit({ onUnique: ErrorCode.CONFLICT });
  return c.json({ status: m === 'pending_in' ? 'friends' : 'pending_out' });
});

friends.post('/:publicId/:action{accept|decline|remove}', async (c) => {
  const u = requireUser(c);
  const db = c.var.db;
  const t = assertFound(await profileByPublicId(db, c.req.param('publicId')), 'player');
  const action = c.req.param('action');
  const now = c.var.now;
  const tx = new Tx(db, now);
  if (action === 'accept') {
    tx.sql("UPDATE friendships SET status = 'accepted', updated_at = ? WHERE user_id = ? AND friend_id = ? AND status = 'pending_in'", now, u.id, t.user_id).assertChanged();
    tx.sql("UPDATE friendships SET status = 'accepted', updated_at = ? WHERE user_id = ? AND friend_id = ? AND status = 'pending_out'", now, t.user_id, u.id).assertChanged();
    tx.notify(t.user_id, 'friend_accepted', {});
  } else {
    tx.sql("DELETE FROM friendships WHERE user_id = ? AND friend_id = ? AND status <> 'blocked'", u.id, t.user_id).assertChanged();
    tx.sql("DELETE FROM friendships WHERE user_id = ? AND friend_id = ? AND status <> 'blocked'", t.user_id, u.id);
  }
  await tx.commit({ onAssert: ErrorCode.INVALID_STATE, message: 'No such request' });
  return c.json({ ok: true });
});

friends.post('/:publicId/block', async (c) => {
  const u = requireUser(c);
  const db = c.var.db;
  const t = assertFound(await profileByPublicId(db, c.req.param('publicId')), 'player');
  if (t.user_id === u.id) fail(ErrorCode.BAD_REQUEST, 'That is you');
  const now = c.var.now;
  const tx = new Tx(db, now);
  tx.sql("DELETE FROM friendships WHERE user_id = ? AND friend_id = ? AND status <> 'blocked'", t.user_id, u.id);
  tx.sql("INSERT INTO friendships (user_id, friend_id, status, created_at, updated_at) VALUES (?, ?, 'blocked', ?, ?) ON CONFLICT (user_id, friend_id) DO UPDATE SET status = 'blocked', updated_at = excluded.updated_at", u.id, t.user_id, now, now);
  tx.sql("UPDATE trade_offers SET status = 'cancelled', updated_at = ? WHERE status = 'open' AND ((from_user = ? AND to_user = ?) OR (from_user = ? AND to_user = ?))", now, u.id, t.user_id, t.user_id, u.id);
  await tx.commit();
  return c.json({ ok: true });
});

friends.post('/:publicId/unblock', async (c) => {
  const u = requireUser(c);
  const t = assertFound(await profileByPublicId(c.var.db, c.req.param('publicId')), 'player');
  await c.var.db.prepare("DELETE FROM friendships WHERE user_id = ? AND friend_id = ? AND status = 'blocked'").bind(u.id, t.user_id).run();
  return c.json({ ok: true });
});

// ======================= Notifications =======================

export const notifications = new Hono<AppEnv>();

notifications.get('/', async (c) => {
  const u = requireUser(c);
  const cursor = Number(c.req.query('cursor') ?? 0);
  const rows = await c.var.db
    .prepare(`SELECT id, kind, payload, read_at, created_at FROM notifications WHERE user_id = ? ${cursor > 0 ? 'AND id < ?' : ''} ORDER BY id DESC LIMIT 30`)
    .bind(...(cursor > 0 ? [u.id, cursor] : [u.id]))
    .all<{ id: number; kind: string; payload: string; read_at: number | null; created_at: number }>();
  const unread = await c.var.db.prepare('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND read_at IS NULL').bind(u.id).first<{ n: number }>();
  const items: NotificationDTO[] = rows.results.map((r) => ({ id: r.id, kind: r.kind, payload: json(r.payload, {}), read: r.read_at !== null, createdAt: r.created_at }));
  return c.json({ items, unread: unread?.n ?? 0, nextCursor: items.length === 30 ? items[29]!.id : null });
});

notifications.post('/read', async (c) => {
  const u = requireUser(c);
  const { upTo } = await parseBody(c, z.object({ upTo: z.number().int().positive().optional() }));
  await c.var.db.prepare(`UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL ${upTo ? 'AND id <= ?' : ''}`).bind(...[c.var.now, u.id, ...(upTo ? [upTo] : [])]).run();
  return c.json({ ok: true });
});

// ======================= Reports & appeals =======================

export const reports = new Hono<AppEnv>();

reports.post('/', async (c) => {
  const u = requireUser(c);
  rateLimit(`report:${u.id}`, 5, c.var.now);
  const body = await parseBody(c, ReportSchema);
  const db = c.var.db;
  const open = await db.prepare("SELECT COUNT(*) AS n FROM reports WHERE reporter_id = ? AND created_at > ?").bind(u.id, c.var.now - 86400_000).first<{ n: number }>();
  if ((open?.n ?? 0) >= 20) fail(ErrorCode.LIMIT_REACHED, 'Daily report limit reached');
  await db
    .prepare("INSERT INTO reports (reporter_id, target_type, target_id, reason, details, created_at) SELECT ?, ?, ?, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM reports WHERE reporter_id = ? AND target_type = ? AND target_id = ? AND status = 'open')")
    .bind(u.id, body.targetType, body.targetId, body.reason, body.details, c.var.now, u.id, body.targetType, body.targetId)
    .run();
  return c.json({ ok: true }, 201);
});

export const appeals = new Hono<AppEnv>();

appeals.get('/', async (c) => {
  const u = requireUser(c);
  const db = c.var.db;
  const [acts, aps] = await db.batch([
    db.prepare('SELECT id, action, reason, until, created_at FROM moderation_actions WHERE target_user_id = ? ORDER BY id DESC LIMIT 20').bind(u.id),
    db.prepare('SELECT id, action_id, text, status, created_at, resolved_at FROM appeals WHERE user_id = ? ORDER BY id DESC LIMIT 20').bind(u.id),
  ]);
  return c.json({ actions: acts!.results, appeals: aps!.results });
});

/** Appeals work even for restricted users (but not banned ones — those appeal via the bot /help). */
appeals.post('/', async (c) => {
  const u = requireUser(c);
  const { actionId, text } = await parseBody(c, AppealSchema);
  const db = c.var.db;
  const act = await db.prepare('SELECT id FROM moderation_actions WHERE id = ? AND target_user_id = ?').bind(actionId, u.id).first();
  if (!act) fail(ErrorCode.NOT_FOUND, 'action not found');
  const tx = new Tx(db, c.var.now);
  tx.sql('INSERT INTO appeals (user_id, action_id, text, created_at) VALUES (?, ?, ?, ?)', u.id, actionId, text, c.var.now);
  await tx.commit({ onUnique: ErrorCode.ALREADY_EXISTS, message: 'You already appealed this decision' });
  return c.json({ ok: true }, 201);
});

// ======================= Interiors (home decoration) =======================

export const interiors = new Hono<AppEnv>();

const DEFAULT_INTERIOR: InteriorData = { wall: 0, floor: 0, light: 1, items: [], visibility: 'private' };

interiors.get('/mine', async (c) => {
  const u = requireUser(c);
  const r = await c.var.db.prepare('SELECT data, visibility FROM interiors WHERE owner_user_id = ? AND slot = 0').bind(u.id).first<{ data: string; visibility: string }>();
  return c.json({ interior: r ? { ...json<InteriorData>(r.data, DEFAULT_INTERIOR), visibility: r.visibility } : DEFAULT_INTERIOR });
});

interiors.put('/mine', async (c) => {
  requireActive(c);
  requireFlag(c, 'interiors');
  const u = requireUser(c);
  const body = await parseBody(c, InteriorSchema);
  const db = c.var.db;
  // Placed furniture must be owned: count per item vs inventory.
  const need = new Map<string, number>();
  const occupied = new Set<string>();
  for (const it of body.items) {
    const def = getItem(it.itemId);
    if (!def || (def.category !== 'decoration' && def.category !== 'furniture')) fail(ErrorCode.BAD_REQUEST, `${it.itemId} is not furniture`);
    const cell = `${it.x}:${it.y}`;
    if (occupied.has(cell)) fail(ErrorCode.BAD_REQUEST, 'Two items in one cell');
    occupied.add(cell);
    need.set(it.itemId, (need.get(it.itemId) ?? 0) + 1);
  }
  if (need.size) {
    const ids = [...need.keys()];
    const have = await db.prepare(`SELECT item_id, qty FROM inventory WHERE owner_type = 'user' AND owner_id = ? AND item_id IN (${ids.map(() => '?').join(',')})`).bind(u.id, ...ids).all<{ item_id: string; qty: number }>();
    const hm = new Map(have.results.map((r) => [r.item_id, r.qty]));
    for (const [id, n] of need) if ((hm.get(id) ?? 0) < n) fail(ErrorCode.INSUFFICIENT_ITEMS, `You own only ${hm.get(id) ?? 0} × ${id}`);
  }
  await db
    .prepare('INSERT INTO interiors (owner_user_id, slot, data, visibility, updated_at) VALUES (?, 0, ?, ?, ?) ON CONFLICT (owner_user_id, slot) DO UPDATE SET data = excluded.data, visibility = excluded.visibility, updated_at = excluded.updated_at')
    .bind(u.id, JSON.stringify(body), body.visibility, c.var.now)
    .run();
  return c.json({ ok: true });
});

interiors.get('/:publicId', async (c) => {
  const db = c.var.db;
  const t = assertFound(await profileByPublicId(db, c.req.param('publicId')), 'player');
  const r = await db.prepare('SELECT data, visibility FROM interiors WHERE owner_user_id = ? AND slot = 0').bind(t.user_id).first<{ data: string; visibility: string }>();
  if (!r) return c.json({ interior: null });
  const rel = await relation(db, c.var.user?.id ?? null, t.user_id);
  const ok = rel === 'self' || r.visibility === 'public' || (r.visibility === 'friends' && rel === 'friends');
  if (!ok) fail(ErrorCode.FORBIDDEN, 'This home is private');
  return c.json({ interior: json<InteriorData>(r.data, DEFAULT_INTERIOR), owner: t.name });
});

