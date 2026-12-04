import type { Context, MiddlewareHandler } from 'hono';
import type { Db } from '@parallel/database';
import { currentEnergy, levelForXp, regenSeconds } from '@parallel/economy';
import { DEFAULT_CONFIG, DEFAULT_FLAGS, ErrorCode, homeRegenPct, perksFor, type BoostKind, type FeatureFlag, type GameConfig, type Perks } from '@parallel/shared';
import type { AppEnv, UserRow } from '../env';
import { ApiError, fail } from './errors';
import { verifySession } from './auth';
import { json } from './game';

// ---------- Config & feature flags (cached per isolate to save D1 reads) ----------

let settingsCache: { at: number; cfg: GameConfig; flags: Record<FeatureFlag, boolean> } | null = null;
const SETTINGS_TTL = 30_000;

export function invalidateSettings() {
  settingsCache = null;
}

export async function loadSettings(db: Db, now: number) {
  if (settingsCache && now - settingsCache.at < SETTINGS_TTL && now >= settingsCache.at) return settingsCache;
  const [cfgRows, flagRows] = await db.batch<{ key: string; value?: string; enabled?: number }>([
    db.prepare('SELECT key, value FROM game_config'),
    db.prepare('SELECT key, enabled FROM feature_flags'),
  ]);
  const cfg: GameConfig = structuredClone(DEFAULT_CONFIG);
  for (const r of cfgRows!.results) {
    if (!(r.key in cfg) || r.value === undefined) continue;
    try {
      (cfg as unknown as Record<string, unknown>)[r.key] = JSON.parse(r.value);
    } catch {
      /* ignore malformed override */
    }
  }
  const flags = { ...DEFAULT_FLAGS };
  for (const r of flagRows!.results) if (r.key in flags) flags[r.key as FeatureFlag] = r.enabled === 1;
  settingsCache = { at: now, cfg, flags };
  return settingsCache;
}

export function requireFlag(c: Context<AppEnv>, flag: FeatureFlag) {
  if (!c.var.flags[flag]) throw new ApiError(ErrorCode.FEATURE_DISABLED, `Feature "${flag}" is disabled`);
}

// ---------- Authentication ----------

interface UserWithRole extends UserRow {
  admin_role: string | null;
}

export const authMiddleware: MiddlewareHandler<AppEnv> = async (c, next) => {
  c.set('user', null);
  c.set('isAdmin', false);
  c.set('adminRole', null);
  const h = c.req.header('authorization');
  if (h?.startsWith('Bearer ') && c.env.SESSION_SECRET) {
    const v = await verifySession(c.env.SESSION_SECRET, h.slice(7).trim(), c.var.now);
    if (v) {
      const u = await c.var.db
        .prepare('SELECT u.*, a.role AS admin_role FROM users u LEFT JOIN admin_roles a ON a.user_id = u.id WHERE u.id = ?')
        .bind(v.userId)
        .first<UserWithRole>();
      if (u && u.session_epoch === v.epoch && u.status !== 'banned') {
        // Admin-panel tokens (kind 'a') only carry admin rights; game tokens never do.
        c.set('user', u);
        if (u.admin_role && v.kind === 'a') {
          c.set('isAdmin', true);
          c.set('adminRole', u.admin_role);
        }
        if (v.kind === 'u' && u.admin_role) c.set('adminRole', u.admin_role);
      }
    }
  }
  await next();
};

export function requireUser(c: Context<AppEnv>): UserRow {
  const u = c.var.user;
  if (!u) throw new ApiError(ErrorCode.UNAUTHORIZED, 'Authentication required');
  return u;
}

/** Blocks mutating actions for restricted users. */
export function requireActive(c: Context<AppEnv>): UserRow {
  const u = requireUser(c);
  if (u.status === 'restricted' && (u.restricted_until === null || u.restricted_until > c.var.now))
    throw new ApiError(ErrorCode.RESTRICTED, 'Your account is temporarily restricted');
  return u;
}

// ---------- Player state ----------

export interface ProfileRow {
  user_id: number;
  public_id: string;
  name: string;
  level: number;
  xp: number;
  energy: number;
  energy_updated_at: number;
  food_day: string | null;
  food_energy: number;
  profession: string | null;
  profession_changed_at: number | null;
  city_id: number | null;
  org_id: number | null;
  title: string | null;
  home_building_id: number | null;
  onboarding_step: number;
  pos_x: number;
  pos_y: number;
  location_building_id: number | null;
  vip_until: number | null;
  /** Paid boosts: kind → end time (ms). */
  boosts: string;
  founder_credits: number;
  supporter: number;
  tainted_period: string | null;
  /** Self-declared 16+ (time declared), null = not declared. */
  age16_at: number | null;
  last_active_at: number;
  created_at: number;
}

export interface TripRow {
  id: number;
  user_id: number;
  mode: string;
  path: string;
  to_building_id: number | null;
  to_x: number;
  to_y: number;
  depart_at: number;
  arrive_at: number;
  status: string;
}

export interface Player {
  user: UserRow;
  profile: ProfileRow;
  trip: TripRow | null;
  ownsHome: boolean;
  /** Energy regen bonus of the best home the player has (percent), when they have one. */
  homeBonusPct: number | null;
}

const ACTIVE_TOUCH_MS = 5 * 60_000;

/** Loads the caller's character, settling a finished trip lazily (server time is authoritative). */
export async function loadPlayer(c: Context<AppEnv>): Promise<Player> {
  const user = requireUser(c);
  const db = c.var.db;
  const now = c.var.now;
  const [pr, tr, home] = await db.batch([
    db.prepare('SELECT * FROM player_profiles WHERE user_id = ?').bind(user.id),
    db.prepare("SELECT * FROM player_trips WHERE user_id = ? AND status = 'active'").bind(user.id),
    // bought home, or a home the player built (its interior row, if furnished)
    db
      .prepare(
        `SELECT i.level, i.renovation, i.decor FROM building_interiors i WHERE i.owner_user_id = ?
         UNION ALL
         SELECT COALESCE(i.level, 1), COALESCE(i.renovation, 0), COALESCE(i.decor, '{}') FROM buildings b LEFT JOIN building_interiors i ON i.building_id = b.id AND i.unit = 0
         WHERE b.owner_type = 'user' AND b.owner_id = ? AND b.type IN ('house', 'cottage', 'apartment_block', 'tower_block') AND b.status = 'active'`,
      )
      .bind(user.id, user.id),
  ]);
  const profile = pr!.results[0] as ProfileRow | undefined;
  if (!profile) throw new ApiError(ErrorCode.NO_CHARACTER, 'Create a character first');
  let trip = (tr!.results[0] as TripRow | undefined) ?? null;
  const stmts = [];
  if (trip && trip.arrive_at <= now) {
    stmts.push(
      db.prepare("UPDATE player_trips SET status = 'arrived' WHERE id = ? AND status = 'active'").bind(trip.id),
      db.prepare('UPDATE player_profiles SET pos_x = ?, pos_y = ?, location_building_id = ?, updated_at = ? WHERE user_id = ?').bind(trip.to_x, trip.to_y, trip.to_building_id, now, user.id),
    );
    profile.pos_x = trip.to_x;
    profile.pos_y = trip.to_y;
    profile.location_building_id = trip.to_building_id;
    trip = null;
  }
  if (now - profile.last_active_at > ACTIVE_TOUCH_MS) {
    stmts.push(db.prepare('UPDATE player_profiles SET last_active_at = ? WHERE user_id = ?').bind(now, user.id));
    profile.last_active_at = now;
  }
  if (stmts.length) await db.batch(stmts);
  profile.level = levelForXp(profile.xp);
  const homes = home!.results as { level: number; renovation: number; decor: string }[];
  const cfg = c.var.cfg;
  const homeBonusPct = homes.length ? Math.max(...homes.map((h) => homeRegenPct(cfg.homeRegenBonusPct, h.level, h.renovation, json<Record<string, string>>(h.decor, {})))) : null;
  return { user, profile, trip, ownsHome: homes.length > 0, homeBonusPct };
}

/** Paid perks active right now (VIP, boosts). */
export function perksOf(c: Context<AppEnv>, p: Player): Perks {
  return perksFor(p.profile.vip_until, json<Partial<Record<BoostKind, number>>>(p.profile.boosts, {}), c.var.now);
}

/** Current energy with the player's max and regen speed (homes and VIP regenerate faster, VIP holds more). */
export function energyNow(c: Context<AppEnv>, p: Player) {
  const cfg = c.var.cfg;
  const perks = perksOf(c, p);
  const max = cfg.energyMax + perks.energyMaxBonus;
  const base = regenSeconds(cfg, p.ownsHome, p.homeBonusPct ?? undefined);
  const regen = perks.regenPct > 0 ? Math.max(5, Math.floor((base * 100) / (100 + perks.regenPct))) : base;
  return { ...currentEnergy({ energy: p.profile.energy, updatedAt: p.profile.energy_updated_at }, c.var.now, max, regen), regen, max };
}

export function requireNotTraveling(p: Player) {
  if (p.trip) fail(ErrorCode.TRAVELING, 'You are on the way');
}

export function requireAt(p: Player, buildingId: number) {
  requireNotTraveling(p);
  if (p.profile.location_building_id !== buildingId) fail(ErrorCode.NOT_AT_LOCATION, 'Go to this building first');
}

// ---------- Rate limiting (per isolate, best effort; D1 guards remain authoritative) ----------

const buckets = new Map<string, { tokens: number; at: number }>();

export function rateLimit(key: string, perMinute: number, now: number) {
  const b = buckets.get(key) ?? { tokens: perMinute, at: now };
  const refill = (Math.max(0, now - b.at) / 60_000) * perMinute;
  b.tokens = Math.min(perMinute, b.tokens + refill);
  b.at = now;
  if (b.tokens < 1) throw new ApiError(ErrorCode.RATE_LIMITED, 'Too many requests, slow down');
  b.tokens -= 1;
  buckets.set(key, b);
  if (buckets.size > 50_000) buckets.clear();
}

export function idempotencyKey(c: Context<AppEnv>, scope: string): string {
  const raw = c.req.header('idempotency-key');
  const user = c.var.user?.id ?? 0;
  if (raw && /^[A-Za-z0-9_-]{8,64}$/.test(raw)) return `${scope}:${user}:${raw}`;
  // Without a client key the operation is still atomic, just not retry-deduplicated.
  return `${scope}:${user}:${c.var.now}:${Math.random().toString(36).slice(2, 10)}`;
}

export async function parseBody<T>(c: Context<AppEnv>, schema: { safeParse(v: unknown): { success: true; data: T } | { success: false; error: { issues: unknown[] } } }): Promise<T> {
  let raw: unknown;
  try {
    const text = await c.req.text();
    if (text.length > 32_768) fail(ErrorCode.BAD_REQUEST, 'Request too large');
    raw = text ? JSON.parse(text) : {};
  } catch (e) {
    if (e instanceof ApiError) throw e;
    fail(ErrorCode.BAD_REQUEST, 'Invalid JSON');
  }
  const r = schema.safeParse(raw);
  if (!r.success) throw new ApiError(ErrorCode.VALIDATION, 'Invalid request', r.error.issues);
  return r.data;
}

export function intParam(c: Context<AppEnv>, name: string): number {
  const v = Number(c.req.param(name));
  if (!Number.isInteger(v) || v <= 0) fail(ErrorCode.BAD_REQUEST, `Invalid ${name}`);
  return v;
}
