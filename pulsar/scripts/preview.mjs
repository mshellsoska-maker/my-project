// Локальный предпросмотр Mini App с моками (для скриншотов и проверки вёрстки).
// Запуск: node --experimental-sqlite scripts/preview.mjs <outdir>
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { makeEnv, initData, worker, text } from '../test/harness.mjs';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');

const ROOT = new URL('../public/', import.meta.url).pathname;
const OUT = process.argv[2] || '/tmp/shots';
const UID = 4242;
const env = await makeEnv({ admin: UID });
env.AI.llmReply = `Вот пост для запуска кофейни ☕\n\n**Открываемся у метро «Чистые пруды»!**\n\n- Капучино на овсяном — как вы любите\n- Свежая выпечка каждое утро с 7:30\n- Тихий зал для работы с ноутбуком\n\nЗаходите на первую чашку — расскажите, какой кофе вам нравится, и мы запомним 💛`;
await text(env, UID, '/start');
const { setSetting: ss, getSettings: gs } = await import('../src/util.js');
const s0 = await gs(env, true);
await ss(env, 'order', { ...s0.order, pay_instructions: 'СБП: +7 900 000-00-00 (Т-Банк), Иван И.' });
const brief = { name: 'Студия маникюра «Ноготок»', about: 'Маникюр и педикюр в Казани для занятых девушек', services: 'Маникюр с покрытием — 1500 ₽\nПедикюр — от 2000 ₽', contacts: '+7 (900) 123-45-67, ул. Баумана, 1', features: ['catalog', 'requests', 'ai', 'contacts'] };
const t0 = Math.floor(Date.now() / 1000);
await env.DB.prepare("INSERT INTO bot_orders(user_id, username, first_name, brief, price_rub, stars, status, created_at, updated_at, claimed_at) VALUES(501, 'client_demo', 'Анна', ?, 2990, 1990, 'payment_claimed', ?, ?, ?)").bind(JSON.stringify(brief), t0, t0, t0).run();

const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png' };
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname.startsWith('/api/')) {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const r = await worker.fetch(new Request('https://pulsar.test' + req.url, { method: req.method, headers: req.headers, body: chunks.length ? Buffer.concat(chunks) : undefined }), env);
    res.writeHead(r.status, { 'content-type': 'application/json' });
    return res.end(Buffer.from(await r.arrayBuffer()));
  }
  let p = url.pathname.endsWith('/') ? url.pathname + 'index.html' : url.pathname;
  try {
    const body = await readFile(join(ROOT, p));
    res.writeHead(200, { 'content-type': types[extname(p)] || 'application/octet-stream' });
    res.end(body);
  } catch {
    res.writeHead(404);
    res.end();
  }
});
await new Promise((r) => server.listen(8787, r));

const id = await initData(UID);
const browser = await chromium.launch();
async function shot(name, hash, { theme = 'dark', width = 390, height = 844, act } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2 });
  await ctx.route('https://telegram.org/**', (r) => r.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
  await ctx.addInitScript(({ id, theme }) => {
    const noop = () => {};
    window.Telegram = { WebApp: { initData: id, initDataUnsafe: {}, colorScheme: theme, ready: noop, expand: noop, setHeaderColor: noop, setBackgroundColor: noop, onEvent: noop, BackButton: { show: noop, hide: noop, onClick: noop }, HapticFeedback: { impactOccurred: noop, notificationOccurred: noop }, openInvoice: noop, openTelegramLink: noop } };
  }, { id, theme });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.error('PAGEERROR', name, e.message));
  await page.goto('http://localhost:8787/app/#' + hash);
  await page.waitForTimeout(500);
  if (act) await act(page);
  await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: false });
  await ctx.close();
}
await shot('01-home', 'home');
await shot('11-admin-orders', 'admin', { act: async (p) => { await p.click('[data-act="atab"][data-k="orders"]'); await p.waitForTimeout(500); await p.evaluate(() => window.scrollTo(0, 900)); } });
await shot('02-chat', 'chat', {
  act: async (p) => {
    await p.click('[data-act="mode"][data-k="copywriter"]');
    await p.fill('#inp', 'Напиши пост об открытии кофейни у метро');
    await p.click('#sendbtn');
    await p.waitForTimeout(600);
  },
});
await shot('03-services', 'services');
await shot('04-plans', 'plans');
await shot('05-profile', 'profile');
await shot('06-image', 'image', { act: async (p) => { await p.fill('#iprompt', 'Уютная кофейня в стиле киберпанк, неон, дождь'); } });
await shot('07-support', 'support');
await shot('08-home-light', 'home', { theme: 'light' });
await shot('09-admin', 'admin', { act: async (p) => p.waitForTimeout(400) });
await shot('10-ipad', 'home', { width: 820, height: 1180 });
await browser.close();
server.close();
console.log('done', OUT);
