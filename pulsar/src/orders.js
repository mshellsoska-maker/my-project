// «Бот под ключ»: бриф → оплата владельцу (карта/СБП, ручное подтверждение) или ⭐ →
// AI собирает Telegram-бота для бизнеса клиента → владелец получает @username клиента + ссылку на готового бота →
// клиент присылает токен из @BotFather → бот работает под его именем на нашем сервере.
import { one, all, run, changes, now, escapeHtml as e, logError, isAdmin, randomToken } from './util.js';
import { tg, send, safeSend, sendDocumentText } from './telegram.js';
import * as ai from './ai.js';
import { FEATURES, connectClientBot } from './clientbot.js';

// ---------------- бриф ----------------
export const STEPS = [
  { key: 'name', q: '1/6. Как называется ваш бизнес или проект?', min: 2, max: 80 },
  { key: 'about', q: '2/6. Чем вы занимаетесь? 1–3 предложения: что продаёте или какие услуги, для кого, в каком городе.', min: 10, max: 800 },
  { key: 'services', q: '3/6. Услуги/товары и цены — каждую с новой строки.\nНапример:\nМаникюр с покрытием — 1500 ₽\nДизайн — от 300 ₽', min: 3, max: 1500 },
  { key: 'contacts', q: '4/6. Контакты, адрес и часы работы — что бот будет показывать вашим клиентам.', min: 5, max: 600 },
  { key: 'features', q: '5/6. Что должен уметь бот? Отметьте нужное и нажмите «Готово».', buttons: true },
  { key: 'faq', q: '6/6. Частые вопросы клиентов и ответы на них (бот будет на них отвечать). Можно пропустить — составим сами по описанию, без выдуманных фактов.', min: 0, max: 1500, skip: true },
];
const stepIndex = (key) => STEPS.findIndex((x) => x.key === key);
const DEFAULT_FEATURES = Object.keys(FEATURES);

export function safeJson(t) {
  try {
    const o = JSON.parse(t || '{}');
    return o && typeof o === 'object' ? o : {};
  } catch {
    return {};
  }
}

export async function startBrief(env, s, chatId, userId) {
  if (!s.order.enabled) return send(env, chatId, 'Приём заказов временно приостановлен.');
  await run(env, "UPDATE users SET state = 'ord:name', order_draft = '{}' WHERE id = ?", userId);
  await send(
    env,
    chatId,
    `🤖 <b>Telegram-бот для вашего бизнеса — ${s.order.price_rub} ₽</b>\n\n` +
      `Что будет уметь ваш бот:\n` +
      Object.values(FEATURES).map((f) => `${f.icon} ${f.desc}`).join('\n') +
      `\n\nБот работает 24/7 на нашем сервере — вам не нужен компьютер или хостинг. Заявки приходят вам в Telegram.\n\n` +
      `Ответьте на 6 вопросов (≈3 минуты). Бот будет готов ${e(s.order.eta_text)} после подтверждения оплаты. Отмена — /cancel.`
  );
  return askStep(env, chatId, 'name', {});
}

function featuresKeyboard(selected) {
  const rows = Object.entries(FEATURES).map(([k, f]) => [{ text: `${selected.includes(k) ? '✅' : '⬜️'} ${f.title}`, callback_data: 'ord:feat:' + k }]);
  rows.push([{ text: 'Готово ➡️', callback_data: 'ord:featdone' }]);
  return { inline_keyboard: rows };
}

async function askStep(env, chatId, key, draft) {
  const st = STEPS[stepIndex(key)];
  if (st.buttons) return send(env, chatId, st.q, { reply_markup: featuresKeyboard(draft.features || DEFAULT_FEATURES) });
  const extra = st.skip ? { reply_markup: { inline_keyboard: [[{ text: 'Пропустить', callback_data: 'ord:skip' }]] } } : {};
  return send(env, chatId, e(st.q), extra);
}

const nextKey = (key) => {
  const i = stepIndex(key);
  return i >= 0 && i < STEPS.length - 1 ? STEPS[i + 1].key : null;
};

export async function handleBriefAnswer(env, s, chatId, u, key, value) {
  const st = STEPS[stepIndex(key)];
  if (!st) return;
  const draft = safeJson(u.order_draft);
  if (!st.buttons) {
    value = String(value || '').trim();
    if (value.length < st.min || value.length > st.max) return send(env, chatId, `Ответ должен быть от ${st.min} до ${st.max} символов. Попробуйте ещё раз.`);
    draft[key] = value;
  } else {
    draft.features = draft.features || DEFAULT_FEATURES;
  }
  const nk = nextKey(key);
  await run(env, 'UPDATE users SET order_draft = ?, state = ? WHERE id = ?', JSON.stringify(draft), nk ? 'ord:' + nk : 'ord:confirm', u.id);
  if (nk) return askStep(env, chatId, nk, draft);
  return showSummary(env, s, chatId, draft);
}

export function briefText(b) {
  const feats = (b.features || DEFAULT_FEATURES).map((k) => FEATURES[k] && FEATURES[k].title).filter(Boolean).join(', ');
  return (
    `<b>Название:</b> ${e(b.name)}\n<b>Деятельность:</b> ${e(b.about)}\n<b>Услуги и цены:</b>\n${e(b.services)}\n` +
    `<b>Контакты:</b> ${e(b.contacts)}\n<b>Функции:</b> ${e(feats)}\n<b>Вопросы-ответы:</b> ${e(b.faq || 'составим сами')}`
  );
}

async function showSummary(env, s, chatId, draft) {
  return send(env, chatId, `📝 <b>Проверьте заявку</b>\n\n${briefText(draft)}\n\nСтоимость: <b>${s.order.price_rub} ₽</b>`, {
    reply_markup: {
      inline_keyboard: [[{ text: '✅ Всё верно — оформить заказ', callback_data: 'ord:confirm' }], [{ text: '✏️ Заполнить заново', callback_data: 'ord:restart' }]],
    },
  });
}

// ---------------- заказ и оплата ----------------
export async function createOrder(env, s, u) {
  const b = safeJson(u.order_draft);
  for (const st of STEPS) if (!st.skip && !st.buttons && !b[st.key]) throw new Error('Заявка заполнена не полностью');
  b.features = (b.features || DEFAULT_FEATURES).filter((k) => FEATURES[k]);
  const open = await one(env, "SELECT COUNT(*) AS n FROM bot_orders WHERE user_id = ? AND status IN ('awaiting_payment','payment_claimed')", u.id);
  if (open.n >= 3) throw new Error('У вас уже есть неоплаченные заказы. Оплатите или отмените их в /orders.');
  const t = now();
  const r = await run(
    env,
    'INSERT INTO bot_orders(user_id, username, first_name, brief, price_rub, stars, created_at, updated_at) VALUES(?, ?, ?, ?, ?, ?, ?, ?)',
    u.id, u.username || null, u.first_name || null, JSON.stringify(b), s.order.price_rub, s.order.stars, t, t
  );
  await run(env, 'UPDATE users SET state = NULL, order_draft = NULL WHERE id = ?', u.id);
  return r.meta.last_row_id;
}

export function payKeyboard(s, orderId) {
  const rows = [];
  if (s.order.card_enabled && s.order.pay_instructions) rows.push([{ text: '💳 Я оплатил(а) переводом', callback_data: 'ord:paid:' + orderId }]);
  if (s.order.stars_enabled && s.payments_mode === 'live') rows.push([{ text: `⭐ Оплатить ${s.order.stars} Stars`, callback_data: 'ord:stars:' + orderId }]);
  rows.push([{ text: '✖️ Отменить заказ', callback_data: 'ord:cancel:' + orderId }]);
  return { inline_keyboard: rows };
}

export function payText(s, orderId) {
  let t = `🧾 <b>Заказ №${orderId}</b> — Telegram-бот под ключ, <b>${s.order.price_rub} ₽</b>\n\n`;
  const card = s.order.card_enabled && s.order.pay_instructions;
  const stars = s.order.stars_enabled && s.payments_mode === 'live';
  if (card) {
    t += `💳 <b>Оплата переводом</b>\n${e(s.order.pay_instructions)}\nВ комментарии к переводу укажите: <code>Заказ ${orderId}</code>\n`;
    t += `После перевода нажмите «Я оплатил(а)». Мы проверим поступление вручную.\n\n`;
  }
  if (stars) t += `⭐ Или оплатите звёздами Telegram — ${s.order.stars} ⭐, подтверждение мгновенное.\n\n`;
  if (!card && !stars) t += `⚙️ Приём оплаты настраивается. Мы напишем вам, как только можно будет оплатить. Заказ сохранён.\n\n`;
  t += `Бот будет готов ${e(s.order.eta_text)} после подтверждения оплаты. Оформляя заказ, вы принимаете /terms.`;
  return t;
}

async function linkAdminMsg(env, m, refId) {
  if (m && m.chat) await run(env, 'INSERT OR REPLACE INTO admin_links(msg_id, chat_id, kind, ref_id) VALUES(?, ?, ?, ?)', m.message_id, m.chat.id, 'order', refId);
}

export function clientRef(o) {
  return o.username ? `@${e(o.username)}` : `<a href="tg://user?id=${o.user_id}">${e(o.first_name || 'клиент')}</a> (без username, id ${o.user_id})`;
}

export async function notifyOwners(env, s, text, extra, refId) {
  for (const id of s.admins || []) {
    const m = await safeSend(env, id, text, extra);
    if (refId) await linkAdminMsg(env, m, refId);
  }
}

export async function claimPaid(env, s, chatId, userId, orderId) {
  const o = await one(env, 'SELECT * FROM bot_orders WHERE id = ? AND user_id = ?', orderId, userId);
  if (!o) return send(env, chatId, 'Заказ не найден.');
  if (o.status !== 'awaiting_payment') return send(env, chatId, statusText(s, o));
  await run(env, "UPDATE bot_orders SET status = 'payment_claimed', pay_method = 'card', claimed_at = ?, updated_at = ? WHERE id = ?", now(), now(), orderId);
  await send(
    env,
    chatId,
    `🙏 Спасибо! Проверяем поступление оплаты по заказу №${orderId}.\nСразу после подтверждения начнём работу — бот будет готов <b>${e(s.order.eta_text)}</b>. Мы напишем вам здесь, в Telegram.`
  );
  await notifyOwners(
    env,
    s,
    `💳 <b>Клиент сообщил об оплате</b> — заказ №${orderId}, <b>${o.price_rub} ₽</b>\nКлиент: ${clientRef(o)}\n\n${briefText(safeJson(o.brief))}\n\n` +
      `Проверьте поступление в банковском приложении (комментарий «Заказ ${orderId}») и нажмите кнопку. Скриншот перевода — не подтверждение.`,
    { reply_markup: { inline_keyboard: [[{ text: '✅ Оплата получена', callback_data: 'ord:ok:' + orderId }, { text: '❌ Оплаты нет', callback_data: 'ord:no:' + orderId }]] } },
    orderId
  );
}

export async function confirmPayment(env, s, orderId, method) {
  const r = await run(
    env,
    "UPDATE bot_orders SET status = 'paid', pay_method = COALESCE(?, pay_method), paid_at = ?, updated_at = ? WHERE id = ? AND status IN ('awaiting_payment','payment_claimed')",
    method, now(), now(), orderId
  );
  if (changes(r) !== 1) return false;
  const o = await one(env, 'SELECT * FROM bot_orders WHERE id = ?', orderId);
  await safeSend(env, o.user_id, `✅ Оплата по заказу №${orderId} подтверждена! Спасибо.\nВаш бот будет готов <b>${e(s.order.eta_text)}</b> — мы напишем вам здесь, в Telegram.`);
  await generateAndDeliver(env, s, orderId);
  return true;
}

export async function rejectClaim(env, s, orderId) {
  const r = await run(env, "UPDATE bot_orders SET status = 'awaiting_payment', updated_at = ? WHERE id = ? AND status = 'payment_claimed'", now(), orderId);
  if (changes(r) !== 1) return false;
  const o = await one(env, 'SELECT * FROM bot_orders WHERE id = ?', orderId);
  await safeSend(
    env,
    o.user_id,
    `⚠️ Мы пока не видим оплату по заказу №${orderId}. Проверьте реквизиты и комментарий к переводу. Если вы уже оплатили — нажмите /support и опишите ситуацию.`,
    { reply_markup: payKeyboard(s, orderId) }
  );
  return true;
}

export async function cancelOrder(env, userId, orderId) {
  const r = await run(env, "UPDATE bot_orders SET status = 'canceled', updated_at = ? WHERE id = ? AND user_id = ? AND status = 'awaiting_payment'", now(), orderId, userId);
  return changes(r) === 1;
}

export function statusText(s, o) {
  const map = {
    awaiting_payment: '⏳ ожидает оплаты',
    payment_claimed: '🔎 проверяем оплату',
    paid: `🛠 оплачен, бот будет готов ${s.order.eta_text}`,
    generating: `🛠 в работе, бот будет готов ${s.order.eta_text}`,
    ready: `🛠 в работе, бот будет готов ${s.order.eta_text}`,
    sent: '✅ бот готов — осталось подключить токен',
    live: '🟢 бот запущен',
    canceled: '✖️ отменён',
  };
  return `Заказ №${o.id} от ${new Date(o.created_at * 1000).toLocaleDateString('ru-RU')}: ${map[o.status] || o.status}`;
}

export async function listOrdersText(env, s, userId) {
  const rows = await all(env, 'SELECT * FROM bot_orders WHERE user_id = ? ORDER BY id DESC LIMIT 10', userId);
  if (!rows.length) return { text: 'У вас пока нет заказов. Нажмите «🤖 Бот под ключ», чтобы оформить.', kb: null };
  const pending = rows.find((o) => o.status === 'awaiting_payment');
  const toConnect = rows.find((o) => o.status === 'sent');
  let kb = null;
  if (pending) kb = payKeyboard(s, pending.id);
  else if (toConnect) kb = { inline_keyboard: [[{ text: '🔌 Подключить моего бота', callback_data: 'ord:connect:' + toConnect.id }]] };
  return { text: '<b>🧾 Мои заказы</b>\n\n' + rows.map((o) => statusText(s, o)).join('\n\n'), kb };
}

// ---------------- сборка бота ----------------
function parseServices(text) {
  return String(text || '')
    .split('\n')
    .map((l) => l.trim().replace(/^[-•*\d.)\s]+/, ''))
    .filter(Boolean)
    .slice(0, 30)
    .map((l) => {
      const m = l.match(/^(.*?)\s*[—–:-]\s*((?:от\s*)?[\d\s.,]+\s*(?:₽|руб\.?|р\.?|rub)?.*)$/i);
      return m && /\d/.test(m[2]) ? { name: m[1].trim().slice(0, 60), price: m[2].trim().slice(0, 40) } : { name: l.slice(0, 60), price: '' };
    });
}

function extractJson(text) {
  const a = text.indexOf('{');
  const b = text.lastIndexOf('}');
  if (a < 0 || b <= a) return null;
  try {
    return JSON.parse(text.slice(a, b + 1));
  } catch {
    return null;
  }
}
const str = (v, max, def = '') => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : def);

export async function generateConfig(env, s, b) {
  const sys =
    'Ты — копирайтер Telegram-ботов для малого бизнеса. По брифу клиента подготовь тексты для его бота на русском языке. ' +
    'Пиши дружелюбно, коротко, по делу, можно 1–2 уместных эмодзи. СТРОГО ЗАПРЕЩЕНО выдумывать факты: цены, адреса, телефоны, сроки, гарантии, скидки, отзывы, опыт работы — используй только бриф. ' +
    'Ответь ТОЛЬКО валидным JSON: {"welcome":"приветствие при /start до 350 символов","about":"о компании 2-4 предложения","service_desc":{"<название услуги из брифа>":"описание до 120 символов"},' +
    '"faq":[{"q":"вопрос","a":"ответ только по фактам из брифа"}],"request_intro":"приглашение оставить заявку до 150 символов","bot_description":"описание бота для Telegram до 200 символов"}. faq — 4-6 пунктов; если клиент дал вопросы-ответы, используй их.';
  const user = `Бриф:\nНазвание: ${b.name}\nДеятельность: ${b.about}\nУслуги и цены:\n${b.services}\nКонтакты: ${b.contacts}\nВопросы-ответы от клиента: ${b.faq || '—'}`;
  const r = await ai.chat(env, s, 'smart', [{ role: 'system', content: sys }, { role: 'user', content: user }], 1500);
  await ai.addCost(env, r.cost, true);
  const j = extractJson(r.text);
  if (!j) throw new Error('AI вернул не JSON');
  const sd = j.service_desc && typeof j.service_desc === 'object' ? j.service_desc : {};
  return {
    name: b.name.slice(0, 80),
    welcome: str(j.welcome, 500, `Здравствуйте! Это бот «${b.name}». Выберите, что вас интересует 👇`),
    about: str(j.about, 900, b.about),
    services: parseServices(b.services).map((x) => ({ ...x, desc: str(sd[x.name], 160) })),
    contacts: b.contacts.slice(0, 600),
    faq: (Array.isArray(j.faq) ? j.faq : []).slice(0, 8).map((f) => ({ q: str(f && f.q, 160), a: str(f && f.a, 600) })).filter((f) => f.q && f.a),
    request_intro: str(j.request_intro, 200, 'Оставьте заявку — мы свяжемся с вами.'),
    bot_description: str(j.bot_description, 250, b.about.slice(0, 250)),
    features: b.features && b.features.length ? b.features : DEFAULT_FEATURES,
  };
}

function slugify() {
  return 'b' + randomToken(5);
}

export function demoLink(s, slug) {
  return `https://t.me/${s.bot_username || 'bot'}?start=demo_${slug}`;
}

export async function generateAndDeliver(env, s, orderId) {
  const lock = await run(
    env,
    "UPDATE bot_orders SET status = 'generating', gen_attempts = gen_attempts + 1, updated_at = ? WHERE id = ? AND status IN ('paid','generating') AND gen_attempts < 5",
    now(), orderId
  );
  if (changes(lock) !== 1) return false;
  const o = await one(env, 'SELECT * FROM bot_orders WHERE id = ?', orderId);
  const b = safeJson(o.brief);
  try {
    const config = await generateConfig(env, s, b);
    const t = now();
    let botId = o.bot_id;
    let slug;
    if (botId) {
      await run(env, 'UPDATE client_bots SET config = ?, updated_at = ? WHERE id = ?', JSON.stringify(config), t, botId);
      slug = (await one(env, 'SELECT slug FROM client_bots WHERE id = ?', botId)).slug;
    } else {
      slug = slugify();
      const ins = await run(
        env,
        'INSERT INTO client_bots(order_id, admin_id, slug, config, created_at, updated_at) VALUES(?, ?, ?, ?, ?, ?)',
        orderId, o.user_id, slug, JSON.stringify(config), t, t
      );
      botId = ins.meta.last_row_id;
    }
    const live = await one(env, "SELECT status FROM client_bots WHERE id = ?", botId);
    await run(env, "UPDATE bot_orders SET bot_id = ?, status = ?, ready_at = ?, updated_at = ? WHERE id = ?", botId, live.status === 'live' ? 'live' : 'ready', t, t, orderId);
    const link = demoLink(s, slug);
    await notifyOwners(
      env,
      s,
      `🤖 <b>Бот по заказу №${orderId} готов</b>\nКлиент: ${clientRef(o)}\nОплата: ${o.price_rub} ₽ (${o.pay_method === 'stars' ? 'звёзды' : 'перевод'})\n\n` +
        `Открыть и проверить бота: ${e(link)}\n\n` +
        `Напишите клиенту сами — или ответьте (Reply) на это сообщение, бот перешлёт. Кнопка «Отправить клиенту» пришлёт ему ссылку на бота и инструкцию, как подключить его под своим именем (токен из @BotFather).`,
      {
        reply_markup: {
          inline_keyboard: [
            [{ text: '📤 Отправить клиенту', callback_data: 'ord:send:' + orderId }],
            [{ text: '🔄 Собрать заново', callback_data: 'ord:regen:' + orderId }],
          ],
        },
      },
      orderId
    );
    for (const id of s.admins || []) {
      await sendDocumentText(env, id, `bot-${orderId}-config.json`, JSON.stringify(config, null, 2), `Настройки бота, заказ №${orderId}`).catch((err) => logError(env, 'order doc', err));
    }
    return true;
  } catch (err) {
    await logError(env, 'order generate #' + orderId, err);
    await run(env, "UPDATE bot_orders SET status = 'paid', updated_at = ? WHERE id = ?", now(), orderId);
    const left = 5 - (o.gen_attempts + 1);
    await notifyOwners(
      env,
      s,
      `⚠️ Не удалось собрать бота по заказу №${orderId} (${e(String(err.message).slice(0, 150))}). ${left > 0 ? 'Автоматически попробую снова в течение 10 минут, или нажмите кнопку.' : 'Попытки исчерпаны — нажмите кнопку или напишите клиенту.'}`,
      { reply_markup: { inline_keyboard: [[{ text: '🔄 Попробовать снова', callback_data: 'ord:regen:' + orderId }]] } },
      orderId
    );
    return false;
  }
}

export const CONNECT_HELP =
  `Как подключить бота под вашим именем (2 минуты):\n` +
  `1. Откройте @BotFather → нажмите «Запустить» → отправьте /newbot\n` +
  `2. Введите название бота (например, название вашей компании)\n` +
  `3. Придумайте username, оканчивающийся на bot\n` +
  `4. BotFather пришлёт токен вида 123456789:AA… — скопируйте его и отправьте сюда одним сообщением.\n` +
  `Токен — как ключ от бота: не публикуйте его и не пересылайте посторонним.`;

export async function sendToClient(env, s, orderId) {
  const o = await one(env, 'SELECT o.*, b.slug, b.status AS bot_status FROM bot_orders o JOIN client_bots b ON b.id = o.bot_id WHERE o.id = ?', orderId);
  if (!o || !['ready', 'sent', 'live'].includes(o.status)) return false;
  await send(
    env,
    o.user_id,
    `🎉 <b>Ваш бот готов!</b> (заказ №${orderId})\n\nПопробуйте его прямо сейчас: ${e(demoLink(s, o.slug))}\n\n` +
      (o.bot_status === 'live' ? 'Бот уже подключён и работает.' : e(CONNECT_HELP)) +
      `\n\nНужны правки — нажмите /support и опишите их.`,
    o.bot_status === 'live' ? {} : { reply_markup: { inline_keyboard: [[{ text: '🔌 Подключить моего бота', callback_data: 'ord:connect:' + orderId }]] } }
  );
  if (o.status === 'ready') await run(env, "UPDATE bot_orders SET status = 'sent', sent_at = ?, updated_at = ? WHERE id = ?", now(), now(), orderId);
  return true;
}

export async function retryStuck(env, s) {
  const rows = await all(
    env,
    "SELECT id FROM bot_orders WHERE gen_attempts < 5 AND ((status = 'paid') OR (status = 'generating' AND updated_at < ?)) ORDER BY id LIMIT 2",
    now() - 600
  );
  let n = 0;
  for (const r of rows) {
    await run(env, "UPDATE bot_orders SET status = 'paid' WHERE id = ? AND status = 'generating'", r.id);
    if (await generateAndDeliver(env, s, r.id)) n++;
  }
  return n;
}

export async function regenerate(env, s, orderId) {
  await run(env, "UPDATE bot_orders SET status = 'paid', gen_attempts = 0 WHERE id = ? AND status IN ('paid','ready','sent','live','generating')", orderId);
  return generateAndDeliver(env, s, orderId);
}

// ---------------- колбэки ----------------
export async function handleOrderCallback(env, s, q, u, ack) {
  const [, act, arg] = q.data.split(':');
  const chatId = q.message ? q.message.chat.id : q.from.id;
  const id = Number(arg);
  const admin = isAdmin(s, u.id);
  switch (act) {
    case 'feat': {
      if (u.state !== 'ord:features') return ack('Заявка уже заполнена или не начата');
      if (!FEATURES[arg]) return ack();
      const draft = safeJson(u.order_draft);
      const cur = draft.features || DEFAULT_FEATURES;
      draft.features = cur.includes(arg) ? cur.filter((k) => k !== arg) : [...cur, arg];
      await run(env, 'UPDATE users SET order_draft = ? WHERE id = ?', JSON.stringify(draft), u.id);
      await ack();
      if (q.message) await tg(env, 'editMessageReplyMarkup', { chat_id: chatId, message_id: q.message.message_id, reply_markup: featuresKeyboard(draft.features) }).catch(() => {});
      return;
    }
    case 'featdone': {
      if (u.state !== 'ord:features') return ack();
      const draft = safeJson(u.order_draft);
      if (draft.features && !draft.features.length) return ack('Выберите хотя бы одну функцию', true);
      await ack();
      return handleBriefAnswer(env, s, chatId, u, 'features', '');
    }
    case 'skip':
      if (u.state !== 'ord:faq') return ack();
      await ack();
      return handleBriefAnswer(env, s, chatId, u, 'faq', '');
    case 'restart':
      await ack();
      return startBrief(env, s, chatId, u.id);
    case 'confirm': {
      if (u.state !== 'ord:confirm') return ack('Заявка не найдена — начните заново', true);
      await ack();
      try {
        const oid = await createOrder(env, s, u);
        await notifyOwners(env, s, `🆕 Новый заказ бота №${oid} — ${s.order.price_rub} ₽\nКлиент: ${clientRef({ ...u, user_id: u.id })}\nОжидаем оплату.`, {}, oid);
        return send(env, chatId, payText(s, oid), { reply_markup: payKeyboard(s, oid) });
      } catch (err) {
        return send(env, chatId, '❌ ' + e(err.message));
      }
    }
    case 'paid':
      await ack();
      return claimPaid(env, s, chatId, u.id, id);
    case 'cancel':
      await ack();
      return send(env, chatId, (await cancelOrder(env, u.id, id)) ? `Заказ №${id} отменён.` : 'Этот заказ уже нельзя отменить — напишите /support.');
    case 'stars': {
      await ack();
      const o = await one(env, "SELECT * FROM bot_orders WHERE id = ? AND user_id = ? AND status IN ('awaiting_payment','payment_claimed')", id, u.id);
      if (!o) return send(env, chatId, 'Заказ не найден или уже оплачен.');
      if (s.payments_mode !== 'live' || !s.order.stars_enabled) return send(env, chatId, 'Оплата звёздами сейчас недоступна.');
      const amount = o.stars || s.order.stars;
      const link = await tg(env, 'createInvoiceLink', {
        title: `Telegram-бот под ключ — заказ №${id}`,
        description: `Бот для «${String(safeJson(o.brief).name || '').slice(0, 60)}». Готов ${s.order.eta_text} после оплаты.`,
        payload: `v1|order_${id}|${u.id}`,
        provider_token: '',
        currency: 'XTR',
        prices: [{ label: 'Бот под ключ', amount }],
      });
      return send(env, chatId, `Оплата заказа №${id}: <b>${amount} ⭐</b>`, { reply_markup: { inline_keyboard: [[{ text: `Оплатить ${amount} ⭐`, url: link }]] } });
    }
    case 'connect': {
      const o = await one(env, "SELECT * FROM bot_orders WHERE id = ? AND user_id = ? AND status IN ('ready','sent','live')", id, u.id);
      if (!o) return ack('Заказ не найден', true);
      await run(env, 'UPDATE users SET state = ? WHERE id = ?', 'ord:token:' + id, u.id);
      await ack();
      return send(env, chatId, e(CONNECT_HELP) + '\n\nОтмена — /cancel.');
    }
    // ---- действия владельца ----
    case 'ok':
      if (!admin) return ack('Только для владельца', true);
      await ack('Подтверждено');
      if (!(await confirmPayment(env, s, id, 'card'))) {
        const o = await one(env, 'SELECT status FROM bot_orders WHERE id = ?', id);
        return send(env, chatId, `Заказ №${id}: статус уже «${o ? o.status : 'не найден'}».`);
      }
      return;
    case 'no':
      if (!admin) return ack('Только для владельца', true);
      await ack();
      return send(env, chatId, (await rejectClaim(env, s, id)) ? `Клиенту сообщено, что оплата по №${id} не найдена.` : 'Статус заказа уже изменён.');
    case 'send':
      if (!admin) return ack('Только для владельца', true);
      await ack();
      return send(env, chatId, (await sendToClient(env, s, id)) ? `✅ Отправлено клиенту (заказ №${id}).` : 'Бот ещё не готов.');
    case 'regen':
      if (!admin) return ack('Только для владельца', true);
      await ack('Собираю бота…');
      return regenerate(env, s, id);
  }
  return ack();
}

// Клиент прислал токен своего бота
export async function handleTokenMessage(env, s, msg, u, orderId) {
  const chatId = msg.chat.id;
  const token = String(msg.text || '').trim();
  if (!/^\d{6,12}:[A-Za-z0-9_-]{30,}$/.test(token)) {
    return send(env, chatId, 'Это не похоже на токен. Скопируйте его из @BotFather целиком (вида 123456789:AA…) или нажмите /cancel.');
  }
  await tg(env, 'deleteMessage', { chat_id: chatId, message_id: msg.message_id }).catch(() => {});
  const o = await one(env, "SELECT * FROM bot_orders WHERE id = ? AND user_id = ? AND status IN ('ready','sent','live')", orderId, u.id);
  if (!o || !o.bot_id) {
    await run(env, 'UPDATE users SET state = NULL WHERE id = ?', u.id);
    return send(env, chatId, 'Заказ не найден.');
  }
  try {
    const me = await connectClientBot(env, s, o.bot_id, token);
    await run(env, 'UPDATE users SET state = NULL WHERE id = ?', u.id);
    await run(env, "UPDATE bot_orders SET status = 'live', updated_at = ? WHERE id = ?", now(), orderId);
    await send(
      env,
      chatId,
      `🟢 <b>Бот @${e(me.username)} запущен!</b>\n\n1. Откройте его: https://t.me/${e(me.username)}\n2. Нажмите «Запустить» — туда будут приходить заявки от ваших клиентов.\n3. Команда /requests в вашем боте — последние заявки.\n\n(Сообщение с токеном удалено из чата для безопасности.)`
    );
    await notifyOwners(env, s, `🟢 Клиент ${clientRef(o)} подключил бота @${e(me.username)} (заказ №${orderId}).`, {}, orderId);
  } catch (err) {
    await logError(env, 'connect bot', err);
    return send(env, chatId, `❌ Не получилось подключить: ${e(err.message)}\nПроверьте токен и пришлите ещё раз, или /cancel.`);
  }
}

// Ответ владельца (Reply) на сообщение о заказе → клиенту
export async function relayOwnerReply(env, s, msg) {
  const link = await one(env, 'SELECT * FROM admin_links WHERE chat_id = ? AND msg_id = ?', msg.chat.id, msg.reply_to_message.message_id);
  if (!link || link.kind !== 'order') return false;
  const o = await one(env, 'SELECT * FROM bot_orders WHERE id = ?', link.ref_id);
  if (!o) return false;
  await send(env, o.user_id, `💬 <b>Сообщение по заказу №${o.id}:</b>\n\n${e(msg.text)}`);
  await send(env, msg.chat.id, `✅ Отправлено клиенту (заказ №${o.id})`);
  return true;
}
