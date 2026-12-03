/**
 * Monthly ranking period close and championship finalization.
 * Each close is ONE atomic batch of a handful of set-based statements (D1 query budget safe),
 * guarded by a status transition so running it twice (cron + lazy) is harmless.
 */
import type { Db } from '@parallel/database';
import { Tx } from '../lib/tx';

export const SNAPSHOT_DEPTH = 100;

const NAME_SQL = `CASE s.subject_type
  WHEN 'user' THEN (SELECT name FROM player_profiles WHERE user_id = s.subject_id)
  WHEN 'org' THEN (SELECT name FROM organizations WHERE id = s.subject_id)
  ELSE (SELECT name FROM cities WHERE id = s.subject_id) END`;

/** Users excluded from public results (banned) and flagged ones (restricted → rewards go to manual review). */
const ELIGIBLE = `(s.subject_type <> 'user' OR NOT EXISTS (SELECT 1 FROM users u WHERE u.id = s.subject_id AND u.status = 'banned'))`;
const FLAGGED = `CASE WHEN s.subject_type = 'user' AND EXISTS (SELECT 1 FROM users u WHERE u.id = s.subject_id AND u.status <> 'active') THEN 1 ELSE 0 END`;

export async function closePeriod(db: Db, now: number, periodId: string): Promise<boolean> {
  const tx = new Tx(db, now);
  tx.sql("UPDATE ranking_periods SET status = 'closed', closed_at = ? WHERE id = ? AND status = 'open' AND ends_at <= ?", now, periodId, now).assertChanged();
  // Regular categories (f2p additionally excludes accounts that became "supported" during the period).
  tx.sql(
    `INSERT INTO ranking_snapshots (period_id, category, rank, subject_type, subject_id, name, points, flagged)
     SELECT period_id, category, rnk, subject_type, subject_id, nm, points, flg FROM (
       SELECT s.period_id, s.category, ROW_NUMBER() OVER (PARTITION BY s.category ORDER BY s.points DESC, s.updated_at ASC, s.subject_id ASC) AS rnk,
              s.subject_type, s.subject_id, COALESCE(${NAME_SQL}, '?') AS nm, s.points, ${FLAGGED} AS flg
       FROM ranking_scores s
       WHERE s.period_id = ? AND s.points > 0 AND ${ELIGIBLE}
         AND (s.category <> 'f2p' OR NOT EXISTS (SELECT 1 FROM player_profiles pp WHERE pp.user_id = s.subject_id AND pp.tainted_period = s.period_id))
     ) WHERE rnk <= ?`,
    periodId, SNAPSHOT_DEPTH,
  );
  // Supporters board: the same activity points (never spending), limited to players who supported the project.
  tx.sql(
    `INSERT INTO ranking_snapshots (period_id, category, rank, subject_type, subject_id, name, points, flagged)
     SELECT period_id, 'supporters', rnk, 'user', subject_id, nm, points, flg FROM (
       SELECT s.period_id, ROW_NUMBER() OVER (ORDER BY s.points DESC, s.updated_at ASC, s.subject_id ASC) AS rnk, s.subject_id,
              COALESCE(${NAME_SQL}, '?') AS nm, s.points, ${FLAGGED} AS flg
       FROM ranking_scores s JOIN player_profiles pp ON pp.user_id = s.subject_id AND pp.supporter = 1
       WHERE s.period_id = ? AND s.category = 'global' AND s.subject_type = 'user' AND s.points > 0 AND ${ELIGIBLE}
     ) WHERE rnk <= ?`,
    periodId, SNAPSHOT_DEPTH,
  );
  // Virtual rewards per configured bands. Flagged players' rewards wait for manual review.
  tx.sql(
    `INSERT OR IGNORE INTO reward_claims (idempotency_key, source_type, source_ref, period_id, category, rank, user_id, reward_type, content, status, created_at)
     SELECT 'rank:' || s.period_id || ':' || s.category || ':' || s.rank, 'ranking', s.category, s.period_id, s.category, s.rank, s.subject_id, 'virtual',
            json_extract(b.value, '$.reward'), CASE WHEN s.flagged = 1 THEN 'review' ELSE 'pending' END, ?
     FROM ranking_snapshots s
     JOIN ranking_rewards rr ON rr.category = CASE WHEN s.category LIKE 'professions:%' THEN 'professions' ELSE s.category END
     JOIN json_each(rr.bands) b
     WHERE s.period_id = ? AND s.subject_type = 'user'
       AND s.rank BETWEEN json_extract(b.value, '$.from') AND json_extract(b.value, '$.to')`,
    now, periodId,
  );
  tx.sql(
    `INSERT INTO notifications (user_id, kind, payload, created_at)
     SELECT subject_id, 'period_result', json_object('period', period_id, 'category', category, 'rank', rank), ? FROM ranking_snapshots
     WHERE period_id = ? AND subject_type = 'user' AND rank <= 10 AND category IN ('global', 'f2p', 'supporters')`,
    now, periodId,
  );
  tx.audit(null, 'period_closed', 'ranking_period', periodId, {});
  try {
    await tx.commit();
    return true;
  } catch {
    return false;
  }
}

/** Closes every finished period (normally just the previous month). Idempotent. */
export async function closeDuePeriods(db: Db, now: number): Promise<string[]> {
  const due = await db.prepare("SELECT id FROM ranking_periods WHERE status = 'open' AND ends_at <= ? ORDER BY id LIMIT 3").bind(now).all<{ id: string }>();
  const closed: string[] = [];
  for (const r of due.results) if (await closePeriod(db, now, r.id)) closed.push(r.id);
  return closed;
}

interface ChampRow {
  id: number;
  title: string;
  status: string;
  ends_at: number;
  rules: string;
  prize_id: number | null;
}

/** Finalizes ended championships: immutable results, virtual rewards, optional real prize (manual verification). */
export async function finalizeChampionships(db: Db, now: number, realPrizesEnabled: boolean): Promise<number> {
  const due = await db.prepare("SELECT id, title, status, ends_at, rules, prize_id FROM championships WHERE status = 'active' AND ends_at <= ? LIMIT 3").bind(now).all<ChampRow>();
  let n = 0;
  for (const ch of due.results) {
    const tx = new Tx(db, now);
    tx.sql("UPDATE championships SET status = 'finished' WHERE id = ? AND status = 'active'", ch.id).assertChanged();
    tx.sql(
      `INSERT INTO championship_results (championship_id, rank, user_id, score, verified)
       SELECT championship_id, rnk, user_id, score, 1 FROM (
         SELECT e.championship_id, ROW_NUMBER() OVER (ORDER BY e.score DESC, e.updated_at ASC, e.user_id ASC) AS rnk, e.user_id, e.score
         FROM championship_entries e JOIN users u ON u.id = e.user_id AND u.status <> 'banned'
         WHERE e.championship_id = ? AND e.score > 0) WHERE rnk <= 100`,
      ch.id,
    );
    tx.sql(
      `INSERT OR IGNORE INTO reward_claims (idempotency_key, source_type, source_ref, rank, user_id, reward_type, content, status, created_at)
       SELECT 'champ:' || r.championship_id || ':' || r.rank, 'championship', CAST(r.championship_id AS TEXT), r.rank, r.user_id, 'virtual', json_extract(b.value, '$.reward'), 'pending', ?
       FROM championship_results r JOIN championships c ON c.id = r.championship_id JOIN json_each(json_extract(c.rules, '$.rewards')) b
       WHERE r.championship_id = ? AND r.rank BETWEEN json_extract(b.value, '$.from') AND json_extract(b.value, '$.to')`,
      now, ch.id,
    );
    if (realPrizesEnabled && ch.prize_id) {
      // Real prizes are never automatic: the winner's claim goes to manual review (eligibility, terms, delivery).
      tx.sql(
        `INSERT OR IGNORE INTO reward_claims (idempotency_key, source_type, source_ref, rank, user_id, reward_type, content, status, created_at)
         SELECT 'champ_real:' || r.championship_id, 'championship', CAST(r.championship_id AS TEXT), 1, r.user_id, 'real', json_object('prizeId', ?), 'review', ?
         FROM championship_results r JOIN sponsored_prizes p ON p.id = ? AND p.status = 'active'
         WHERE r.championship_id = ? AND r.rank = 1`,
        ch.prize_id, now, ch.prize_id, ch.id,
      );
    }
    tx.sql(
      `INSERT INTO notifications (user_id, kind, payload, created_at) SELECT user_id, 'championship_result', json_object('championshipId', championship_id, 'rank', rank, 'title', ?), ?
       FROM championship_results WHERE championship_id = ? AND rank <= 20`,
      ch.title, now, ch.id,
    );
    tx.audit(null, 'championship_finished', 'championship', ch.id, {});
    try {
      await tx.commit();
      n++;
    } catch {
      /* concurrent */
    }
  }
  // Activate scheduled championships whose start time has come.
  await db.prepare("UPDATE championships SET status = 'active' WHERE status = 'scheduled' AND starts_at <= ? AND ends_at > ?").bind(now, now).run();
  return n;
}
