import type { Db, DbResult, DbStatement } from './types';

/** Structural type of node:sqlite's DatabaseSync (kept local so browsers/workers never import it). */
export interface SyncDatabase {
  prepare(sql: string): {
    all(...p: unknown[]): unknown[];
    get(...p: unknown[]): unknown;
    run(...p: unknown[]): { changes: number | bigint; lastInsertRowid: number | bigint };
  };
  exec(sql: string): void;
}

function norm(v: unknown): unknown {
  if (v === undefined) return null;
  if (typeof v === 'boolean') return v ? 1 : 0;
  return v;
}

function plain<T>(row: unknown): T {
  return row ? ({ ...(row as object) } as T) : (row as T);
}

class SqliteStatement implements DbStatement {
  constructor(
    private db: SyncDatabase,
    readonly sql: string,
    readonly params: unknown[] = [],
  ) {}
  bind(...values: unknown[]): DbStatement {
    return new SqliteStatement(this.db, this.sql, values.map(norm));
  }
  async first<T>(): Promise<T | null> {
    return this.firstSync<T>();
  }
  firstSync<T>(): T | null {
    const row = this.db.prepare(this.sql).get(...this.params);
    return row === undefined ? null : plain<T>(row);
  }
  async all<T>(): Promise<DbResult<T>> {
    return this.allSync<T>();
  }
  allSync<T>(): DbResult<T> {
    const st = this.db.prepare(this.sql);
    // Statements that do not return rows must be `run`.
    if (/^\s*(insert|update|delete|create|drop|pragma)\b/i.test(this.sql) && !/\breturning\b/i.test(this.sql)) {
      const r = st.run(...this.params);
      return { results: [], success: true, meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } };
    }
    const rows = st.all(...this.params).map((r) => plain<T>(r));
    return { results: rows, success: true, meta: { changes: 0 } };
  }
  async run<T>(): Promise<DbResult<T>> {
    return this.allSync<T>();
  }
}

/** D1-compatible adapter over node:sqlite. Batches run inside BEGIN IMMEDIATE…COMMIT. */
export class SqliteD1 implements Db {
  constructor(readonly raw: SyncDatabase) {
    raw.exec('PRAGMA foreign_keys = ON;');
  }
  prepare(sql: string): DbStatement {
    return new SqliteStatement(this.raw, sql);
  }
  async batch<T>(statements: DbStatement[]): Promise<DbResult<T>[]> {
    this.raw.exec('BEGIN IMMEDIATE');
    try {
      const out = statements.map((s) => (s as SqliteStatement).allSync<T>());
      this.raw.exec('COMMIT');
      return out;
    } catch (e) {
      this.raw.exec('ROLLBACK');
      throw e;
    }
  }
  exec(sql: string) {
    this.raw.exec(sql);
  }
}
