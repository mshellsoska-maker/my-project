// Страница первоначальной настройки (открывается владельцем в Safari один раз).
import { SCHEMA_SQL } from './schema.js';
import { BRAND } from './config.js';
import { getSettings, setSetting, setSecret, botToken, escapeHtml, randomToken, resetCaches } from './util.js';
import { tg } from './telegram.js';
import { webhookSecret } from './auth.js';

export async function applySchema(env) {
  const stmts = SCHEMA_SQL.split('\n')
    .filter((l) => !l.trim().startsWith('--'))
    .join('\n')
    .split(';')
    .map((x) => x.trim())
    .filter(Boolean);
  await env.DB.batch(stmts.map((sql) => env.DB.prepare(sql)));
  return stmts.length;
}

export const COMMANDS = [
  { command: 'start', description: 'Главное меню' },
  { command: 'order', description: 'Заказать бота под ключ' },
  { command: 'orders', description: 'Мои заказы' },
  { command: 'app', description: 'Открыть приложение' },
  { command: 'new', description: 'Новый диалог / выбор режима' },
  { command: 'image', description: 'Сгенерировать изображение' },
  { command: 'plans', description: 'Тарифы и оплата' },
  { command: 'profile', description: 'Профиль и баланс' },
  { command: 'ref', description: 'Пригласить друга' },
  { command: 'promo', description: 'Ввести промокод' },
  { command: 'support', description: 'Поддержка' },
  { command: 'paysupport', description: 'Вопросы по оплате' },
  { command: 'terms', description: 'Условия использования' },
  { command: 'privacy', description: 'Конфиденциальность' },
];

export async function configureBot(env, origin, token) {
  const me = await tg(env, 'getMe', {}, token);
  const appUrl = origin + '/app/';
  await tg(env, 'setWebhook', {
    url: origin + '/tg/webhook',
    secret_token: await webhookSecret(token),
    allowed_updates: ['message', 'callback_query', 'pre_checkout_query', 'my_chat_member'],
    max_connections: 40,
  }, token);
  await tg(env, 'setMyCommands', { commands: COMMANDS }, token);
  await tg(env, 'setChatMenuButton', { menu_button: { type: 'web_app', text: 'Открыть', web_app: { url: appUrl } } }, token);
  await tg(env, 'setMyDescription', { description: BRAND.description.slice(0, 512) }, token).catch(() => {});
  await tg(env, 'setMyShortDescription', { short_description: BRAND.shortDescription.slice(0, 120) }, token).catch(() => {});
  await setSetting(env, 'bot_username', me.username);
  await setSetting(env, 'app_url', origin);
  return me;
}

function page(title, body) {
  return new Response(
    `<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title><style>
body{margin:0;font:16px/1.5 -apple-system,system-ui,sans-serif;background:#0b0f1a;color:#e8ecf5;padding:24px 16px}
.c{max-width:560px;margin:0 auto}h1{font-size:24px;margin:0 0 4px}.m{color:#8b93a7;font-size:14px}
.card{background:#141a2a;border:1px solid #232b40;border-radius:16px;padding:18px;margin:16px 0}
input{width:100%;box-sizing:border-box;padding:14px;border-radius:12px;border:1px solid #2c3550;background:#0b0f1a;color:#fff;font-size:16px}
button,.b{display:block;width:100%;box-sizing:border-box;margin-top:12px;padding:14px;border:0;border-radius:12px;background:linear-gradient(135deg,#7c5cff,#22d3ee);color:#fff;font-weight:700;font-size:16px;text-align:center;text-decoration:none}
.ok{color:#4ade80}.bad{color:#f87171}code{background:#0b0f1a;padding:2px 6px;border-radius:6px;word-break:break-all}
ol{padding-left:20px}li{margin:6px 0}
</style></head><body><div class="c"><h1>⚡ ${BRAND.name}</h1><div class="m">Настройка сервиса</div>${body}</div></body></html>`,
    { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' } }
  );
}

function keyOk(env, key) {
  if (!env.SETUP_KEY || !key || key.length !== env.SETUP_KEY.length) return false;
  let r = 0;
  for (let i = 0; i < key.length; i++) r |= key.charCodeAt(i) ^ env.SETUP_KEY.charCodeAt(i);
  return r === 0;
}

export async function handleSetup(env, req) {
  const url = new URL(req.url);
  const key = url.searchParams.get('key') || '';
  if (!keyOk(env, key)) return page('Нет доступа', '<div class="card bad">Неверный ключ настройки.</div>');
  const origin = url.origin;
  let msg = '';
  try {
    await applySchema(env);
  } catch (e) {
    return page('Ошибка', `<div class="card bad">Не удалось подготовить базу данных: ${escapeHtml(e.message)}</div>`);
  }

  if (req.method === 'POST') {
    const form = await req.formData();
    const token = String(form.get('token') || '').trim();
    const action = String(form.get('action') || 'token');
    try {
      if (action === 'token') {
        if (!/^\d{6,12}:[A-Za-z0-9_-]{30,}$/.test(token)) throw new Error('Похоже, это не токен бота. Скопируйте его из @BotFather целиком.');
        await tg(env, 'getMe', {}, token);
        if (!env.BOT_TOKEN) await setSecret(env, 'bot_token', token);
        resetCaches();
        await configureBot(env, origin, env.BOT_TOKEN || token);
      } else if (action === 'refresh') {
        const t = await botToken(env);
        if (!t) throw new Error('Сначала сохраните токен бота');
        await configureBot(env, origin, t);
      } else if (action === 'claim') {
        await setSetting(env, 'claim_token', randomToken(12));
      }
      msg = '<div class="card ok">✅ Готово!</div>';
    } catch (e) {
      msg = `<div class="card bad">❌ ${escapeHtml(e.message)}</div>`;
    }
  }

  resetCaches();
  const s = await getSettings(env, true);
  const token = await botToken(env);
  let claimToken = s.claim_token;
  if (token && s.bot_username && !(s.admins || []).length && !claimToken) {
    claimToken = randomToken(12);
    await setSetting(env, 'claim_token', claimToken);
  }
  const k = encodeURIComponent(key);
  let body = msg;
  body += `<div class="card"><b>Шаг 1. Токен бота</b><div class="m">${token ? '<span class="ok">✅ Токен сохранён</span>' + (s.bot_username ? ` — бот @${escapeHtml(s.bot_username)}` : '') : 'Создайте бота в @BotFather (команда /newbot) и вставьте сюда токен.'}</div>
<form method="post" action="/setup?key=${k}"><input type="hidden" name="action" value="token">
<input name="token" type="password" autocomplete="off" placeholder="123456789:AA..." ${token ? '' : 'required'}>
<button>${token ? 'Заменить токен' : 'Сохранить и подключить'}</button></form></div>`;
  if (token) {
    body += `<div class="card"><b>Шаг 2. Стать владельцем</b><div class="m">${(s.admins || []).length ? `<span class="ok">✅ Администраторов: ${s.admins.length}</span>` : 'Нажмите кнопку — откроется Telegram, нажмите «Запустить».'}</div>`;
    if (claimToken && s.bot_username) {
      body += `<a class="b" href="https://t.me/${escapeHtml(s.bot_username)}?start=claim_${claimToken}">👑 Стать владельцем бота</a>`;
    } else {
      body += `<form method="post" action="/setup?key=${k}"><input type="hidden" name="action" value="claim"><button>Создать ссылку для ещё одного администратора</button></form>`;
    }
    body += `</div><div class="card"><b>Обслуживание</b><form method="post" action="/setup?key=${k}"><input type="hidden" name="action" value="refresh"><button>🔄 Обновить вебхук, меню и команды</button></form></div>`;
  }
  return page('Настройка', body);
}
