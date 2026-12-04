/** Private chat retention: messages are kept 30 days (docs/SECURITY.md), except under an open report. */
import type { Db } from '@parallel/database';

export const CHAT_RETENTION_DAYS = 30;

/** Deletes chat messages older than 30 days (bounded per run) and conversations left empty. Idempotent. */
export async function pruneChat(db: Db, now: number, max = 5000) {
  const cutoff = now - CHAT_RETENTION_DAYS * 86400_000;
  const [msgs] = await db.batch([
    // A message under an open report stays until the report is closed; the report keeps its own snapshot anyway.
    db
      .prepare(
        `DELETE FROM dm_messages WHERE id IN (
           SELECT m.id FROM dm_messages m WHERE m.created_at < ?
             AND NOT EXISTS (SELECT 1 FROM reports r WHERE r.target_type = 'message' AND r.target_id = CAST(m.id AS TEXT) AND r.status = 'open')
           ORDER BY m.created_at LIMIT ?)`,
      )
      .bind(cutoff, max),
    db.prepare('DELETE FROM dm_threads WHERE last_at < ? AND NOT EXISTS (SELECT 1 FROM dm_messages m WHERE m.thread_id = dm_threads.id)').bind(cutoff),
  ]);
  return msgs?.meta?.changes ?? 0;
}
