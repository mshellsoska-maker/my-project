/**
 * Minimal subset of the Cloudflare D1 API used by the server. `D1Database` satisfies it in
 * production; `SqliteD1` (node:sqlite) implements it for local development and tests.
 */
export type SqlValue = string | number | null;

export interface DbResult<T = Record<string, unknown>> {
  results: T[];
  success: boolean;
  meta: { changes?: number; last_row_id?: number; [k: string]: unknown };
}

export interface DbStatement {
  bind(...values: unknown[]): DbStatement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<DbResult<T>>;
  run<T = Record<string, unknown>>(): Promise<DbResult<T>>;
}

export interface Db {
  prepare(sql: string): DbStatement;
  batch<T = Record<string, unknown>>(statements: DbStatement[]): Promise<DbResult<T>[]>;
}

export type DbErrorKind = 'assert' | 'check' | 'unique' | 'foreign_key' | 'not_null' | 'other';

/** Classify a D1/SQLite error by message (D1 prefixes messages, so match substrings). */
export function classifyDbError(err: unknown): DbErrorKind {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes('PARALLEL_ASSERT')) return 'assert';
  if (msg.includes('CHECK constraint failed')) return 'check';
  if (msg.includes('UNIQUE constraint failed')) return 'unique';
  if (msg.includes('FOREIGN KEY constraint failed')) return 'foreign_key';
  if (msg.includes('NOT NULL constraint failed')) return 'not_null';
  return 'other';
}
