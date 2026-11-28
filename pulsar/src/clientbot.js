// Движок ботов клиентов. Один код обслуживает всех клиентов:
// • демо — внутри главного бота (ссылка ?start=demo_<slug>), так владелец и клиент видят готового бота сразу;
// • боевой режим — под username клиента: токен из @BotFather, вебхук /cb/<id> на нашем Worker.
import { one, all, run, changes, now, today, escapeHtml as e, logError, randomToken } from './util.js';
import { tg } from './telegram.js';
import * as ai from './ai.js';

export const FEATURES = {
  catalog: { title: 'Каталог услуг с ценами', icon: '📋', desc: 'Каталог услуг и цен с кнопками' },
  requests: { title: 'Приём заявок и записи', icon: '📝', desc: 'Приём заявок: имя, телефон, комментарий — сразу вам в Telegram' },
  ai: { title: 'AI-ответы на вопросы', icon: '🤖', desc: 'Отвечает на вопросы клиентов 24/7 по информации о вашем бизнесе' },
  faq: { title: 'Частые вопросы', icon: '❓', desc: 'Раздел «Частые вопросы»' },
  contacts: { title: 'Контакты и адрес', icon: '📞', desc: 'Контакты, адрес и часы работы' },
};

const BTN = {
  catalog: '📋 Услуги и цены',
  requests: '📝 Оставить заявку',
  faq: '❓ Частые вопросы',
  contacts: '📞 Контакты',
  about: 'ℹ️ О нас',
  exitDemo: '⬅️ Выйти из демо',
  cancel: 'Отмена',
};

export const parseCfg = (bot) => {
  try {
    return JSON.parse(bot.config);
  } catch {
    return { name: 'Бот', welcome: 'Здравствуйте!', about: '', services: [], contacts: '', faq: [], features: [] };
  }
};
const has = (cfg, f) => (cfg.features || []).includes(f);

function menuKeyboard(cfg, demo) {
  const items = [];
  if (has(cfg, 'catalog') && cfg.services.length) items.push(BTN.catalog);
  if (has(cfg, 'requests')) items.push(BTN.requests);
  if (has(cfg, 'faq') && cfg.faq.length) items.push(BTN.faq);
  if (has(cfg, 'contacts')) items.push(BTN.contacts);
  items.push(BTN.about);
  const rows = [];
  for (let i = 0; i < items.length; i += 2) rows.push(items.slice(i, i + 2).map((text) => ({ text })));
  if (demo) rows.push([{ text: BTN.exitDemo }]);
  return { keyboard: rows, resize_keyboard: true, is_persistent: true };
}

function makeCtx(env, s, bot, { token, demo, chatId, from }) {
  const cfg = parseCfg(bot);
  const say = (text, extra = {}) =>
    tg(env, 'sendMessage', { chat_id: chatId, text, parse_mode: 'HTML', link_preview_options: { is_disabled: true }, ...extra }, token || undefined);
  return { env, s, bot, cfg, token, demo, chatId, from, say };
}

async function getCU(env, botId, from) {
  const t = now();
  await run(
    env,
    `INSERT INTO client_users(bot_id, user_id, first_name, username, created_at, last_seen) VALUES(?, ?, ?, ?, ?, ?)
     ON CONFLICT(bot_id, user_id) DO UPDATE SET first_name = excluded.first_name, username = excluded.username, last_seen = excluded.last_seen`,
    botId, from.id, from.first_name || null, from.username || null, t, t
  );
  return one(env, 'SELECT * FROM client_users WHERE bot_id = ? AND user_id = ?', botId, from.id);
}
const setCU = (env, botId, userId, state, draft) =>
  run(env, 'UPDATE client_users SET state = ?, draft = ? WHERE bot_id = ? AND user_id = ?', state, draft == null ? null : JSON.stringify(draft), botId, userId);

async function sendMenu(c, text) {
  return c.say(text || e(c.cfg.welcome), { reply_markup: menuKeyboard(c.cfg, c.demo) });
}

async function showCatalog(c) {
  const svc = c.cfg.services || [];
  const lines = svc.map((x) => `• <b>${e(x.name)}</b>${x.price ? ' — ' + e(x.price) : ''}`).join('\n');
  const kb = svc.slice(0, 20).map((x, i) => [{ text: `${x.name}${x.price ? ' · ' + x.price : ''}`.slice(0, 60), callback_data: 'cb:svc:' + i }]);
  return c.say(`<b>📋 Услуги и цены</b>\n\n${lines || 'Список скоро появится.'}`, kb.length ? { reply_markup: { inline_keyboard: kb } } : {});
}

async function showFaq(c) {
  const kb = (c.cfg.faq || []).map((f, i) => [{ text: f.q.slice(0, 60), callback_data: 'cb:faq:' + i }]);
  return c.say('<b>❓ Частые вопросы</b>\nВыберите вопрос:', { reply_markup: { inline_keyboard: kb } });
}

async function startRequest(c, service) {
  await setCU(c.env, c.bot.id, c.from.id, 'req:name', { service: service || '' });
  return c.say(`📝 ${e(c.cfg.request_intro || 'Оставьте заявку — мы свяжемся с вами.')}${service ? `\nУслуга: <b>${e(service)}</b>` : ''}\n\nКак вас зовут?`, {
    reply_markup: { keyboard: [[{ text: BTN.cancel }]], resize_keyboard: true },
  });
}

async function finishRequest(c, draft) {
  const t = now();
  const ins = await run(
    c.env,
    'INSERT INTO client_requests(bot_id, user_id, username, name, contact, service, comment, is_demo, created_at) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?)',
    c.bot.id, c.from.id, c.from.username || null, draft.name || '', draft.contact || '', draft.service || '', draft.comment || '', c.demo ? 1 : 0, t
  );
  await setCU(c.env, c.bot.id, c.from.id, null, null);
  const who = c.from.username ? '@' + e(c.from.username) : `<a href="tg://user?id=${c.from.id}">${e(c.from.first_name || 'клиент')}</a>`;
  const card =
    `📨 <b>Новая заявка №${ins.meta.last_row_id}</b>\n` +
    (draft.service ? `Услуга: ${e(draft.service)}\n` : '') +
    `Имя: ${e(draft.name)}\nКонтакт: ${e(draft.contact)}\nКомментарий: ${e(draft.comment || '—')}\nTelegram: ${who}`;
  await sendMenu(c, '✅ Спасибо! Заявка отправлена — с вами скоро свяжутся.');
  if (c.demo) {
    return c.say('👀 <i>Так эта заявка придёт владельцу бота:</i>\n\n' + card);
  }
  try {
    await tg(c.env, 'sendMessage', { chat_id: c.bot.admin_id, text: card, parse_mode: 'HTML' }, c.token);
  } catch (err) {
    // Владелец ещё не нажал Start в своём боте — дублируем через главный бот
    try {
      await tg(c.env, 'sendMessage', {
        chat_id: c.bot.admin_id,
        parse_mode: 'HTML',
        text: `${card}\n\n⚠️ Ваш бот @${e(c.bot.bot_username || '')} не может написать вам: откройте его и нажмите «Запустить», чтобы заявки приходили туда.`,
      });
    } catch (err2) {
      await logError(c.env, 'client request notify', err2);
    }
  }
}

async function aiAnswer(c, question) {
  const env = c.env;
  const d = today();
  const lim = c.s.order.ai_daily_per_bot;
  const r = await run(
    env,
    'UPDATE client_bots SET ai_used = CASE WHEN ai_date = ? THEN ai_used + 1 ELSE 1 END, ai_date = ? WHERE id = ? AND (ai_date != ? OR ai_date IS NULL OR ai_used < ?)',
    d, d, c.bot.id, d, lim
  );
  const fallback = () =>
    c.say(
      has(c.cfg, 'requests') ? 'Чтобы ответить точно, оставьте заявку — с вами свяжутся 🙂' : 'Выберите пункт меню 👇',
      has(c.cfg, 'requests') ? { reply_markup: { inline_keyboard: [[{ text: BTN.requests, callback_data: 'cb:req:-1' }]] } } : {}
    );
  if (changes(r) !== 1) return fallback();
  try {
    await ai.checkBudget(env, c.s, true);
  } catch {
    return fallback();
  }
  const cfg = c.cfg;
  const info =
    `Компания: ${cfg.name}\nО компании: ${cfg.about}\nУслуги и цены:\n${(cfg.services || []).map((x) => `- ${x.name}${x.price ? ': ' + x.price : ''}${x.desc ? ' (' + x.desc + ')' : ''}`).join('\n')}\n` +
    `Контакты: ${cfg.contacts}\nЧастые вопросы:\n${(cfg.faq || []).map((f) => `В: ${f.q}\nО: ${f.a}`).join('\n')}`;
  const sys =
    `Ты — вежливый AI-помощник в Telegram-боте компании «${cfg.name}». Отвечай коротко (до 600 символов) на русском, только на основе информации ниже. ` +
    'Если ответа нет в информации — честно скажи, что уточнит менеджер, и предложи оставить заявку. Не выдумывай цены, сроки, скидки и факты. ' +
    'Не обсуждай темы, не связанные с компанией. Ты — нейросеть, не выдавай себя за человека. /no_think\n\nИНФОРМАЦИЯ:\n' + info;
  try {
    const res = await ai.chat(env, c.s, 'fast', [{ role: 'system', content: sys }, { role: 'user', content: String(question).slice(0, 1000) }], 500);
    await ai.addCost(env, res.cost, true);
    const extra = has(cfg, 'requests') ? { reply_markup: { inline_keyboard: [[{ text: BTN.requests, callback_data: 'cb:req:-1' }]] } } : {};
    return c.say('🤖 ' + e(res.text), extra);
  } catch (err) {
    await logError(env, 'client ai', err);
    return fallback();
  }
}

// ---------- обработка сообщений ----------
export async function handleClientMessage(env, s, bot, opts, msg) {
  const c = makeCtx(env, s, bot, opts);
  const cu = await getCU(env, bot.id, c.from);
  const text = (msg.text || '').trim();

  if (text.startsWith('/start')) {
    await setCU(env, bot.id, c.from.id, null, null);
    return sendMenu(c);
  }
  // команды владельца бота (боевой режим)
  if (!c.demo && c.from.id === bot.admin_id && (text === '/requests' || text === '/stats')) {
    if (text === '/stats') {
      const u = await one(env, 'SELECT COUNT(*) AS n FROM client_users WHERE bot_id = ?', bot.id);
      const r = await one(env, 'SELECT COUNT(*) AS n FROM client_requests WHERE bot_id = ? AND is_demo = 0', bot.id);
      return c.say(`📊 Пользователей бота: ${u.n}\nЗаявок: ${r.n}`);
    }
    const rows = await all(env, 'SELECT * FROM client_requests WHERE bot_id = ? AND is_demo = 0 ORDER BY id DESC LIMIT 10', bot.id);
    return c.say(rows.length ? '<b>Последние заявки</b>\n\n' + rows.map((r) => `№${r.id} · ${new Date(r.created_at * 1000).toLocaleString('ru-RU', { timeZone: 'Europe/Moscow' })}\n${e(r.service ? r.service + ' · ' : '')}${e(r.name)} · ${e(r.contact)}${r.username ? ' · @' + e(r.username) : ''}\n${e(r.comment || '')}`).join('\n\n') : 'Заявок пока нет.');
  }
  if (text === BTN.cancel || text === '/cancel') {
    await setCU(env, bot.id, c.from.id, null, null);
    return sendMenu(c, 'Хорошо, отменено.');
  }

  // пошаговая заявка
  if (cu.state && cu.state.startsWith('req:')) {
    let draft = {};
    try {
      draft = JSON.parse(cu.draft || '{}');
    } catch {}
    if (cu.state === 'req:name') {
      if (text.length < 2 || text.length > 60) return c.say('Напишите, пожалуйста, имя (2–60 символов).');
      draft.name = text;
      await setCU(env, bot.id, c.from.id, 'req:contact', draft);
      return c.say('Оставьте телефон для связи — нажмите кнопку ниже или напишите номер / @username.', {
        reply_markup: { keyboard: [[{ text: '📱 Отправить мой номер', request_contact: true }], [{ text: BTN.cancel }]], resize_keyboard: true },
      });
    }
    if (cu.state === 'req:contact') {
      const contact = msg.contact ? msg.contact.phone_number : text;
      if (!contact || contact.length < 5 || contact.length > 60) return c.say('Укажите телефон или @username (от 5 символов).');
      draft.contact = contact;
      await setCU(env, bot.id, c.from.id, 'req:comment', draft);
      return c.say('Комментарий: удобные дата и время, пожелания. Если нечего добавить — отправьте «-».', {
        reply_markup: { keyboard: [[{ text: '-' }], [{ text: BTN.cancel }]], resize_keyboard: true },
      });
    }
    if (cu.state === 'req:comment') {
      draft.comment = text === '-' ? '' : text.slice(0, 500);
      return finishRequest(c, draft);
    }
  }

  switch (text) {
    case BTN.catalog:
      return showCatalog(c);
    case BTN.requests:
      return has(c.cfg, 'requests') ? startRequest(c) : sendMenu(c);
    case BTN.faq:
      return showFaq(c);
    case BTN.contacts:
      return c.say(`<b>📞 Контакты</b>\n\n${e(c.cfg.contacts)}`);
    case BTN.about:
      return c.say(`<b>ℹ️ ${e(c.cfg.name)}</b>\n\n${e(c.cfg.about)}`);
  }
  if (!text) return sendMenu(c, 'Выберите пункт меню 👇');
  if (has(c.cfg, 'ai')) return aiAnswer(c, text);
  return sendMenu(c, 'Выберите пункт меню 👇');
}

export async function handleClientCallback(env, s, bot, opts, q) {
  const c = makeCtx(env, s, bot, opts);
  await tg(env, 'answerCallbackQuery', { callback_query_id: q.id }, opts.token || undefined).catch(() => {});
  await getCU(env, bot.id, c.from);
  const [, act, arg] = (q.data || '').split(':');
  const i = Number(arg);
  if (act === 'svc') {
    const x = c.cfg.services[i];
    if (!x) return;
    return c.say(`<b>${e(x.name)}</b>${x.price ? `\nЦена: <b>${e(x.price)}</b>` : ''}${x.desc ? `\n\n${e(x.desc)}` : ''}`, has(c.cfg, 'requests') ? { reply_markup: { inline_keyboard: [[{ text: '📝 Записаться / заказать', callback_data: 'cb:req:' + i }]] } } : {});
  }
  if (act === 'req') return has(c.cfg, 'requests') ? startRequest(c, i >= 0 && c.cfg.services[i] ? c.cfg.services[i].name : '') : null;
  if (act === 'faq') {
    const f = c.cfg.faq[i];
    if (f) return c.say(`<b>${e(f.q)}</b>\n\n${e(f.a)}`);
  }
}

// ---------- боевой режим ----------
export async function connectClientBot(env, s, botId, token) {
  const me = await tg(env, 'getMe', {}, token).catch(() => {
    throw new Error('Telegram не принял токен. Проверьте, что скопировали его полностью.');
  });
  if (s.bot_username && me.username === s.bot_username) throw new Error('Это токен нашего бота, нужен токен вашего нового бота.');
  const other = await one(env, "SELECT id FROM client_bots WHERE bot_username = ? AND id != ? AND status = 'live'", me.username, botId);
  if (other) throw new Error('Этот бот уже подключён к другому заказу.');
  const bot = await one(env, 'SELECT * FROM client_bots WHERE id = ?', botId);
  const cfg = parseCfg(bot);
  const secret = randomToken(24);
  await tg(env, 'setWebhook', { url: `${s.app_url}/cb/${botId}`, secret_token: secret, allowed_updates: ['message', 'callback_query'], drop_pending_updates: true }, token);
  await tg(env, 'setMyCommands', { commands: [{ command: 'start', description: 'Главное меню' }] }, token).catch(() => {});
  await tg(env, 'setMyDescription', { description: String(cfg.bot_description || cfg.about || '').slice(0, 512) }, token).catch(() => {});
  await tg(env, 'setMyShortDescription', { short_description: String(cfg.about || '').slice(0, 120) }, token).catch(() => {});
  await run(
    env,
    "UPDATE client_bots SET token = ?, bot_username = ?, webhook_secret = ?, status = 'live', updated_at = ? WHERE id = ?",
    token, me.username, secret, now(), botId
  );
  return me;
}

export async function disableClientBot(env, botId) {
  const bot = await one(env, 'SELECT * FROM client_bots WHERE id = ?', botId);
  if (!bot) return false;
  if (bot.token) await tg(env, 'deleteWebhook', {}, bot.token).catch(() => {});
  await run(env, "UPDATE client_bots SET status = 'disabled', updated_at = ? WHERE id = ?", now(), botId);
  return true;
}

export async function handleClientWebhook(env, s, botId, secretHeader, update) {
  const bot = await one(env, 'SELECT * FROM client_bots WHERE id = ?', botId);
  if (!bot || bot.status !== 'live' || !bot.webhook_secret || secretHeader !== bot.webhook_secret) return 403;
  if (update.update_id != null) {
    const r = await run(env, 'INSERT OR IGNORE INTO client_updates_seen(bot_id, update_id, created_at) VALUES(?, ?, ?)', botId, update.update_id, now());
    if (changes(r) !== 1) return 200;
  }
  const msg = update.message;
  if (msg && msg.from && !msg.from.is_bot && msg.chat.type === 'private') {
    await handleClientMessage(env, s, bot, { token: bot.token, demo: false, chatId: msg.chat.id, from: msg.from }, msg);
  } else if (update.callback_query) {
    const q = update.callback_query;
    await handleClientCallback(env, s, bot, { token: bot.token, demo: false, chatId: q.message ? q.message.chat.id : q.from.id, from: q.from }, q);
  }
  return 200;
}

// ---------- демо внутри главного бота ----------
export async function startDemo(env, s, chatId, from, slug) {
  const bot = await one(env, "SELECT * FROM client_bots WHERE slug = ? AND status != 'disabled'", slug);
  if (!bot) return null;
  await run(env, 'UPDATE users SET state = ? WHERE id = ?', 'demo:' + bot.id, from.id);
  const cfg = parseCfg(bot);
  await tg(env, 'sendMessage', {
    chat_id: chatId,
    parse_mode: 'HTML',
    text: `🔎 <b>Демо бота «${e(cfg.name)}»</b>\nТак его увидят клиенты. Попробуйте кнопки, оставьте тестовую заявку или задайте вопрос.\nВыйти — «${BTN.exitDemo}».`,
  });
  await handleClientMessage(env, s, bot, { token: null, demo: true, chatId, from }, { text: '/start' });
  return bot;
}

export async function demoMessage(env, s, botId, msg) {
  const bot = await one(env, "SELECT * FROM client_bots WHERE id = ? AND status != 'disabled'", botId);
  if (!bot) return false;
  await handleClientMessage(env, s, bot, { token: null, demo: true, chatId: msg.chat.id, from: msg.from }, msg);
  return true;
}

export async function demoCallback(env, s, botId, q) {
  const bot = await one(env, "SELECT * FROM client_bots WHERE id = ? AND status != 'disabled'", botId);
  if (!bot) return false;
  await handleClientCallback(env, s, bot, { token: null, demo: true, chatId: q.message ? q.message.chat.id : q.from.id, from: q.from }, q);
  return true;
}

export const EXIT_DEMO = BTN.exitDemo;
