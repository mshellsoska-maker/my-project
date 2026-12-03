/** Node-only entry: opens a SQLite database file and applies repository migrations. */
import { DatabaseSync } from 'node:sqlite';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { SqliteD1, type SyncDatabase } from './sqlite';
import { applyMigrations } from './migrate';

export function loadMigrations(dir: string) {
  return readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .map((name) => ({ name, sql: readFileSync(join(dir, name), 'utf8') }));
}

export function openSqlite(path: string, migrationsDir: string): SqliteD1 {
  const raw = new DatabaseSync(path) as unknown as SyncDatabase;
  if (path !== ':memory:') raw.exec('PRAGMA journal_mode = WAL;');
  applyMigrations(raw, loadMigrations(migrationsDir));
  return new SqliteD1(raw);
}
