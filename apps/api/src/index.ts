/** Cloudflare Worker entry: API under /api/v1, static Mini App assets for everything else, cron housekeeping. */
import { createApp } from './app';
import type { Env } from './env';
import { RT_CONNECT_PATH, connectRealtime } from './realtime/connect';
import { runCron } from './services/cron';

export { BuildingRooms, StreetRooms } from './realtime/do';

const app = createApp();

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname === RT_CONNECT_PATH) return connectRealtime(req, env);
    if (url.pathname.startsWith('/api/')) return app.fetch(req, env, ctx);
    if (env.ASSETS) return env.ASSETS.fetch(req);
    return new Response('Not found', { status: 404 });
  },
  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(runCron(env, Date.now()).then(() => undefined));
  },
} satisfies ExportedHandler<Env>;
