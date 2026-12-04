import { Hono } from 'hono';
import { ErrorCode } from '@parallel/shared';
import { classifyDbError } from '@parallel/database';
import type { AppEnv } from './env';
import { ApiError } from './lib/errors';
import { authMiddleware, loadSettings } from './lib/context';
import { auth } from './routes/auth';
import { characters, me } from './routes/me';
import { travel, world } from './routes/world';
import { construction } from './routes/construction';
import { business } from './routes/business';
import { homes } from './routes/homes';
import { realtime } from './routes/realtime';
import { bank, inventory, jobs, shops } from './routes/economy';
import { rides } from './routes/rides';
import { exchange, market, trades } from './routes/trade';
import { orgs } from './routes/orgs';
import { premium } from './routes/premium';
import { bot } from './routes/bot';
import { admin } from './routes/admin';
import { appeals, friends, interiors, notifications, players, reports } from './routes/social';
import { cities } from './routes/cities';
import { chat } from './routes/chat';
import { championships, rankings, rewards, seasons } from './routes/rankings';

export interface AppOptions {
  /** Injectable clock (tests). Server time is the only authority for game time. */
  clock?: () => number;
}

export const API_VERSION = 'v1';

export function createApp(opts: AppOptions = {}) {
  const clock = opts.clock ?? (() => Date.now());
  const app = new Hono<AppEnv>();

  app.onError((err, c) => {
    if (err instanceof ApiError) return c.json({ error: { code: err.code, message: err.message, details: err.details ?? null } }, err.status as 400);
    const kind = classifyDbError(err);
    if (kind === 'unique') return c.json({ error: { code: ErrorCode.CONFLICT, message: 'Already processed', details: null } }, 409);
    if (kind === 'assert' || kind === 'check') return c.json({ error: { code: ErrorCode.CONFLICT, message: 'State changed, try again', details: null } }, 409);
    console.error('unhandled', err instanceof Error ? err.message : String(err));
    return c.json({ error: { code: ErrorCode.INTERNAL, message: 'Internal error', details: null } }, 500);
  });
  app.notFound((c) => c.json({ error: { code: ErrorCode.NOT_FOUND, message: 'Not found', details: null } }, 404));

  const api = new Hono<AppEnv>();
  api.use('*', async (c, next) => {
    c.set('db', c.env.DB);
    c.set('now', clock());
    c.set('internal', async (req: Request) => app.fetch(req, c.env));
    const s = await loadSettings(c.env.DB, c.var.now);
    c.set('cfg', s.cfg);
    c.set('flags', s.flags);
    c.header('Cache-Control', 'no-store');
    c.header('X-Server-Time', String(c.var.now));
    await next();
  });
  api.use('*', authMiddleware);
  // Maintenance mode: everything except auth/health/admin answers 503. Staff (a role in admin_roles, checked
  // on the server from the session) still get through, also from the game, so they can check the world first.
  api.use('*', async (c, next) => {
    const p = c.req.path;
    if (c.var.flags.maintenance && !c.var.isAdmin && !c.var.adminRole && !/\/(health|auth|admin|telegram)\b/.test(p))
      throw new ApiError(ErrorCode.MAINTENANCE, 'Parallel is under maintenance, back soon');
    await next();
  });

  api.get('/health', (c) => c.json({ ok: true, version: API_VERSION, time: c.var.now }));
  api.get('/time', (c) => c.json({ now: c.var.now }));
  api.route('/auth', auth);
  api.route('/me', me);
  api.route('/characters', characters);
  api.route('/world', world);
  api.route('/travel', travel);
  api.route('/', construction);
  api.route('/', business);
  api.route('/', homes);
  api.route('/rt', realtime);
  api.route('/jobs', jobs);
  api.route('/shops', shops);
  api.route('/rides', rides);
  api.route('/inventory', inventory);
  api.route('/bank', bank);
  api.route('/market', market);
  api.route('/exchange', exchange);
  api.route('/trades', trades);
  api.route('/orgs', orgs);
  api.route('/premium', premium);
  api.route('/telegram', bot);
  api.route('/admin', admin);
  api.route('/players', players);
  api.route('/friends', friends);
  api.route('/notifications', notifications);
  api.route('/reports', reports);
  api.route('/appeals', appeals);
  api.route('/interiors', interiors);
  api.route('/cities', cities);
  api.route('/rankings', rankings);
  api.route('/seasons', seasons);
  api.route('/rewards', rewards);
  api.route('/championships', championships);
  api.route('/chat', chat);

  app.route(`/api/${API_VERSION}`, api);
  return app;
}
