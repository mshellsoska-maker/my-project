import { Hono, type Context } from 'hono';
import { z } from 'zod';
import { energyFullAt, levelForXp, professionLevel, xpForLevel } from '@parallel/economy';
import {
  AppearanceSchema,
  CreateCharacterSchema,
  DEFAULT_APPEARANCE,
  ErrorCode,
  FREE_STYLES,
  NOVA_CITY,
  SPAWN_POINT,
  PlayerNameSchema,
  SettingsSchema,
  getItem,
  perksFor,
  type Appearance,
  type MeDTO,
  type PlayerSettings,
  type ProfileDTO,
  type TripDTO,
  type WearSlot,
} from '@parallel/shared';
import type { Db } from '@parallel/database';
import type { AppEnv } from '../env';
import { publicId } from '../lib/auth';
import { energyNow, loadPlayer, parseBody, perksOf, requireActive, requireUser, type Player, type TripRow } from '../lib/context';
import { fail } from '../lib/errors';
import { json, userWallet } from '../lib/game';
import { MINT, Tx } from '../lib/tx';
import { entranceOf, statusLookup } from '../lib/world';
import { grantPendingRewards } from '../services/rewards';
import { unreadChatsStmt } from './chat';

export const me = new Hono<AppEnv>();

const RESERVED = ['admin', 'administrator', 'moderator', 'system', 'parallel', 'telegram', 'support', 'official', 'nova city', 'npc'];

export const DEFAULT_SETTINGS: PlayerSettings = {
  language: 'en',
  privacy: 'public',
  showSupporter: true,
  notifications: { construction: true, trades: true, organizations: true, rewards: true, seasons: true, production: true },
  graphics: 'auto',
  sound: true,
  music: false,
  reducedMotion: false,
};

export function tripDTO(t: TripRow | null): TripDTO | null {
  if (!t) return null;
  return { id: t.id, mode: t.mode as TripDTO['mode'], path: json<[number, number][]>(t.path, []), departAt: t.depart_at, arriveAt: t.arrive_at, toBuildingId: t.to_building_id };
}

/** Styles the player may wear: free styles + styles unlocked by owned wearable items. */
export async function allowedStyles(db: Db, userId: number): Promise<Record<WearSlot, Set<string>>> {
  const out = Object.fromEntries(Object.entries(FREE_STYLES).map(([k, v]) => [k, new Set(v)])) as Record<WearSlot, Set<string>>;
  const rows = await db.prepare("SELECT item_id FROM inventory WHERE owner_type = 'user' AND owner_id = ? AND qty > 0").bind(userId).all<{ item_id: string }>();
  for (const r of rows.results) {
    const w = getItem(r.item_id)?.wear;
    if (w) out[w.slot].add(w.style);
  }
  return out;
}

export async function validateAppearance(db: Db, userId: number | null, a: Appearance) {
  const allowed = userId === null ? (Object.fromEntries(Object.entries(FREE_STYLES).map(([k, v]) => [k, new Set(v)])) as Record<WearSlot, Set<string>>) : await allowedStyles(db, userId);
  const checks: [WearSlot, string][] = [
    ['hair', a.hair],
    ['top', a.top],
    ['bottom', a.bottom],
    ['shoes', a.shoes],
    ['hat', a.hat],
    ['glasses', a.glasses],
    ['accessory', a.accessory],
  ];
  for (const [slot, style] of checks) if (!allowed[slot].has(style)) fail(ErrorCode.VALIDATION, `Style "${style}" is not available for ${slot}`);
}

export async function profileDTO(c: Context<AppEnv>, p: Player): Promise<ProfileDTO> {
  const db = c.var.db;
  const [app, prof] = await db.batch([
    db.prepare('SELECT data FROM character_appearance WHERE user_id = ?').bind(p.user.id),
    db.prepare('SELECT xp FROM player_professions WHERE user_id = ? AND profession = ?').bind(p.user.id, p.profile.profession ?? ''),
  ]);
  const e = energyNow(c, p);
  const level = levelForXp(p.profile.xp);
  return {
    publicId: p.profile.public_id,
    name: p.profile.name,
    level,
    xp: p.profile.xp,
    xpForCurrent: xpForLevel(level),
    xpForNext: xpForLevel(level + 1),
    energy: e.energy,
    energyMax: e.max,
    energyRegenSeconds: e.regen,
    energyFullAt: energyFullAt({ energy: e.energy, updatedAt: e.updatedAt }, e.max, e.regen),
    profession: p.profile.profession,
    professionLevel: professionLevel(((prof!.results[0] as { xp?: number } | undefined)?.xp ?? 0)),
    cityId: p.profile.city_id,
    orgId: p.profile.org_id,
    title: p.profile.title,
    appearance: json<Appearance>((app!.results[0] as { data?: string } | undefined)?.data, DEFAULT_APPEARANCE),
    location: { x: p.profile.pos_x, y: p.profile.pos_y, buildingId: p.profile.location_building_id },
    homeBuildingId: p.profile.home_building_id,
    onboardingStep: p.profile.onboarding_step,
    vipUntil: p.profile.vip_until,
    boosts: perksOf(c, p).boosts,
    founderCredits: p.profile.founder_credits ?? 0,
    supporter: p.profile.supporter === 1,
    createdAt: p.profile.created_at,
  };
}

me.get('/', async (c) => {
  const user = requireUser(c);
  const db = c.var.db;
  const hasProfile = await db.prepare('SELECT 1 AS x FROM player_profiles WHERE user_id = ?').bind(user.id).first();
  if (hasProfile) await grantPendingRewards(db, c.var.now, user.id, 3);
  const [settingsRow, wallets, unread, pending, chats] = await db.batch([
    db.prepare('SELECT data FROM player_settings WHERE user_id = ?').bind(user.id),
    db.prepare("SELECT kind, balance FROM wallets WHERE owner_type = 'user' AND owner_id = ?").bind(user.id),
    db.prepare('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND read_at IS NULL').bind(user.id),
    db.prepare("SELECT COUNT(*) AS n FROM reward_claims WHERE user_id = ? AND status IN ('pending', 'review')").bind(user.id),
    unreadChatsStmt(db, user.id),
  ]);
  let profile: ProfileDTO | null = null;
  let trip: TripDTO | null = null;
  let age16 = false;
  if (hasProfile) {
    const p = await loadPlayer(c);
    profile = await profileDTO(c, p);
    trip = tripDTO(p.trip);
    age16 = p.profile.age16_at !== null;
  }
  const w = Object.fromEntries((wallets!.results as { kind: string; balance: number }[]).map((r) => [r.kind, r.balance]));
  const body: MeDTO = {
    user: { id: user.id, isAdmin: !!c.var.adminRole, status: user.status },
    profile,
    wallet: profile ? { balance: w.main ?? 0, savings: w.savings ?? 0 } : null,
    settings: { ...DEFAULT_SETTINGS, ...json<PlayerSettings>((settingsRow!.results[0] as { data?: string } | undefined)?.data, {}), age16 },
    trip,
    flags: c.var.flags,
    teleport: c.var.cfg.teleportTravel === 1,
    serverTime: c.var.now,
    unreadNotifications: (unread!.results[0] as { n: number }).n,
    pendingRewards: (pending!.results[0] as { n: number }).n,
    unreadChats: age16 ? (chats!.results[0] as { n: number }).n : 0,
  };
  return c.json(body);
});

me.put('/settings', async (c) => {
  const user = requireUser(c);
  const { age16, ...patch } = await parseBody(c, SettingsSchema);
  const db = c.var.db;
  const [row, prof] = await db.batch<{ data?: string; age16_at?: number | null }>([
    db.prepare('SELECT data FROM player_settings WHERE user_id = ?').bind(user.id),
    db.prepare('SELECT age16_at FROM player_profiles WHERE user_id = ?').bind(user.id),
  ]);
  const cur = { ...DEFAULT_SETTINGS, ...json<PlayerSettings>(row!.results[0]?.data, {}) };
  delete cur.age16;
  const next: PlayerSettings = { ...cur, ...patch, notifications: { ...cur.notifications, ...(patch.notifications ?? {}) } };
  const p = prof!.results[0];
  let declared = p?.age16_at !== null && p?.age16_at !== undefined;
  const tx = new Tx(db, c.var.now);
  tx.sql('INSERT INTO player_settings (user_id, data, updated_at) VALUES (?, ?, ?) ON CONFLICT (user_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at', user.id, JSON.stringify(next), c.var.now);
  // 16+ is a self-declaration (not verified). It lives on the profile so chat checks can read it in SQL; clearing it
  // turns private chat off for this player. Each change is kept in the audit log.
  if (age16 !== undefined && p && age16 !== declared) {
    if (age16) requireActive(c);
    tx.sql('UPDATE player_profiles SET age16_at = ? WHERE user_id = ?', age16 ? c.var.now : null, user.id);
    tx.audit(user.id, age16 ? 'chat.age16_declared' : 'chat.age16_cleared', 'user', user.id);
    declared = age16;
  }
  await tx.commit();
  return c.json({ settings: { ...next, age16: declared } });
});

me.post('/onboarding', async (c) => {
  const user = requireUser(c);
  const { step } = await parseBody(c, z.object({ step: z.number().int().min(0).max(100) }));
  await c.var.db.prepare('UPDATE player_profiles SET onboarding_step = MAX(onboarding_step, ?) WHERE user_id = ?').bind(step, user.id).run();
  return c.json({ ok: true });
});

// ---------------- Characters ----------------

export const characters = new Hono<AppEnv>();

characters.post('/', async (c) => {
  const user = requireActive(c);
  const body = await parseBody(c, CreateCharacterSchema);
  const db = c.var.db;
  const now = c.var.now;
  const cfg = c.var.cfg;
  const name = body.name.trim();
  if (RESERVED.includes(name.toLowerCase())) fail(ErrorCode.INVALID_NAME, 'This name is reserved');
  await validateAppearance(db, null, body.appearance);
  const [existing, taken, homes] = await db.batch([
    db.prepare('SELECT 1 AS x FROM player_profiles WHERE user_id = ?').bind(user.id),
    db.prepare('SELECT 1 AS x FROM player_profiles WHERE name_lower = ?').bind(name.toLowerCase()),
    db.prepare("SELECT id, x, y, w, d FROM buildings WHERE type = 'apartment_sys' AND owner_type = 'system' ORDER BY id"),
  ]);
  if (existing!.results.length) fail(ErrorCode.ALREADY_EXISTS, 'Character already exists');
  if (taken!.results.length) fail(ErrorCode.NAME_TAKEN, 'This name is taken');
  const homeList = homes!.results as { id: number; x: number; y: number; w: number; d: number }[];
  const home = homeList[user.id % Math.max(1, homeList.length)];
  let pos: [number, number] = [SPAWN_POINT[0], SPAWN_POINT[1]];
  if (home) pos = entranceOf(home, await statusLookup(db, 0, 0, 1, 1));
  const settings = { ...DEFAULT_SETTINGS, language: body.language };
  const pid = publicId();
  const tx = new Tx(db, now);
  tx.sql(
    `INSERT INTO player_profiles (user_id, public_id, name, name_lower, energy, energy_updated_at, city_id, home_building_id, onboarding_step,
      pos_x, pos_y, location_building_id, last_active_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?)`,
    user.id, pid, name, name.toLowerCase(), cfg.energyMax, now, NOVA_CITY.id, home?.id ?? null, pos[0], pos[1], home?.id ?? null, now, now, now,
  );
  tx.sql('INSERT INTO character_appearance (user_id, data, updated_at) VALUES (?, ?, ?)', user.id, JSON.stringify(body.appearance), now);
  tx.sql('INSERT OR REPLACE INTO player_settings (user_id, data, updated_at) VALUES (?, ?, ?)', user.id, JSON.stringify(settings), now);
  tx.sql("INSERT INTO wallets (owner_type, owner_id, kind, balance, created_at) VALUES ('user', ?, 'main', 0, ?), ('user', ?, 'savings', 0, ?)", user.id, now, user.id, now);
  tx.transfer({ from: MINT, to: userWallet(user.id), amount: cfg.startingBalance, type: 'starting_grant', key: `start:${user.id}`, provenance: 'system' });
  tx.addItem({ type: 'user', id: user.id }, 'bread', 3, 'system');
  tx.addItem({ type: 'user', id: user.id }, 'coffee', 2, 'system');
  tx.sql("INSERT OR IGNORE INTO city_members (user_id, city_id, role, joined_at) VALUES (?, ?, 'citizen', ?)", user.id, NOVA_CITY.id, now);
  tx.sql('UPDATE cities SET population = population + 1 WHERE id = ?', NOVA_CITY.id);
  tx.sql("INSERT INTO analytics_daily (day, metric, value) VALUES (?, 'registrations', 1) ON CONFLICT (day, metric) DO UPDATE SET value = value + 1", new Date(now).toISOString().slice(0, 10));
  tx.notify(user.id, 'welcome', { name });
  await tx.commit({ onUnique: ErrorCode.NAME_TAKEN, message: 'Name or id already taken, try again' });
  return c.json({ ok: true, publicId: pid }, 201);
});

characters.put('/appearance', async (c) => {
  const user = requireActive(c);
  const { appearance } = await parseBody(c, z.object({ appearance: AppearanceSchema }));
  await validateAppearance(c.var.db, user.id, appearance);
  const r = await c.var.db.prepare('UPDATE character_appearance SET data = ?, updated_at = ? WHERE user_id = ?').bind(JSON.stringify(appearance), c.var.now, user.id).run();
  if (!r.meta.changes) fail(ErrorCode.NO_CHARACTER);
  return c.json({ appearance });
});

characters.put('/name', async (c) => {
  const user = requireActive(c);
  const { name } = await parseBody(c, z.object({ name: PlayerNameSchema }));
  if (RESERVED.includes(name.toLowerCase())) fail(ErrorCode.INVALID_NAME, 'This name is reserved');
  const tx = new Tx(c.var.db, c.var.now);
  // One rename per 30 days.
  tx.sql('UPDATE player_profiles SET name = ?, name_lower = ?, updated_at = ? WHERE user_id = ? AND NOT EXISTS (SELECT 1 FROM action_counters WHERE user_id = ? AND action = ? AND day > ?)',
    name, name.toLowerCase(), c.var.now, user.id, user.id, 'rename', new Date(c.var.now - 30 * 86400_000).toISOString().slice(0, 10)).assertChanged();
  tx.bump(user.id, new Date(c.var.now).toISOString().slice(0, 10), 'rename');
  await tx.commit({ onUnique: ErrorCode.NAME_TAKEN, onAssert: ErrorCode.LIMIT_REACHED, message: 'You can rename once per 30 days' });
  return c.json({ name });
});

characters.get('/outfits', async (c) => {
  const user = requireUser(c);
  const rows = await c.var.db.prepare('SELECT id, name, data, created_at FROM saved_outfits WHERE user_id = ? ORDER BY id').bind(user.id).all<{ id: number; name: string; data: string; created_at: number }>();
  return c.json({ items: rows.results.map((r) => ({ id: r.id, name: r.name, appearance: json(r.data, DEFAULT_APPEARANCE), createdAt: r.created_at })) });
});

characters.post('/outfits', async (c) => {
  const user = requireActive(c);
  const body = await parseBody(c, z.object({ name: z.string().trim().min(1).max(24), appearance: AppearanceSchema }));
  const db = c.var.db;
  const [count, vip] = await db.batch([
    db.prepare('SELECT COUNT(*) AS n FROM saved_outfits WHERE user_id = ?').bind(user.id),
    db.prepare('SELECT vip_until, boosts FROM player_profiles WHERE user_id = ?').bind(user.id),
  ]);
  const pr = vip!.results[0] as { vip_until: number | null; boosts: string } | undefined;
  const limit = perksFor(pr?.vip_until, json(pr?.boosts, {}), c.var.now).outfitSlots;
  if ((count!.results[0] as { n: number }).n >= limit) fail(ErrorCode.LIMIT_REACHED, `Up to ${limit} outfits`);
  await db.prepare('INSERT INTO saved_outfits (user_id, name, data, created_at) VALUES (?, ?, ?, ?)').bind(user.id, body.name, JSON.stringify(body.appearance), c.var.now).run();
  return c.json({ ok: true }, 201);
});

characters.delete('/outfits/:id', async (c) => {
  const user = requireUser(c);
  await c.var.db.prepare('DELETE FROM saved_outfits WHERE id = ? AND user_id = ?').bind(Number(c.req.param('id')), user.id).run();
  return c.json({ ok: true });
});
