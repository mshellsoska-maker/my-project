import { Hono } from 'hono';
import { z } from 'zod';
import { generateTask, scoreTask } from '@parallel/game-engine';
import { ChampionshipSubmitSchema, ErrorCode, PROFESSIONS, SEASON_TRACK, periodFor, previousPeriodId, seasonFor, utcDay, type RankingEntryDTO, type RewardContent, type TaskKind } from '@parallel/shared';
import type { Db } from '@parallel/database';
import type { AppEnv } from '../env';
import { intParam, parseBody, rateLimit, requireActive, requireFlag, requireUser } from '../lib/context';
import { assertFound, fail } from '../lib/errors';
import { json, userWallet } from '../lib/game';
import { MINT, Tx } from '../lib/tx';
import { applyReward } from '../services/rewards';
import { closeDuePeriods, finalizeChampionships } from '../services/periods';

const BOARD_CATEGORIES = ['global', 'f2p', 'supporters', 'business', 'builders', 'organizations', 'cities'] as const;
const CategorySchema = z.union([z.enum(BOARD_CATEGORIES), z.string().regex(/^professions:[a-z_]{2,30}$/)]);

function validCategory(cat: string): boolean {
  if (CategorySchema.safeParse(cat).success === false) return false;
  if (cat.startsWith('professions:')) return PROFESSIONS.some((p) => `professions:${p.id}` === cat);
  return true;
}

/** Lazy housekeeping on ranking reads (cron does the same; both idempotent). */
async function housekeeping(db: Db, now: number, realPrizes: boolean) {
  await closeDuePeriods(db, now);
  await finalizeChampionships(db, now, realPrizes);
}

interface LiveRow {
  subject_type: 'user' | 'org' | 'city';
  subject_id: number;
  points: number;
  name: string | null;
  public_id: string | null;
  appearance: string | null;
}

async function liveBoard(db: Db, periodId: string, category: string, limit: number): Promise<RankingEntryDTO[]> {
  const base = category === 'supporters' ? 'global' : category;
  const rows = await db
    .prepare(
      `SELECT s.subject_type, s.subject_id, s.points,
        CASE s.subject_type WHEN 'user' THEN p.name WHEN 'org' THEN (SELECT name FROM organizations WHERE id = s.subject_id) ELSE (SELECT name FROM cities WHERE id = s.subject_id) END AS name,
        p.public_id, (SELECT data FROM character_appearance WHERE user_id = s.subject_id AND s.subject_type = 'user') AS appearance
       FROM ranking_scores s LEFT JOIN player_profiles p ON s.subject_type = 'user' AND p.user_id = s.subject_id
       LEFT JOIN users u ON s.subject_type = 'user' AND u.id = s.subject_id
       WHERE s.period_id = ? AND s.category = ? AND s.points > 0 AND COALESCE(u.status, 'active') <> 'banned'
         ${category === 'f2p' ? 'AND COALESCE(p.tainted_period, \'\') <> s.period_id' : ''}
         ${category === 'supporters' ? 'AND p.supporter = 1' : ''}
       ORDER BY s.points DESC, s.updated_at ASC, s.subject_id ASC LIMIT ?`,
    )
    .bind(periodId, base, limit)
    .all<LiveRow>();
  return rows.results.map((r, i) => ({
    rank: i + 1,
    subjectType: r.subject_type,
    subjectId: r.subject_type === 'user' ? 0 : r.subject_id,
    publicId: r.public_id,
    name: r.name ?? '?',
    points: r.points,
    appearance: r.appearance ? json(r.appearance, undefined) : undefined,
  }));
}

export const rankings = new Hono<AppEnv>();

rankings.get('/', async (c) => {
  const db = c.var.db;
  const now = c.var.now;
  await housekeeping(db, now, c.var.flags.real_prizes);
  const category = c.req.query('category') ?? 'global';
  if (!validCategory(category)) fail(ErrorCode.BAD_REQUEST, 'Unknown category');
  const period = periodFor(now);
  const items = await liveBoard(db, period.id, category, 100);
  let me: { rank: number | null; points: number } | null = null;
  const u = c.var.user;
  if (u && !['organizations', 'cities'].includes(category)) {
    const base = category === 'supporters' ? 'global' : category;
    const mine = await db.prepare("SELECT points, updated_at FROM ranking_scores WHERE period_id = ? AND category = ? AND subject_type = 'user' AND subject_id = ?").bind(period.id, base, u.id).first<{ points: number; updated_at: number }>();
    if (mine) {
      const ahead = await db
        .prepare("SELECT COUNT(*) AS n FROM ranking_scores WHERE period_id = ? AND category = ? AND subject_type = 'user' AND (points > ? OR (points = ? AND updated_at < ?))")
        .bind(period.id, base, mine.points, mine.points, mine.updated_at)
        .first<{ n: number }>();
      me = { rank: (ahead?.n ?? 0) + 1, points: mine.points };
    } else me = { rank: null, points: 0 };
  }
  return c.json({ period: { ...period, previous: previousPeriodId(period.id) }, category, items, me, serverTime: now });
});

rankings.get('/archive', async (c) => {
  const rows = await c.var.db.prepare("SELECT id, starts_at, ends_at, closed_at FROM ranking_periods WHERE status = 'closed' ORDER BY id DESC LIMIT 24").all();
  return c.json({ periods: rows.results });
});

rankings.get('/archive/:periodId', async (c) => {
  const periodId = c.req.param('periodId');
  if (!/^\d{4}-\d{2}$/.test(periodId)) fail(ErrorCode.BAD_REQUEST, 'Bad period');
  const category = c.req.query('category') ?? 'global';
  if (!validCategory(category)) fail(ErrorCode.BAD_REQUEST, 'Unknown category');
  const rows = await c.var.db
    .prepare(
      `SELECT s.rank, s.subject_type, s.name, s.points, s.flagged, CASE s.subject_type WHEN 'user' THEN (SELECT public_id FROM player_profiles WHERE user_id = s.subject_id) END AS public_id
       FROM ranking_snapshots s WHERE s.period_id = ? AND s.category = ? ORDER BY s.rank LIMIT 100`,
    )
    .bind(periodId, category)
    .all();
  return c.json({ periodId, category, items: rows.results });
});

rankings.get('/hall-of-fame', async (c) => {
  const rows = await c.var.db
    .prepare(
      `SELECT s.period_id, s.category, s.name, s.points, CASE s.subject_type WHEN 'user' THEN (SELECT public_id FROM player_profiles WHERE user_id = s.subject_id) END AS public_id
       FROM ranking_snapshots s WHERE s.rank = 1 AND s.category IN ('global', 'f2p', 'business', 'builders', 'organizations', 'cities') ORDER BY s.period_id DESC, s.category LIMIT 120`,
    )
    .all();
  const champs = await c.var.db
    .prepare('SELECT c.id, c.title, c.ends_at, p.name, p.public_id, r.score FROM championship_results r JOIN championships c ON c.id = r.championship_id JOIN player_profiles p ON p.user_id = r.user_id WHERE r.rank = 1 ORDER BY c.ends_at DESC LIMIT 30')
    .all();
  return c.json({ monthly: rows.results, championships: champs.results });
});

// ---------- Seasons ----------

export const seasons = new Hono<AppEnv>();

seasons.get('/current', async (c) => {
  const db = c.var.db;
  const s = seasonFor(c.var.now);
  const u = c.var.user;
  const [prog, top, events] = await db.batch([
    db.prepare('SELECT points, claimed_tiers FROM season_progress WHERE season_id = ? AND user_id = ?').bind(s.id, u?.id ?? 0),
    db.prepare('SELECT p.name, p.public_id, sp.points FROM season_progress sp JOIN player_profiles p ON p.user_id = sp.user_id JOIN users u ON u.id = sp.user_id AND u.status <> \'banned\' WHERE sp.season_id = ? ORDER BY sp.points DESC, sp.user_id LIMIT 50').bind(s.id),
    db.prepare('SELECT kind, title, starts_at, ends_at, data FROM season_events WHERE season_id = ? ORDER BY starts_at').bind(s.id),
  ]);
  const mine = (prog!.results[0] as { points: number; claimed_tiers: number } | undefined) ?? { points: 0, claimed_tiers: 0 };
  return c.json({ season: s, track: SEASON_TRACK, progress: mine, top: top!.results, events: events!.results, serverTime: c.var.now });
});

/** Claims the next free-track tier (sequential; guarded so double-claim is impossible). */
seasons.post('/claim', async (c) => {
  requireActive(c);
  const u = requireUser(c);
  const db = c.var.db;
  const now = c.var.now;
  const s = seasonFor(now);
  const prog = await db.prepare('SELECT points, claimed_tiers FROM season_progress WHERE season_id = ? AND user_id = ?').bind(s.id, u.id).first<{ points: number; claimed_tiers: number }>();
  const tierIdx = prog?.claimed_tiers ?? 0;
  const tier = SEASON_TRACK[tierIdx];
  if (!prog || !tier) return fail(ErrorCode.INVALID_STATE, 'Nothing to claim');
  if (prog.points < tier.points) fail(ErrorCode.INVALID_STATE, `Reach ${tier.points} season points first`);
  const key = `season:${s.id}:${u.id}:${tierIdx}`;
  const tx = new Tx(db, now);
  tx.sql('UPDATE season_progress SET claimed_tiers = claimed_tiers + 1 WHERE season_id = ? AND user_id = ? AND claimed_tiers = ? AND points >= ?', s.id, u.id, tierIdx, tier.points).assertChanged();
  tx.sql("INSERT INTO reward_claims (idempotency_key, source_type, source_ref, user_id, reward_type, content, status, created_at, granted_at) VALUES (?, 'season', ?, ?, 'virtual', ?, 'granted', ?, ?)", key, `${s.id}:${tierIdx}`, u.id, JSON.stringify(tier.reward), now, now);
  if (tier.reward.pc) tx.transfer({ from: MINT, to: userWallet(u.id), amount: tier.reward.pc, type: 'season_reward', key, provenance: 'reward' });
  for (const [itemId, qty] of Object.entries(tier.reward.items ?? {})) tx.addItem({ type: 'user', id: u.id }, itemId, qty, 'reward');
  await tx.commit({ onAssert: ErrorCode.CONFLICT, onUnique: ErrorCode.CONFLICT, message: 'Already claimed' });
  return c.json({ tier: tierIdx, reward: tier.reward });
});

// ---------- Rewards ----------

export const rewards = new Hono<AppEnv>();

rewards.get('/', async (c) => {
  const u = requireUser(c);
  const rows = await c.var.db.prepare('SELECT id, source_type, source_ref, period_id, category, rank, reward_type, content, status, created_at, granted_at FROM reward_claims WHERE user_id = ? ORDER BY id DESC LIMIT 50').bind(u.id).all<{ content: string }>();
  return c.json({ items: rows.results.map((r) => ({ ...r, content: json(r.content, {}) })) });
});

rewards.post('/:id/claim', async (c) => {
  requireActive(c);
  const u = requireUser(c);
  const id = intParam(c, 'id');
  const r = assertFound(await c.var.db.prepare("SELECT id, content, status, reward_type FROM reward_claims WHERE id = ? AND user_id = ?").bind(id, u.id).first<{ id: number; content: string; status: string; reward_type: string }>(), 'reward');
  if (r.reward_type !== 'virtual' || r.status !== 'pending') fail(ErrorCode.INVALID_STATE, 'This reward cannot be claimed here');
  const tx = new Tx(c.var.db, c.var.now);
  applyReward(tx, u.id, r.id, json<RewardContent>(r.content, {}), `reward:${r.id}`);
  await tx.commit({ onAssert: ErrorCode.CONFLICT, onUnique: ErrorCode.CONFLICT, message: 'Already claimed' });
  return c.json({ ok: true });
});

// ---------- Championships (equal start: everyone solves the same seeded tasks) ----------

export const championships = new Hono<AppEnv>();

interface ChampFull {
  id: number;
  title: string;
  kind: TaskKind;
  seed: number;
  rules: string;
  starts_at: number;
  ends_at: number;
  status: string;
  prize_id: number | null;
}

interface ChampRules {
  attemptsPerDay?: number;
  difficulty?: number;
  rewards?: { from: number; to: number; reward: RewardContent }[];
}

/** Attempt n of day d uses the same puzzle for every participant. */
const attemptSeed = (seed: number, day: string, n: number) => (seed ^ (Number(day.replace(/-/g, '')) * 131 + n * 7919)) >>> 1;

championships.get('/', async (c) => {
  await finalizeChampionships(c.var.db, c.var.now, c.var.flags.real_prizes);
  const rows = await c.var.db.prepare("SELECT c.id, c.title, c.kind, c.rules, c.starts_at, c.ends_at, c.status, (SELECT COUNT(*) FROM championship_entries WHERE championship_id = c.id) AS participants FROM championships c WHERE c.status IN ('scheduled', 'active', 'finished') ORDER BY c.starts_at DESC LIMIT 20").all<{ rules: string }>();
  return c.json({ items: rows.results.map((r) => ({ ...r, rules: json(r.rules, {}) })) });
});

championships.get('/:id', async (c) => {
  const db = c.var.db;
  const id = intParam(c, 'id');
  const ch = assertFound(await db.prepare('SELECT * FROM championships WHERE id = ?').bind(id).first<ChampFull>(), 'championship');
  const board =
    ch.status === 'finished'
      ? await db.prepare('SELECT r.rank, p.name, p.public_id, r.score FROM championship_results r JOIN player_profiles p ON p.user_id = r.user_id WHERE r.championship_id = ? ORDER BY r.rank LIMIT 100').bind(id).all()
      : await db.prepare('SELECT p.name, p.public_id, e.score FROM championship_entries e JOIN player_profiles p ON p.user_id = e.user_id WHERE e.championship_id = ? AND e.score > 0 ORDER BY e.score DESC, e.updated_at ASC LIMIT 100').bind(id).all();
  const u = c.var.user;
  const mine = u ? await db.prepare('SELECT score, attempts FROM championship_entries WHERE championship_id = ? AND user_id = ?').bind(id, u.id).first() : null;
  return c.json({ championship: { ...ch, seed: undefined, rules: json(ch.rules, {}) }, board: board.results, mine });
});

/** Returns the current attempt's puzzle (identical for all players). Counting attempts happens on submit. */
championships.get('/:id/task', async (c) => {
  const u = requireUser(c);
  const db = c.var.db;
  const ch = assertFound(await db.prepare('SELECT * FROM championships WHERE id = ?').bind(intParam(c, 'id')).first<ChampFull>(), 'championship');
  if (ch.status !== 'active' || c.var.now >= ch.ends_at || c.var.now < ch.starts_at) fail(ErrorCode.INVALID_STATE, 'The championship is not running');
  const rules = json<ChampRules>(ch.rules, {});
  const day = utcDay(c.var.now);
  const used = (await db.prepare('SELECT n FROM action_counters WHERE user_id = ? AND day = ? AND action = ?').bind(u.id, day, `champ_${ch.id}`).first<{ n: number }>())?.n ?? 0;
  const max = rules.attemptsPerDay ?? 3;
  if (used >= max) return c.json({ task: null, attemptsLeft: 0 });
  return c.json({ task: { kind: ch.kind, payload: generateTask(ch.kind, attemptSeed(ch.seed, day, used), rules.difficulty ?? 3) }, attempt: used, attemptsLeft: max - used });
});

championships.post('/:id/submit', async (c) => {
  requireFlag(c, 'championships');
  requireActive(c);
  const u = requireUser(c);
  rateLimit(`champ:${u.id}`, 10, c.var.now);
  const { answer } = await parseBody(c, ChampionshipSubmitSchema.extend({ attempt: z.number().int().min(0).max(50) }));
  const body = await c.req.json<{ attempt: number }>();
  const db = c.var.db;
  const now = c.var.now;
  const ch = assertFound(await db.prepare('SELECT * FROM championships WHERE id = ?').bind(intParam(c, 'id')).first<ChampFull>(), 'championship');
  if (ch.status !== 'active' || now >= ch.ends_at || now < ch.starts_at) fail(ErrorCode.INVALID_STATE, 'The championship is not running');
  const rules = json<ChampRules>(ch.rules, {});
  const day = utcDay(now);
  const max = rules.attemptsPerDay ?? 3;
  const score = Math.round(scoreTask(ch.kind, generateTask(ch.kind, attemptSeed(ch.seed, day, body.attempt), rules.difficulty ?? 3), answer) * 1000);
  const tx = new Tx(db, now);
  // Attempt counter must equal the attempt the client solved (no replays, no skipping) and stay below the daily limit.
  tx.assert("COALESCE((SELECT n FROM action_counters WHERE user_id = ? AND day = ? AND action = ?), 0) = ? AND ? < ?", u.id, day, `champ_${ch.id}`, body.attempt, body.attempt, max);
  tx.bump(u.id, day, `champ_${ch.id}`);
  tx.sql(
    `INSERT INTO championship_entries (championship_id, user_id, score, attempts, best_answer, updated_at) VALUES (?, ?, ?, 1, ?, ?)
     ON CONFLICT (championship_id, user_id) DO UPDATE SET attempts = attempts + 1,
       best_answer = CASE WHEN excluded.score > score THEN excluded.best_answer ELSE best_answer END,
       updated_at = CASE WHEN excluded.score > score THEN excluded.updated_at ELSE updated_at END,
       score = MAX(score, excluded.score)`,
    ch.id, u.id, score, JSON.stringify(answer), now,
  );
  await tx.commit({ onAssert: ErrorCode.CONFLICT, message: 'This attempt was already used or no attempts left today' });
  return c.json({ score, attemptsLeft: Math.max(0, max - body.attempt - 1) });
});
