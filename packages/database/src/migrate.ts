import type { SyncDatabase } from './sqlite';

/** Applies `.sql` migrations (sorted by name) that were not applied yet. Node-only helper. */
export function applyMigrations(db: SyncDatabase, files: { name: string; sql: string }[]): string[] {
  db.exec('CREATE TABLE IF NOT EXISTS _local_migrations (name TEXT PRIMARY KEY, applied_at INTEGER NOT NULL)');
  const done = new Set(
    (db.prepare('SELECT name FROM _local_migrations').all() as { name: string }[]).map((r) => r.name),
  );
  const applied: string[] = [];
  for (const f of [...files].sort((a, b) => a.name.localeCompare(b.name))) {
    if (done.has(f.name)) continue;
    db.exec('BEGIN');
    try {
      db.exec(f.sql);
      db.prepare('INSERT INTO _local_migrations (name, applied_at) VALUES (?, ?)').run(f.name, Date.now());
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw new Error(`Migration ${f.name} failed: ${(e as Error).message}`);
    }
    applied.push(f.name);
  }
  return applied;
}
