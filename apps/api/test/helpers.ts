/* eslint-disable @typescript-eslint/no-explicit-any -- test helper returns loosely-typed JSON bodies */
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { SqliteD1, applyMigrations, type SyncDatabase } from '@parallel/database';
import { loadMigrations } from '@parallel/database/node';
import { DEFAULT_APPEARANCE } from '@parallel/shared';
import { createApp } from '../src/app';
import { invalidateSettings } from '../src/lib/context';
import type { Env } from '../src/env';

const MIGRATIONS = join(dirname(fileURLToPath(import.meta.url)), '../../../migrations');
const migrations = loadMigrations(MIGRATIONS);

export interface World {
  db: SqliteD1;
  env: Env;
  clock: { now: number };
  advance(ms: number): void;
  req(method: string, path: string, body?: unknown, token?: string, headers?: Record<string, string>): Promise<{ status: number; body: any }>;
  login(telegramId: number, name?: string): Promise<{ token: string; userId: number }>;
  player(telegramId: number, name: string): Promise<{ token: string; userId: number; publicId: string }>;
  one<T = any>(sql: string, ...params: unknown[]): T;
  all<T = any>(sql: string, ...params: unknown[]): T[];
  ledgerSum(): number;
  /** Statements executed by the last request. */
  lastQueries: number;
  maxQueries: number;
}

export function makeWorld(start = Date.UTC(2026, 11, 3, 10, 0, 0)): World {
  invalidateSettings();
  const real = new DatabaseSync(':memory:') as unknown as SyncDatabase;
  applyMigrations(real, migrations);
  const counter = { n: 0 };
  // Counts every statement the app executes (D1 counts each batch statement toward the 50-per-invocation limit).
  const raw: SyncDatabase = { prepare: (sql) => (counter.n++, real.prepare(sql)), exec: (sql) => real.exec(sql) };
  const db = new SqliteD1(raw);
  const clock = { now: start };
  const env: Env = { DB: db, ENVIRONMENT: 'development', DEV_AUTH: '1', SESSION_SECRET: 'test-secret-'.padEnd(48, 'x'), BOT_TOKEN: '123456:TEST', BOT_USERNAME: 'parallel_test_bot', WEBHOOK_SECRET: 'whsecret', ADMIN_TELEGRAM_IDS: '999' };
  const app = createApp({ clock: () => clock.now });
  const w: World = {
    db,
    env,
    clock,
    lastQueries: 0,
    maxQueries: 0,
    advance(ms) {
      clock.now += ms;
    },
    async req(method, path, body, token, headers = {}) {
      const h: Record<string, string> = { ...headers };
      if (body !== undefined) h['content-type'] = 'application/json';
      if (token) h.authorization = `Bearer ${token}`;
      const before = counter.n;
      const res = await app.request(`/api/v1${path}`, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) }, env);
      const text = await res.text();
      w.lastQueries = counter.n - before;
      w.maxQueries = Math.max(w.maxQueries, w.lastQueries);
      let parsed: unknown = text;
      try {
        parsed = JSON.parse(text);
      } catch {
        /* not json */
      }
      return { status: res.status, body: parsed };
    },
    async login(telegramId, name = 'Dev') {
      const r = await w.req('POST', '/auth/dev', { telegramId, firstName: name });
      if (r.status !== 200) throw new Error(`login failed ${r.status} ${JSON.stringify(r.body)}`);
      return { token: r.body.token, userId: r.body.userId };
    },
    async player(telegramId, name) {
      const s = await w.login(telegramId, name);
      const r = await w.req('POST', '/characters', { name, language: 'en', appearance: DEFAULT_APPEARANCE }, s.token);
      if (r.status !== 201 && r.status !== 200) throw new Error(`character failed ${r.status} ${JSON.stringify(r.body)}`);
      const pid = w.one<{ public_id: string }>('SELECT public_id FROM player_profiles WHERE user_id = ?', s.userId).public_id;
      return { ...s, publicId: pid };
    },
    one(sql, ...params) {
      return real.prepare(sql).get(...(params as never[])) as never;
    },
    all(sql, ...params) {
      return real.prepare(sql).all(...(params as never[])) as never;
    },
    ledgerSum() {
      return (real.prepare('SELECT COALESCE(SUM(balance), 0) AS s FROM wallets').get() as { s: number }).s;
    },
  };
  return w;
}
