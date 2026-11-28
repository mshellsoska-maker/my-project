// Pulsar AI — Cloudflare Worker: Telegram-бот + API Mini App + cron.
import { getSettings, botToken, json, one, run, logError } from './util.js';
import { webhookSecret } from './auth.js';
import { handleUpdate } from './bot.js';
import { handleApi } from './api.js';
import { handleSetup } from './setup.js';
import { hourly } from './cron.js';
import { handleClientWebhook } from './clientbot.js';
import { STATIC } from './static.js';

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    const path = url.pathname;
    try {
      if (path === '/tg/webhook' && req.method === 'POST') {
        const token = await botToken(env);
        if (!token) return new Response('not configured', { status: 503 });
        const got = req.headers.get('x-telegram-bot-api-secret-token') || '';
        if (got !== (await webhookSecret(token))) return new Response('forbidden', { status: 403 });
        const update = await req.json();
        const s = await getSettings(env);
        const job = handleUpdate(env, s, update, url.origin).catch((e) => logError(env, 'update', e));
        if (ctx && ctx.waitUntil) ctx.waitUntil(job);
        else await job;
        return new Response('ok');
      }

      if (path.startsWith('/api/')) {
        if (req.method === 'OPTIONS') return new Response(null, { status: 204 });
        const s = await getSettings(env);
        return await handleApi(env, s, req, path.slice(5));
      }

      const cbm = path.match(/^\/cb\/(\d+)$/);
      if (cbm && req.method === 'POST') {
        // Вебхук бота клиента
        const update = await req.json();
        const s = await getSettings(env);
        const secret = req.headers.get('x-telegram-bot-api-secret-token') || '';
        const bot = await one(env, "SELECT webhook_secret, status FROM client_bots WHERE id = ?", Number(cbm[1]));
        if (!bot || bot.status !== 'live' || secret !== bot.webhook_secret) return new Response('forbidden', { status: 403 });
        const job = handleClientWebhook(env, s, Number(cbm[1]), secret, update).catch((e) => logError(env, 'client update', e));
        if (ctx && ctx.waitUntil) ctx.waitUntil(job);
        else await job;
        return new Response('ok');
      }

      if (path === '/setup') return await handleSetup(env, req);

      if (path.startsWith('/go/')) {
        // Короткие ссылки рекламных кампаний: считаем переходы и ведём в бота.
        const code = path.slice(4).toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 30);
        const s = await getSettings(env);
        if (code) await run(env, 'UPDATE campaigns SET clicks = clicks + 1 WHERE code = ?', code).catch(() => {});
        const target = s.bot_username ? `https://t.me/${s.bot_username}?start=s_${code}` : 'https://t.me/';
        return Response.redirect(target, 302);
      }

      if (path === '/health') {
        let db = false;
        try {
          await one(env, 'SELECT 1 AS x');
          db = true;
        } catch {}
        return json({ ok: true, db, bot: !!(await botToken(env).catch(() => null)) });
      }

      if (path === '/' || path === '') {
        // Отдельного сайта нет — всё внутри Telegram.
        const s = await getSettings(env);
        return Response.redirect(s.bot_username ? `https://t.me/${s.bot_username}` : 'https://t.me/', 302);
      }

      // Файлы Mini App встроены в код Worker
      const key = path === '/app' || path === '/app/' ? '/app/index.html' : path;
      const f = STATIC[key];
      if (f) return new Response(f.body, { headers: { 'content-type': f.type, 'cache-control': key.endsWith('.html') ? 'no-cache' : 'public, max-age=3600' } });
      if (env.ASSETS) return env.ASSETS.fetch(req);
      return new Response('not found', { status: 404 });
    } catch (e) {
      await logError(env, 'fetch ' + path, e);
      return json({ error: 'internal' }, 500);
    }
  },

  async scheduled(event, env, ctx) {
    const s = await getSettings(env, true);
    ctx.waitUntil(hourly(env, s).catch((e) => logError(env, 'cron', e)));
  },
};
