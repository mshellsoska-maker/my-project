/**
 * Local development server (Node 22+ with built-in node:sqlite). NOT used in production.
 * Serves the API with a file-backed SQLite database that mirrors D1 semantics.
 */
import { serve } from '@hono/node-server';
import { mkdirSync, rmSync } from 'node:fs';
import { dirname, isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openSqlite } from '@parallel/database/node';
import { createApp } from './app';
import type { Env } from './env';
import { attachRealtime } from './realtime/node';
import { runCron } from './services/cron';

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..');
const dbEnv = process.env.PARALLEL_DB;
const dbPath = dbEnv ? (isAbsolute(dbEnv) ? dbEnv : join(root, dbEnv)) : join(root, '.data/parallel.sqlite');
mkdirSync(dirname(dbPath), { recursive: true });
// E2E runs start from an empty database.
if (process.env.PARALLEL_FRESH_DB === '1') for (const f of [dbPath, `${dbPath}-wal`, `${dbPath}-shm`]) rmSync(f, { force: true });
const db = openSqlite(dbPath, join(root, 'migrations'));

const env: Env = {
  DB: db,
  ENVIRONMENT: 'development',
  DEV_AUTH: '1',
  SESSION_SECRET: process.env.SESSION_SECRET ?? 'local-dev-secret-do-not-use-in-production-000000',
  BOT_TOKEN: process.env.BOT_TOKEN,
  BOT_USERNAME: process.env.BOT_USERNAME ?? 'parallel_dev_bot',
  WEBHOOK_SECRET: process.env.WEBHOOK_SECRET ?? 'local-webhook-secret',
  ADMIN_TELEGRAM_IDS: process.env.ADMIN_TELEGRAM_IDS ?? '1',
  WEBAPP_URL: process.env.WEBAPP_URL ?? 'http://localhost:5173',
};

const app = createApp();
const port = Number(process.env.PORT ?? 8787);
const server = serve({ fetch: (req) => app.fetch(req, env), port });
attachRealtime(server, env.SESSION_SECRET!, env.DB);
setInterval(() => void runCron(env, Date.now()).catch((e) => console.error('cron', e)), 60_000);
console.info(`PARALLEL dev API on http://localhost:${port}/api/v1 (db: ${dbPath})`);
