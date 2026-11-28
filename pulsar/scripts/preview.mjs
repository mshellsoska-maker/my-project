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
await ss(env, 'site', { ...s0.site, pay_instructions: 'СБП: +7 900 000-00-00 (Т-Банк), Иван И.' });
const brief = { name: 'Студия маникюра «Ноготок»', about: 'Маникюр и педикюр для занятых девушек: быстро, аккуратно, стерильно', city: 'Казань', services: 'Маникюр с покрытием — 1500 ₽\nПедикюр — от 2000 ₽\nДизайн ногтя — от 100 ₽\nСнятие покрытия — 300 ₽', contacts: '+7 (900) 123-45-67, WhatsApp, Telegram @nogotok_kzn\nул. Баумана, 1 · ежедневно 10:00–21:00', style: 'violet', wishes: '' };
const t0 = Math.floor(Date.now() / 1000);
await env.DB.prepare("INSERT INTO site_orders(user_id, username, first_name, brief, price_rub, stars, status, created_at, updated_at, claimed_at) VALUES(501, 'client_demo', 'Анна', ?, 1490, 990, 'payment_claimed', ?, ?, ?)").bind(JSON.stringify(brief), t0, t0, t0).run();
const { renderSite } = await import('../src/sites.js');
const demoContent = { title: 'Маникюр, который держится до 4 недель', subtitle: 'Студия в центре Казани: аккуратное покрытие, стерильные инструменты и запись в пару касаний.', cta: 'Записаться', about: 'Мы делаем маникюр и педикюр для девушек, которые ценят своё время: без долгого ожидания, с вниманием к деталям и уютной атмосферой.', service_desc: { 'Маникюр с покрытием': 'Снятие, обработка кутикулы, выравнивание и покрытие гель-лаком', 'Педикюр': 'Аппаратная обработка стоп и покрытие по желанию', 'Дизайн ногтя': 'Френч, градиент, слайдеры и рисунки', 'Снятие покрытия': 'Бережное снятие без вреда для ногтя' }, advantages: [{ emoji: '🧼', title: 'Стерильно', text: 'Инструменты проходят обработку после каждого клиента' }, { emoji: '⏱', title: 'Без ожидания', text: 'Приходите ко времени записи — мастер уже готов' }, { emoji: '🎨', title: 'Любой дизайн', text: 'Поможем выбрать оттенок и дизайн под ваш образ' }, { emoji: '📍', title: 'В центре', text: 'Удобно добраться до студии на улице Баумана' }], steps: [{ title: 'Напишите нам', text: 'В Telegram или WhatsApp — подберём удобное время' }, { title: 'Приходите', text: 'Мастер выполнит процедуру и подскажет по уходу' }, { title: 'Наслаждайтесь', text: 'Аккуратные ногти без лишних хлопот' }], faq: [{ q: 'Сколько длится маникюр с покрытием?', a: 'Обычно около 1,5–2 часов — точное время подскажет мастер при записи.' }, { q: 'Можно ли прийти со своим дизайном?', a: 'Да, присылайте фото — обсудим заранее.' }], final_title: 'Запишитесь на удобное время', final_text: 'Напишите нам — ответим и подберём окно для записи.', seo_description: 'Студия маникюра в Казани' };
const { writeFileSync } = await import('node:fs');
writeFileSync('/tmp/demo-site.html', renderSite(s0, brief, demoContent, null, 'PulsarAIbot'));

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
await shot('11-admin-sites', 'admin', { act: async (p) => { await p.click('[data-act="atab"][data-k="sites"]'); await p.waitForTimeout(500); } });
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  await page.goto('file:///tmp/demo-site.html');
  await page.screenshot({ path: `${OUT}/12-site-mobile.png`, fullPage: true });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.screenshot({ path: `${OUT}/13-site-desktop.png` });
  await ctx.close();
}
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
