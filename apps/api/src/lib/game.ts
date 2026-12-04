/** Cross-cutting game rules: XP, ranking points, seasons, taint (F2P provenance), wallets. */
import type { Db } from '@parallel/database';
import { cappedPoints, levelForXp } from '@parallel/economy';
import { POINT_RULES, periodFor, seasonFor, utcDay, type GameConfig, type PointAction, type SkillId } from '@parallel/shared';
import type { Player } from './context';
import type { Tx, WalletRef } from './tx';

export async function counters(db: Db, userId: number, day: string, actions: string[]): Promise<Record<string, number>> {
  if (actions.length === 0) return {};
  const rows = await db
    .prepare(`SELECT action, count FROM action_counters WHERE user_id = ? AND day = ? AND action IN (${actions.map(() => '?').join(',')})`)
    .bind(userId, day, ...actions)
    .all<{ action: string; count: number }>();
  const out: Record<string, number> = Object.fromEntries(actions.map((a) => [a, 0]));
  for (const r of rows.results) out[r.action] = r.count;
  return out;
}

/** Grants XP (and skill XP), updating stored level; emits a level-up notification. */
export function grantXp(tx: Tx, p: Player, amount: number, skill?: SkillId) {
  if (amount <= 0) return;
  const before = levelForXp(p.profile.xp);
  const xp = p.profile.xp + amount;
  const after = levelForXp(xp);
  tx.sql('UPDATE player_profiles SET xp = xp + ?, level = MAX(level, ?), updated_at = ? WHERE user_id = ?', amount, after, tx.now, p.user.id);
  if (skill)
    tx.sql(
      'INSERT INTO player_skills (user_id, skill, xp) VALUES (?, ?, ?) ON CONFLICT (user_id, skill) DO UPDATE SET xp = xp + excluded.xp',
      p.user.id,
      skill,
      amount,
    );
  if (after > before) tx.notify(p.user.id, 'level_up', { level: after });
  p.profile.xp = xp;
  p.profile.level = after;
}

export interface PointContext {
  profession?: string | null;
}

/**
 * Awards ranking points for a verified useful action, respecting daily caps (counted per action).
 * `countToday` is the number of such actions already done today (read before the transaction).
 */
export function awardPoints(tx: Tx, cfg: GameConfig, p: Player, action: PointAction, countToday: number, ctx: PointContext = {}, multiplier = 1): number {
  const rule = POINT_RULES[action];
  const day = utcDay(tx.now);
  const nth = countToday + 1;
  tx.bump(p.user.id, day, `pts_${action}`);
  const pts = cappedPoints(rule.points, nth, cfg.rankingDailyCaps[rule.capKey] ?? 0) * Math.max(1, Math.floor(multiplier));
  if (pts <= 0) return 0;
  const period = periodFor(tx.now);
  tx.sql('INSERT OR IGNORE INTO ranking_periods (id, starts_at, ends_at) VALUES (?, ?, ?)', period.id, period.startsAt, period.endsAt);
  const tainted = p.profile.tainted_period === period.id;
  const upsert = (category: string, type: 'user' | 'org' | 'city', id: number) =>
    tx.sql(
      `INSERT INTO ranking_scores (period_id, category, subject_type, subject_id, points, updated_at) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (period_id, category, subject_type, subject_id) DO UPDATE SET points = points + excluded.points, updated_at = excluded.updated_at`,
      period.id,
      category,
      type,
      id,
      pts,
      tx.now,
    );
  for (const cat of rule.categories) {
    if (cat === 'f2p' && tainted) continue;
    if (cat === 'professions') {
      if (ctx.profession) upsert(`professions:${ctx.profession}`, 'user', p.user.id);
      continue;
    }
    upsert(cat, 'user', p.user.id);
  }
  if (p.profile.org_id) upsert('organizations', 'org', p.profile.org_id);
  if (p.profile.city_id) upsert('cities', 'city', p.profile.city_id);
  const season = seasonFor(tx.now);
  tx.sql(
    `INSERT INTO season_progress (season_id, user_id, points) VALUES (?, ?, ?)
     ON CONFLICT (season_id, user_id) DO UPDATE SET points = points + excluded.points`,
    season.id,
    p.user.id,
    pts,
  );
  return pts;
}

/** If `fromUser` used purchased advantages this period, value flowing to `toUser` taints them too. */
export function propagateTaint(tx: Tx, fromUser: number, toUser: number) {
  const period = periodFor(tx.now).id;
  tx.sql(
    'UPDATE player_profiles SET tainted_period = ? WHERE user_id = ? AND EXISTS (SELECT 1 FROM player_profiles WHERE user_id = ? AND tainted_period = ?)',
    period,
    toUser,
    fromUser,
    period,
  );
}

export const userWallet = (id: number, kind = 'main'): WalletRef => ({ type: 'user', id, kind });
export const orgWallet = (id: number): WalletRef => ({ type: 'org', id, kind: 'main' });
export const cityWallet = (id: number): WalletRef => ({ type: 'city', id, kind: 'main' });

export async function walletBalance(db: Db, w: WalletRef): Promise<number> {
  const r = await db
    .prepare('SELECT balance FROM wallets WHERE owner_type = ? AND owner_id = ? AND kind = ?')
    .bind(w.type, w.id, w.kind ?? 'main')
    .first<{ balance: number }>();
  return r?.balance ?? 0;
}

export async function itemQty(db: Db, ownerType: string, ownerId: number, itemId: string): Promise<number> {
  const r = await db
    .prepare('SELECT qty FROM inventory WHERE owner_type = ? AND owner_id = ? AND item_id = ?')
    .bind(ownerType, ownerId, itemId)
    .first<{ qty: number }>();
  return r?.qty ?? 0;
}

export function json<T>(s: string | null | undefined, fallback: T): T {
  if (!s) return fallback;
  try {
    return JSON.parse(s) as T;
  } catch {
    return fallback;
  }
}

export async function profileByPublicId(db: Db, publicId: string) {
  return db.prepare('SELECT user_id, public_id, name, city_id, org_id FROM player_profiles WHERE public_id = ?').bind(publicId).first<{
    user_id: number;
    public_id: string;
    name: string;
    city_id: number | null;
    org_id: number | null;
  }>();
}

export async function isBlocked(db: Db, a: number, b: number): Promise<boolean> {
  const r = await db
    .prepare("SELECT 1 AS x FROM friendships WHERE ((user_id = ? AND friend_id = ?) OR (user_id = ? AND friend_id = ?)) AND status = 'blocked' LIMIT 1")
    .bind(a, b, b, a)
    .first();
  return !!r;
}
