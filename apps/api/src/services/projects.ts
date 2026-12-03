/** Lazy completion of construction/expansion projects (idempotent; called on reads and by cron). */
import type { Db } from '@parallel/database';
import { plotPrice } from '@parallel/economy';
import { CHUNK_SIZE, DEFAULT_CONFIG, WORLD_SEED, periodFor, seasonFor, type GameConfig } from '@parallel/shared';
import { chunkLots } from '@parallel/world-generator';
import { ESCROW, SINK, Tx } from '../lib/tx';

export interface ProjectRow {
  id: number;
  kind: 'building' | 'expansion' | 'city_project';
  status: 'funding' | 'building' | 'completed' | 'cancelled';
  title: string;
  owner_type: 'user' | 'org' | 'city' | 'system';
  owner_id: number;
  created_by: number;
  building_id: number | null;
  building_type: string | null;
  target_cx: number | null;
  target_cy: number | null;
  city_id: number | null;
  build_seconds: number;
  build_started_at: number | null;
  complete_at: number | null;
  created_at: number;
}

export async function finalizeDueProjects(db: Db, now: number, limit = 5, cfg: GameConfig = DEFAULT_CONFIG): Promise<number> {
  const due = await db
    .prepare("SELECT * FROM construction_projects WHERE status = 'building' AND complete_at <= ? ORDER BY complete_at LIMIT ?")
    .bind(now, limit)
    .all<ProjectRow>();
  let n = 0;
  for (const p of due.results) {
    try {
      await finalizeProject(db, now, p, cfg);
      n++;
    } catch {
      /* finalized concurrently */
    }
  }
  return n;
}

export async function finalizeProject(db: Db, now: number, p: ProjectRow, cfg: GameConfig) {
  const pcRow = await db.prepare("SELECT contributed FROM project_requirements WHERE project_id = ? AND resource = 'pc'").bind(p.id).first<{ contributed: number }>();
  const tx = new Tx(db, now);
  tx.sql("UPDATE construction_projects SET status = 'completed', completed_at = ?, updated_at = ? WHERE id = ? AND status = 'building'", now, now, p.id).assertChanged();
  // Construction spending leaves the economy (sink) — the main inflation control.
  if (pcRow && pcRow.contributed > 0) tx.transfer({ from: ESCROW, to: SINK, amount: pcRow.contributed, type: 'construction_burn', key: `project_burn:${p.id}`, ref: ['project', p.id] });

  if (p.kind === 'expansion' && p.target_cx !== null && p.target_cy !== null) {
    const cx = p.target_cx;
    const cy = p.target_cy;
    tx.sql("UPDATE world_chunks SET status = 'developed', developed_at = ?, city_id = ?, project_id = NULL WHERE cx = ? AND cy = ?", now, p.city_id, cx, cy);
    const lots = chunkLots(WORLD_SEED, cx, cy, 'developed');
    if (lots.length) {
      tx.sql(
        `INSERT OR IGNORE INTO land_plots (cx, cy, x, y, w, h, city_id, status, price, created_at) VALUES ${lots.map(() => "(?, ?, ?, ?, 4, 4, ?, 'available', ?, ?)").join(', ')}`,
        ...lots.flatMap((l) => [cx, cy, l.x, l.y, p.city_id, plotPrice(cfg, l.x, l.y), now]),
      );
    }
    tx.worldChange(cx, cy, 'expansion_complete', p.id);
    if (p.city_id) tx.sql('INSERT INTO city_history (city_id, kind, data, created_at) VALUES (?, ?, ?, ?)', p.city_id, 'district_opened', JSON.stringify({ cx, cy, projectId: p.id }), now);
    tx.sql(
      "INSERT INTO world_events (kind, title, city_id, starts_at, ends_at, data, created_at) VALUES ('district_opening', ?, ?, ?, ?, ?, ?)",
      `district:${cx}:${cy}`, p.city_id, now, now + 24 * 3600_000, JSON.stringify({ cx, cy }), now,
    );
    tx.sql("INSERT OR IGNORE INTO player_achievements (user_id, achievement_id, unlocked_at) SELECT DISTINCT user_id, 'pioneer', ? FROM construction_contributions WHERE project_id = ?", now, p.id);
  } else if (p.building_id) {
    tx.sql("UPDATE buildings SET status = 'active', income_collected_at = ?, build_complete_at = ?, updated_at = ? WHERE id = ? AND status = 'construction'", now, now, now, p.building_id);
    const b = await db.prepare('SELECT x, y FROM buildings WHERE id = ?').bind(p.building_id).first<{ x: number; y: number }>();
    if (b) tx.worldChange(Math.floor(b.x / CHUNK_SIZE), Math.floor(b.y / CHUNK_SIZE), 'building_complete', p.building_id);
    if (p.owner_type === 'user') {
      tx.sql("INSERT OR IGNORE INTO player_achievements (user_id, achievement_id, unlocked_at) VALUES (?, 'first_building', ?)", p.owner_id, now);
    }
  }

  // Rewards for every contributor (set-based to stay within D1 per-invocation query limits).
  const period = periodFor(now);
  tx.sql('INSERT OR IGNORE INTO ranking_periods (id, starts_at, ends_at) VALUES (?, ?, ?)', period.id, period.startsAt, period.endsAt);
  const pointsExpr = 'MIN(200, 10 + SUM(c.value) / 400)';
  const builderCats = JSON.stringify(['global', 'builders']);
  tx.sql(
    `INSERT INTO ranking_scores (period_id, category, subject_type, subject_id, points, updated_at)
     SELECT ?, cat.value, 'user', c.user_id, ${pointsExpr}, ? FROM construction_contributions c, json_each(?) cat
     WHERE c.project_id = ? GROUP BY c.user_id, cat.value
     ON CONFLICT (period_id, category, subject_type, subject_id) DO UPDATE SET points = points + excluded.points, updated_at = excluded.updated_at`,
    period.id, now, builderCats, p.id,
  );
  tx.sql(
    `INSERT INTO ranking_scores (period_id, category, subject_type, subject_id, points, updated_at)
     SELECT ?, 'f2p', 'user', c.user_id, ${pointsExpr}, ? FROM construction_contributions c JOIN player_profiles pp ON pp.user_id = c.user_id
     WHERE c.project_id = ? AND COALESCE(pp.tainted_period, '') <> ? GROUP BY c.user_id
     ON CONFLICT (period_id, category, subject_type, subject_id) DO UPDATE SET points = points + excluded.points, updated_at = excluded.updated_at`,
    period.id, now, p.id, period.id,
  );
  tx.sql(
    `INSERT INTO season_progress (season_id, user_id, points)
     SELECT ?, c.user_id, ${pointsExpr} FROM construction_contributions c WHERE c.project_id = ? GROUP BY c.user_id
     ON CONFLICT (season_id, user_id) DO UPDATE SET points = points + excluded.points`,
    seasonFor(now).id, p.id,
  );
  tx.sql(
    `UPDATE player_profiles SET xp = xp + COALESCE((SELECT MIN(600, 25 + SUM(value) / 50) FROM construction_contributions WHERE project_id = ? AND user_id = player_profiles.user_id), 0)
     WHERE user_id IN (SELECT user_id FROM construction_contributions WHERE project_id = ?)`,
    p.id, p.id,
  );
  tx.sql(
    `INSERT INTO player_skills (user_id, skill, xp) SELECT user_id, ?, MIN(600, 25 + SUM(value) / 50) FROM construction_contributions WHERE project_id = ? GROUP BY user_id
     ON CONFLICT (user_id, skill) DO UPDATE SET xp = xp + excluded.xp`,
    p.kind === 'expansion' ? 'urban_development' : 'construction', p.id,
  );
  const kind = p.kind === 'expansion' ? 'expansion_complete' : 'construction_complete';
  const payload = JSON.stringify({ projectId: p.id, title: p.title, buildingId: p.building_id, cx: p.target_cx, cy: p.target_cy });
  tx.sql(
    `INSERT INTO notifications (user_id, kind, payload, created_at)
     SELECT user_id, ?, ?, ? FROM construction_contributions WHERE project_id = ?
     UNION SELECT ?, ?, ?, ? WHERE ? = 'user'`,
    kind, payload, now, p.id, p.owner_id, kind, payload, now, p.owner_type,
  );
  await tx.commit();
}
