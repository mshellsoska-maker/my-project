// «Сайт под ключ»: бриф в боте → оплата владельцу (карта/СБП, ручное подтверждение) или ⭐ →
// AI собирает лендинг → владелец получает @username клиента + готовый сайт и сам связывается с клиентом.
import { one, all, run, changes, now, escapeHtml as e, logError, isAdmin, randomToken } from './util.js';
import { BRAND } from './config.js';
import { tg, send, safeSend, sendDocumentText } from './telegram.js';
import * as ai from './ai.js';

// ---------------- бриф (пошаговый опрос в боте) ----------------
export const STEPS = [
  { key: 'name', q: '1/7. Как называется ваш бизнес или проект?', min: 2, max: 80 },
  { key: 'about', q: '2/7. Чем вы занимаетесь? 1–3 предложения: что продаёте или какие услуги, для кого.', min: 10, max: 800 },
  { key: 'city', q: '3/7. Город (или напишите «онлайн»).', min: 2, max: 80 },
  { key: 'services', q: '4/7. Услуги/товары и цены — каждую с новой строки.\nНапример:\nМаникюр с покрытием — 1500 ₽\nДизайн — от 300 ₽', min: 3, max: 1500 },
  { key: 'contacts', q: '5/7. Контакты для сайта: телефон, Telegram, WhatsApp, адрес, часы работы — что указать.', min: 5, max: 600 },
  { key: 'style', q: '6/7. Выберите цветовую гамму сайта:', buttons: true },
  { key: 'wishes', q: '7/7. Пожелания к сайту (акции, особенности, что важно показать). Или нажмите «Пропустить».', min: 0, max: 800, skip: true },
];

export const PALETTES = {
  blue: { title: '🔵 Синяя', a: '#2563eb', b: '#06b6d4', bg: '#f5f8ff', dark: false },
  violet: { title: '🟣 Фиолетовая', a: '#7c3aed', b: '#ec4899', bg: '#faf5ff', dark: false },
  green: { title: '🟢 Зелёная', a: '#059669', b: '#84cc16', bg: '#f3fbf6', dark: false },
  warm: { title: '🟠 Тёплая', a: '#ea580c', b: '#f59e0b', bg: '#fff8f1', dark: false },
  pink: { title: '🌸 Нежная', a: '#db2777', b: '#f472b6', bg: '#fff5f9', dark: false },
  dark: { title: '⚫ Тёмная премиум', a: '#d4a853', b: '#f5d78e', bg: '#0e0f13', dark: true },
};

const stepIndex = (key) => STEPS.findIndex((x) => x.key === key);

export async function startBrief(env, s, chatId, userId) {
  if (!s.site.enabled) return send(env, chatId, 'Приём заказов на сайты временно приостановлен.');
  await run(env, "UPDATE users SET state = 'site:name', site_draft = '{}' WHERE id = ?", userId);
  await send(
    env,
    chatId,
    `🌐 <b>Сайт под ключ — ${s.site.price_rub} ₽</b>\n\n` +
      `Одностраничный адаптивный сайт для вашего бизнеса: первый экран, услуги с ценами, преимущества, как мы работаем, вопросы-ответы, контакты с кнопками звонка и мессенджеров. Хорошо выглядит на телефоне и компьютере.\n\n` +
      `Ответьте на 7 вопросов (≈3 минуты). Готовый сайт — ${e(s.site.eta_text)} после подтверждения оплаты.\n` +
      `Отменить можно командой /cancel.`
  );
  return askStep(env, chatId, 'name');
}

async function askStep(env, chatId, key) {
  const st = STEPS[stepIndex(key)];
  if (st.buttons) {
    const rows = [];
    const keys = Object.keys(PALETTES);
    for (let i = 0; i < keys.length; i += 2) rows.push(keys.slice(i, i + 2).map((k) => ({ text: PALETTES[k].title, callback_data: 'site:style:' + k })));
    return send(env, chatId, st.q, { reply_markup: { inline_keyboard: rows } });
  }
  const extra = st.skip ? { reply_markup: { inline_keyboard: [[{ text: 'Пропустить', callback_data: 'site:skip' }]] } } : {};
  return send(env, chatId, e(st.q), extra);
}

function nextKey(key) {
  const i = stepIndex(key);
  return i >= 0 && i < STEPS.length - 1 ? STEPS[i + 1].key : null;
}

export async function handleBriefAnswer(env, s, chatId, u, key, value) {
  const st = STEPS[stepIndex(key)];
  if (!st) return;
  value = String(value || '').trim();
  if (!st.buttons && (value.length < st.min || value.length > st.max)) {
    return send(env, chatId, `Ответ должен быть от ${st.min} до ${st.max} символов. Попробуйте ещё раз.`);
  }
  const draft = safeJson(u.site_draft);
  draft[key] = value;
  const nk = nextKey(key);
  await run(env, 'UPDATE users SET site_draft = ?, state = ? WHERE id = ?', JSON.stringify(draft), nk ? 'site:' + nk : 'site:confirm', u.id);
  if (nk) return askStep(env, chatId, nk);
  return showSummary(env, s, chatId, draft);
}

function safeJson(t) {
  try {
    const o = JSON.parse(t || '{}');
    return o && typeof o === 'object' ? o : {};
  } catch {
    return {};
  }
}

function briefText(b) {
  return (
    `<b>Название:</b> ${e(b.name)}\n<b>Деятельность:</b> ${e(b.about)}\n<b>Город:</b> ${e(b.city)}\n` +
    `<b>Услуги и цены:</b>\n${e(b.services)}\n<b>Контакты:</b> ${e(b.contacts)}\n` +
    `<b>Гамма:</b> ${e((PALETTES[b.style] || PALETTES.blue).title)}\n<b>Пожелания:</b> ${e(b.wishes || '—')}`
  );
}

async function showSummary(env, s, chatId, draft) {
  return send(env, chatId, `📝 <b>Проверьте бриф</b>\n\n${briefText(draft)}\n\nСтоимость: <b>${s.site.price_rub} ₽</b>`, {
    reply_markup: {
      inline_keyboard: [
        [{ text: '✅ Всё верно — оформить заказ', callback_data: 'site:confirm' }],
        [{ text: '✏️ Заполнить заново', callback_data: 'site:restart' }],
      ],
    },
  });
}

// ---------------- заказ и оплата ----------------
export async function createOrder(env, s, u) {
  const b = safeJson(u.site_draft);
  for (const st of STEPS) if (!st.skip && !b[st.key]) throw new Error('Бриф заполнен не полностью');
  const open = await one(
    env,
    "SELECT COUNT(*) AS n FROM site_orders WHERE user_id = ? AND status IN ('awaiting_payment','payment_claimed') ",
    u.id
  );
  if (open.n >= 3) throw new Error('У вас уже есть неоплаченные заказы. Оплатите или отмените их в /orders.');
  const t = now();
  const r = await run(
    env,
    'INSERT INTO site_orders(user_id, username, first_name, brief, price_rub, stars, created_at, updated_at) VALUES(?, ?, ?, ?, ?, ?, ?, ?)',
    u.id, u.username || null, u.first_name || null, JSON.stringify(b), s.site.price_rub, s.site.stars, t, t
  );
  await run(env, "UPDATE users SET state = NULL, site_draft = NULL WHERE id = ?", u.id);
  return r.meta.last_row_id;
}

export function payKeyboard(s, orderId) {
  const rows = [];
  if (s.site.card_enabled && s.site.pay_instructions) rows.push([{ text: '💳 Я оплатил(а) переводом', callback_data: 'site:paid:' + orderId }]);
  if (s.site.stars_enabled && s.payments_mode === 'live') rows.push([{ text: `⭐ Оплатить ${s.site.stars} Stars`, callback_data: 'site:stars:' + orderId }]);
  rows.push([{ text: '✖️ Отменить заказ', callback_data: 'site:cancel:' + orderId }]);
  return { inline_keyboard: rows };
}

export function payText(s, orderId) {
  let t = `🧾 <b>Заказ №${orderId}</b> — сайт под ключ, <b>${s.site.price_rub} ₽</b>\n\n`;
  const card = s.site.card_enabled && s.site.pay_instructions;
  const stars = s.site.stars_enabled && s.payments_mode === 'live';
  if (card) {
    t += `💳 <b>Оплата переводом</b>\n${e(s.site.pay_instructions)}\nВ комментарии к переводу укажите: <code>Заказ ${orderId}</code>\n`;
    t += `После перевода нажмите «Я оплатил(а)». Мы проверим поступление вручную.\n\n`;
  }
  if (stars) t += `⭐ Или оплатите звёздами Telegram — ${s.site.stars} ⭐, подтверждение мгновенное.\n\n`;
  if (!card && !stars) t += `⚙️ Приём оплаты настраивается. Мы напишем вам, как только можно будет оплатить. Заказ сохранён.\n\n`;
  t += `Сайт будет готов ${e(s.site.eta_text)} после подтверждения оплаты. Оформляя заказ, вы принимаете /terms.`;
  return t;
}

async function linkAdminMsg(env, m, kind, refId) {
  if (m) await run(env, 'INSERT OR REPLACE INTO admin_links(msg_id, chat_id, kind, ref_id) VALUES(?, ?, ?, ?)', m.message_id, m.chat.id, kind, refId);
}

function clientRef(o) {
  return o.username ? `@${e(o.username)}` : `<a href="tg://user?id=${o.user_id}">${e(o.first_name || 'клиент')}</a> (без username, id ${o.user_id})`;
}

export async function notifyOwners(env, s, text, extra, kind, refId) {
  for (const id of s.admins || []) {
    const m = await safeSend(env, id, text, extra);
    await linkAdminMsg(env, m, kind, refId);
  }
}

export async function claimPaid(env, s, chatId, userId, orderId) {
  const o = await one(env, 'SELECT * FROM site_orders WHERE id = ? AND user_id = ?', orderId, userId);
  if (!o) return send(env, chatId, 'Заказ не найден.');
  if (o.status !== 'awaiting_payment') return send(env, chatId, statusText(s, o));
  await run(env, "UPDATE site_orders SET status = 'payment_claimed', pay_method = 'card', claimed_at = ?, updated_at = ? WHERE id = ?", now(), now(), orderId);
  await send(
    env,
    chatId,
    `🙏 Спасибо! Проверяем поступление оплаты по заказу №${orderId}.\nСразу после подтверждения начнём работу — сайт будет готов <b>${e(s.site.eta_text)}</b>. Мы напишем вам здесь, в Telegram.`
  );
  const b = safeJson(o.brief);
  await notifyOwners(
    env,
    s,
    `💳 <b>Клиент сообщил об оплате</b> — заказ №${orderId}, <b>${o.price_rub} ₽</b>\nКлиент: ${clientRef(o)}\n\n${briefText(b)}\n\n` +
      `Проверьте поступление в банковском приложении (комментарий «Заказ ${orderId}») и нажмите кнопку. Скриншот перевода — не подтверждение.`,
    {
      reply_markup: {
        inline_keyboard: [[{ text: '✅ Оплата получена', callback_data: 'site:ok:' + orderId }, { text: '❌ Оплаты нет', callback_data: 'site:no:' + orderId }]],
      },
    },
    'site',
    orderId
  );
}

export async function confirmPayment(env, s, orderId, method, ctx) {
  const r = await run(
    env,
    "UPDATE site_orders SET status = 'paid', pay_method = COALESCE(?, pay_method), paid_at = ?, updated_at = ? WHERE id = ? AND status IN ('awaiting_payment','payment_claimed')",
    method, now(), now(), orderId
  );
  if (changes(r) !== 1) return false;
  const o = await one(env, 'SELECT * FROM site_orders WHERE id = ?', orderId);
  await safeSend(
    env,
    o.user_id,
    `✅ Оплата по заказу №${orderId} подтверждена! Спасибо.\nВаш сайт будет готов <b>${e(s.site.eta_text)}</b> — мы напишем вам здесь, в Telegram.`
  );
  await generateAndDeliver(env, s, orderId);
  return true;
}

export async function rejectClaim(env, s, orderId) {
  const r = await run(env, "UPDATE site_orders SET status = 'awaiting_payment', updated_at = ? WHERE id = ? AND status = 'payment_claimed'", now(), orderId);
  if (changes(r) !== 1) return false;
  const o = await one(env, 'SELECT * FROM site_orders WHERE id = ?', orderId);
  await safeSend(
    env,
    o.user_id,
    `⚠️ Мы пока не видим оплату по заказу №${orderId}. Проверьте реквизиты и комментарий к переводу. Если вы уже оплатили — нажмите /support и опишите ситуацию.`,
    { reply_markup: payKeyboard(s, orderId) }
  );
  return true;
}

export async function cancelOrder(env, userId, orderId) {
  const r = await run(env, "UPDATE site_orders SET status = 'canceled', updated_at = ? WHERE id = ? AND user_id = ? AND status = 'awaiting_payment'", now(), orderId, userId);
  return changes(r) === 1;
}

export function statusText(s, o) {
  const map = {
    awaiting_payment: '⏳ ожидает оплаты',
    payment_claimed: '🔎 проверяем оплату',
    paid: `🛠 оплачен, сайт будет готов ${s.site.eta_text}`,
    generating: `🛠 в работе, будет готов ${s.site.eta_text}`,
    ready: `🛠 в работе, будет готов ${s.site.eta_text}`,
    sent: '✅ сайт передан',
    canceled: '✖️ отменён',
  };
  return `Заказ №${o.id} от ${new Date(o.created_at * 1000).toLocaleDateString('ru-RU')}: ${map[o.status] || o.status}`;
}

export async function listOrdersText(env, s, userId) {
  const rows = await all(env, 'SELECT * FROM site_orders WHERE user_id = ? ORDER BY id DESC LIMIT 10', userId);
  if (!rows.length) return { text: 'У вас пока нет заказов. Нажмите «🌐 Сайт под ключ», чтобы оформить.', kb: null };
  const pending = rows.find((o) => o.status === 'awaiting_payment');
  return {
    text: '<b>🧾 Мои заказы</b>\n\n' + rows.map((o) => statusText(s, o) + (o.status === 'sent' && o.slug ? `\n${e(s.app_url || '')}/s/${o.slug}` : '')).join('\n\n'),
    kb: pending ? payKeyboard(s, pending.id) : null,
  };
}

// ---------------- генерация сайта ----------------
function slugify(name) {
  const map = { а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'c', ч: 'ch', ш: 'sh', щ: 'sch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya' };
  const base = String(name || 'site')
    .toLowerCase()
    .split('')
    .map((c) => (map[c] !== undefined ? map[c] : c))
    .join('')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32) || 'site';
  return base + '-' + randomToken(3);
}

function parseServices(text) {
  return String(text || '')
    .split('\n')
    .map((l) => l.trim().replace(/^[-•*\d.)\s]+/, ''))
    .filter(Boolean)
    .slice(0, 16)
    .map((l) => {
      const m = l.match(/^(.*?)\s*[—–:-]\s*((?:от\s*)?[\d\s.,]+\s*(?:₽|руб\.?|р\.?|rub)?.*)$/i);
      return m && /\d/.test(m[2]) ? { name: m[1].trim(), price: m[2].trim() } : { name: l, price: '' };
    });
}

export function parseContacts(text) {
  const t = String(text || '');
  const out = {};
  const phone = t.match(/(?:\+7|8)[\s(-]*\d{3}[\s)-]*\d{3}[\s-]*\d{2}[\s-]*\d{2}/);
  if (phone) {
    let d = phone[0].replace(/\D/g, '');
    if (d.startsWith('8')) d = '7' + d.slice(1);
    out.phone = '+' + d;
    out.phoneText = phone[0].trim();
  }
  const tgm = t.match(/(?:t\.me\/|@)([A-Za-z][A-Za-z0-9_]{4,31})/);
  if (tgm) out.telegram = tgm[1];
  if (/whats\s?app|ватсап|вотсап/i.test(t) && out.phone) out.whatsapp = out.phone.replace('+', '');
  return out;
}

function extractJson(text) {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
}

const str = (v, max, def = '') => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : def);
const arr = (v, n) => (Array.isArray(v) ? v.slice(0, n) : []);

export async function generateContent(env, s, b) {
  const sys =
    'Ты — профессиональный веб-копирайтер. По брифу клиента напиши тексты для одностраничного сайта на русском языке. ' +
    'Пиши живо, конкретно, без канцелярита. СТРОГО ЗАПРЕЩЕНО выдумывать факты: цены, адреса, телефоны, годы работы, количество клиентов, отзывы, награды, гарантии, сертификаты — используй только то, что есть в брифе. ' +
    'Ответь ТОЛЬКО валидным JSON без пояснений по схеме: ' +
    '{"title":"заголовок первого экрана до 70 символов","subtitle":"подзаголовок до 160 символов","cta":"текст кнопки до 22 символов","about":"абзац о компании 2-4 предложения","service_desc":{"<название услуги из брифа>":"описание до 90 символов"},"advantages":[{"emoji":"✨","title":"до 30 символов","text":"до 110 символов"}],"steps":[{"title":"до 30 символов","text":"до 100 символов"}],"faq":[{"q":"вопрос","a":"ответ без выдуманных фактов"}],"final_title":"до 60 символов","final_text":"до 140 символов","seo_description":"до 155 символов","image_prompt":"English prompt for a photorealistic hero image without text and without people faces, max 40 words"} ' +
    'advantages — ровно 4, steps — ровно 3, faq — 4.';
  const user = `Бриф:\nНазвание: ${b.name}\nДеятельность: ${b.about}\nГород: ${b.city}\nУслуги и цены:\n${b.services}\nКонтакты: ${b.contacts}\nПожелания: ${b.wishes || '—'}`;
  const r = await ai.chat(env, s, 'smart', [{ role: 'system', content: sys }, { role: 'user', content: user }], 1800);
  await ai.addCost(env, r.cost, true);
  const j = extractJson(r.text);
  if (!j) throw new Error('AI вернул не JSON');
  return j;
}

export function renderSite(s, b, c, imageB64, botUsername) {
  const p = PALETTES[b.style] || PALETTES.blue;
  const services = parseServices(b.services);
  const sd = c.service_desc && typeof c.service_desc === 'object' ? c.service_desc : {};
  const ct = parseContacts(b.contacts);
  const title = str(c.title, 90, b.name);
  const cta = str(c.cta, 26, 'Связаться');
  const ctaHref = ct.telegram ? `https://t.me/${ct.telegram}` : ct.whatsapp ? `https://wa.me/${ct.whatsapp}` : ct.phone ? `tel:${ct.phone}` : '#contacts';
  const adv = arr(c.advantages, 4);
  const steps = arr(c.steps, 3);
  const faq = arr(c.faq, 6);
  const mapLink = b.city && !/онлайн/i.test(b.city) ? `https://yandex.ru/maps/?text=${encodeURIComponent(b.city + ' ' + b.name)}` : '';
  const fg = p.dark ? '#f3f1ea' : '#141826';
  const muted = p.dark ? '#a3a3ad' : '#5b6478';
  const card = p.dark ? '#17181f' : '#ffffff';
  const line = p.dark ? '#2a2b35' : '#e6e9f2';
  const hero = imageB64
    ? `background:linear-gradient(180deg,rgba(0,0,0,.35),rgba(0,0,0,.65)),url(data:image/jpeg;base64,${imageB64}) center/cover;color:#fff`
    : `background:radial-gradient(120% 120% at 0% 0%,${p.a}33,transparent 60%),radial-gradient(120% 120% at 100% 100%,${p.b}33,transparent 55%),${p.bg};color:${fg}`;
  const credit = botUsername
    ? `Сайт создан с помощью <a href="https://t.me/${e(botUsername)}?start=s_sitefooter">${e(BRAND.name)}</a>`
    : `Сайт создан с помощью ${e(BRAND.name)}`;

  return `<!doctype html>
<html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${e(b.name)}${b.city && !/онлайн/i.test(b.city) ? ' — ' + e(b.city) : ''}</title>
<meta name="description" content="${e(str(c.seo_description, 160, b.about.slice(0, 155)))}">
<meta property="og:title" content="${e(b.name)}"><meta property="og:description" content="${e(str(c.subtitle, 160, ''))}">
<style>
*{box-sizing:border-box}html{scroll-behavior:smooth}body{margin:0;font:17px/1.6 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;background:${p.bg};color:${fg}}
a{color:inherit}.w{max-width:1080px;margin:0 auto;padding:0 20px}
header{position:sticky;top:0;z-index:9;background:${p.dark ? 'rgba(14,15,19,.85)' : 'rgba(255,255,255,.85)'};backdrop-filter:blur(12px);border-bottom:1px solid ${line}}
header .w{display:flex;align-items:center;justify-content:space-between;height:62px}.logo{font-weight:800;font-size:19px;letter-spacing:-.3px;text-decoration:none}
.logo i{display:inline-block;width:12px;height:12px;border-radius:4px;background:linear-gradient(135deg,${p.a},${p.b});margin-right:8px}
nav a{margin-left:18px;text-decoration:none;color:${muted};font-size:15px}@media(max-width:700px){nav{display:none}}
.btn{display:inline-block;padding:15px 26px;border-radius:14px;background:linear-gradient(135deg,${p.a},${p.b});color:${p.dark ? '#111' : '#fff'};font-weight:700;text-decoration:none;box-shadow:0 10px 26px ${p.a}44;transition:transform .15s}.btn:hover{transform:translateY(-2px)}
.btn.o{background:transparent;box-shadow:none;border:2px solid currentColor;color:inherit}
.hero{${hero};padding:110px 0 100px}.hero h1{font-size:clamp(32px,6vw,56px);line-height:1.1;margin:0 0 16px;letter-spacing:-1px;max-width:820px}
.hero p{font-size:clamp(17px,2.4vw,21px);max-width:640px;opacity:.9;margin:0 0 30px}.hero .cta{display:flex;gap:12px;flex-wrap:wrap}
.tag{display:inline-block;padding:6px 12px;border-radius:99px;font-size:13px;font-weight:700;margin-bottom:18px;background:${imageB64 ? 'rgba(255,255,255,.18)' : p.a + '1f'};color:${imageB64 ? '#fff' : p.a}}
section{padding:76px 0}h2{font-size:clamp(26px,4vw,38px);letter-spacing:-.6px;margin:0 0 10px;line-height:1.2}.lead{color:${muted};margin:0 0 34px;max-width:680px}
.grid{display:grid;gap:16px;grid-template-columns:repeat(auto-fill,minmax(240px,1fr))}
.card{background:${card};border:1px solid ${line};border-radius:20px;padding:22px}
.svc{display:flex;flex-direction:column;gap:6px}.svc b{font-size:18px}.svc .pr{margin-top:auto;padding-top:8px;font-weight:800;font-size:20px;background:linear-gradient(135deg,${p.a},${p.b});-webkit-background-clip:text;background-clip:text;color:transparent}
.svc span{color:${muted};font-size:15px}.adv .em{font-size:30px}.adv b{display:block;margin:8px 0 4px;font-size:18px}.adv span{color:${muted};font-size:15px}
.steps{counter-reset:s}.step{position:relative;padding-left:62px}.step::before{counter-increment:s;content:counter(s);position:absolute;left:20px;top:20px;width:30px;height:30px;border-radius:10px;display:grid;place-items:center;font-weight:800;color:${p.dark ? '#111' : '#fff'};background:linear-gradient(135deg,${p.a},${p.b})}
.step b{display:block;font-size:18px;margin-bottom:4px}.step span{color:${muted};font-size:15px}
.about{display:grid;gap:28px;grid-template-columns:1fr 1fr;align-items:center}@media(max-width:800px){.about{grid-template-columns:1fr}}
.about .card p{margin:0;font-size:18px}
details{background:${card};border:1px solid ${line};border-radius:16px;padding:18px 20px;margin-bottom:10px}summary{cursor:pointer;font-weight:700;list-style:none}summary::after{content:'+';float:right;font-size:22px;line-height:1;color:${p.a}}details[open] summary::after{content:'–'}details p{color:${muted};margin:10px 0 0}
.final{background:linear-gradient(135deg,${p.a},${p.b});color:${p.dark ? '#111' : '#fff'};border-radius:28px;padding:50px 30px;text-align:center}.final .btn{background:${p.dark ? '#111' : '#fff'};color:${p.dark ? '#fff' : p.a};box-shadow:none}
.final h2{color:inherit}.final p{opacity:.9;max-width:560px;margin:0 auto 26px}
.contacts .card{white-space:pre-wrap}.cbtns{display:flex;gap:10px;flex-wrap:wrap;margin-top:16px}
footer{padding:30px 0 90px;color:${muted};font-size:14px;border-top:1px solid ${line}}footer .w{display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap}
.float{position:fixed;right:16px;bottom:16px;z-index:9}.float .btn{padding:14px 20px;border-radius:99px}
@media(prefers-reduced-motion:reduce){*{transition:none!important;scroll-behavior:auto!important}}
</style></head><body>
<header><div class="w"><a class="logo" href="#"><i></i>${e(b.name)}</a><nav><a href="#services">Услуги</a><a href="#about">О нас</a><a href="#faq">Вопросы</a><a href="#contacts">Контакты</a></nav></div></header>
<div class="hero"><div class="w"><span class="tag">${e(b.city && !/онлайн/i.test(b.city) ? b.city : 'Онлайн')}</span><h1>${e(title)}</h1><p>${e(str(c.subtitle, 200, b.about))}</p>
<div class="cta"><a class="btn" href="${e(ctaHref)}">${e(cta)}</a><a class="btn o" href="#services">Услуги и цены</a></div></div></div>
<section id="services"><div class="w"><h2>Услуги и цены</h2><p class="lead">${e(b.about)}</p><div class="grid">
${services.map((x) => `<div class="card svc"><b>${e(x.name)}</b>${sd[x.name] ? `<span>${e(str(sd[x.name], 120))}</span>` : ''}${x.price ? `<div class="pr">${e(x.price)}</div>` : ''}</div>`).join('')}
</div></div></section>
${adv.length ? `<section style="padding-top:0"><div class="w"><h2>Почему мы</h2><p class="lead">Коротко о том, что для нас важно.</p><div class="grid">${adv.map((a) => `<div class="card adv"><div class="em">${e(str(a.emoji, 4, '✨'))}</div><b>${e(str(a.title, 40))}</b><span>${e(str(a.text, 140))}</span></div>`).join('')}</div></div></section>` : ''}
<section id="about" style="padding-top:0"><div class="w about"><div><h2>О нас</h2><p class="lead" style="margin:0">${e(b.name)}${b.city && !/онлайн/i.test(b.city) ? ' · ' + e(b.city) : ''}</p></div><div class="card"><p>${e(str(c.about, 900, b.about))}</p></div></div></section>
${steps.length ? `<section style="padding-top:0"><div class="w"><h2>Как мы работаем</h2><p class="lead">Всё просто — три шага.</p><div class="grid steps">${steps.map((x) => `<div class="card step"><b>${e(str(x.title, 40))}</b><span>${e(str(x.text, 130))}</span></div>`).join('')}</div></div></section>` : ''}
${faq.length ? `<section id="faq" style="padding-top:0"><div class="w"><h2>Частые вопросы</h2><p class="lead">Если не нашли ответ — напишите нам.</p>${faq.map((f) => `<details><summary>${e(str(f.q, 160))}</summary><p>${e(str(f.a, 500))}</p></details>`).join('')}</div></section>` : ''}
<section id="contacts" class="contacts" style="padding-top:0"><div class="w"><h2>Контакты</h2><div class="card">${e(b.contacts)}
<div class="cbtns">${ct.phone ? `<a class="btn" href="tel:${e(ct.phone)}">📞 Позвонить</a>` : ''}${ct.telegram ? `<a class="btn o" href="https://t.me/${e(ct.telegram)}">Telegram</a>` : ''}${ct.whatsapp ? `<a class="btn o" href="https://wa.me/${e(ct.whatsapp)}">WhatsApp</a>` : ''}${mapLink ? `<a class="btn o" href="${e(mapLink)}">📍 На карте</a>` : ''}</div></div></div></section>
<section style="padding-top:0"><div class="w"><div class="final"><h2>${e(str(c.final_title, 70, 'Свяжитесь с нами'))}</h2><p>${e(str(c.final_text, 160, 'Ответим на вопросы и поможем выбрать.'))}</p><a class="btn" href="${e(ctaHref)}">${e(cta)}</a></div></div></section>
<footer><div class="w"><span>© ${new Date().getFullYear()} ${e(b.name)}</span><span>${credit}</span></div></footer>
<div class="float"><a class="btn" href="${e(ctaHref)}">${e(cta)}</a></div>
</body></html>`;
}

export async function generateAndDeliver(env, s, orderId) {
  const lock = await run(
    env,
    "UPDATE site_orders SET status = 'generating', gen_attempts = gen_attempts + 1, updated_at = ? WHERE id = ? AND status IN ('paid','generating','ready') AND gen_attempts < 5",
    now(), orderId
  );
  if (changes(lock) !== 1) return false;
  const o = await one(env, 'SELECT * FROM site_orders WHERE id = ?', orderId);
  const b = safeJson(o.brief);
  try {
    const imgJob = (async () => {
      try {
        const prep = await ai.prepareImagePrompt(env, s, `Фото для сайта: ${b.name}. ${b.about}. Без людей и текста.`);
        await ai.addCost(env, prep.cost, true);
        if (prep.blocked) return null;
        const img = await ai.image(env, s, prep.prompt + ', professional photography, no text, no people faces');
        await ai.addCost(env, img.cost, true);
        return img.b64;
      } catch (err) {
        await logError(env, 'site image', err);
        return null;
      }
    })();
    const [content, imageB64] = await Promise.all([generateContent(env, s, b), imgJob]);
    const html = renderSite(s, b, content, imageB64, s.bot_username);
    const slug = o.slug || slugify(b.name);
    await run(env, "UPDATE site_orders SET html = ?, slug = ?, status = 'ready', ready_at = ?, updated_at = ? WHERE id = ?", html, slug, now(), now(), orderId);
    const url = `${s.app_url || ''}/s/${slug}`;
    await notifyOwners(
      env,
      s,
      `🌐 <b>Сайт по заказу №${orderId} готов</b>\nКлиент: ${clientRef(o)}\nОплата: ${o.price_rub} ₽ (${o.pay_method === 'stars' ? 'звёзды' : 'перевод'})\n\nСайт: ${e(url)}\n\n` +
        `Напишите клиенту сами — или ответьте (Reply) на это сообщение, и бот перешлёт ваш ответ клиенту. HTML-файл ниже можно отдать клиенту или разместить на его домене.`,
      {
        reply_markup: {
          inline_keyboard: [
            [{ text: '📤 Отправить клиенту ссылку', callback_data: 'site:send:' + orderId }],
            [{ text: '🔄 Сгенерировать заново', callback_data: 'site:regen:' + orderId }],
          ],
        },
      },
      'site',
      orderId
    );
    for (const id of s.admins || []) {
      await sendDocumentText(env, id, `${slug}.html`, html, `Заказ №${orderId} — ${b.name}`).catch((err) => logError(env, 'site doc', err));
    }
    return true;
  } catch (err) {
    await logError(env, 'site generate #' + orderId, err);
    await run(env, "UPDATE site_orders SET status = 'paid', updated_at = ? WHERE id = ?", now(), orderId);
    const left = 5 - (o.gen_attempts + 1);
    await notifyOwners(
      env,
      s,
      `⚠️ Не удалось собрать сайт по заказу №${orderId} (${e(String(err.message).slice(0, 150))}). ${left > 0 ? 'Автоматически попробую снова в течение 10 минут, или нажмите кнопку.' : 'Попытки исчерпаны — нажмите кнопку или напишите клиенту.'}`,
      { reply_markup: { inline_keyboard: [[{ text: '🔄 Попробовать снова', callback_data: 'site:regen:' + orderId }]] } },
      'site',
      orderId
    );
    return false;
  }
}

export async function sendToClient(env, s, orderId) {
  const o = await one(env, 'SELECT * FROM site_orders WHERE id = ?', orderId);
  if (!o || !o.slug || !['ready', 'sent'].includes(o.status)) return false;
  await send(
    env,
    o.user_id,
    `🎉 <b>Ваш сайт готов!</b> (заказ №${orderId})\n\n${e(s.app_url || '')}/s/${o.slug}\n\nПосмотрите с телефона и компьютера. Если нужно что-то поправить — нажмите /support и опишите правки.`
  );
  await run(env, "UPDATE site_orders SET status = 'sent', sent_at = ?, updated_at = ? WHERE id = ?", now(), now(), orderId);
  return true;
}

// Повтор генерации для оплаченных заказов, которые не удалось собрать (cron).
export async function retryStuck(env, s) {
  const rows = await all(
    env,
    "SELECT id FROM site_orders WHERE gen_attempts < 5 AND ((status = 'paid') OR (status = 'generating' AND updated_at < ?)) ORDER BY id LIMIT 2",
    now() - 600
  );
  let n = 0;
  for (const r of rows) {
    await run(env, "UPDATE site_orders SET status = 'paid' WHERE id = ? AND status = 'generating'", r.id);
    if (await generateAndDeliver(env, s, r.id)) n++;
  }
  return n;
}

// ---------------- колбэки ----------------
export async function handleSiteCallback(env, s, q, u, ack) {
  const [, act, arg] = q.data.split(':');
  const chatId = q.message ? q.message.chat.id : q.from.id;
  const id = Number(arg);
  const admin = isAdmin(s, u.id);
  switch (act) {
    case 'style': {
      if (!String(u.state || '').startsWith('site:style')) return ack('Бриф уже заполнен или не начат');
      if (!PALETTES[arg]) return ack();
      await ack(PALETTES[arg].title);
      return handleBriefAnswer(env, s, chatId, u, 'style', arg);
    }
    case 'skip':
      if (u.state !== 'site:wishes') return ack();
      await ack();
      return handleBriefAnswer(env, s, chatId, u, 'wishes', '');
    case 'restart':
      await ack();
      return startBrief(env, s, chatId, u.id);
    case 'confirm': {
      if (u.state !== 'site:confirm') return ack('Бриф не найден — начните заново', true);
      await ack();
      try {
        const oid = await createOrder(env, s, u);
        await notifyOwners(env, s, `🆕 Новый заказ сайта №${oid} — ${s.site.price_rub} ₽\nКлиент: ${clientRef({ ...u, user_id: u.id })}\nОжидаем оплату.`, {}, 'site', oid);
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
      const o = await one(env, "SELECT * FROM site_orders WHERE id = ? AND user_id = ? AND status IN ('awaiting_payment','payment_claimed')", id, u.id);
      if (!o) return send(env, chatId, 'Заказ не найден или уже оплачен.');
      if (s.payments_mode !== 'live' || !s.site.stars_enabled) return send(env, chatId, 'Оплата звёздами сейчас недоступна.');
      const link = await tg(env, 'createInvoiceLink', {
        title: `Сайт под ключ — заказ №${id}`,
        description: `Одностраничный сайт для «${String(safeJson(o.brief).name || '').slice(0, 60)}». Готов ${s.site.eta_text} после оплаты.`,
        payload: `v1|site_${id}|${u.id}`,
        provider_token: '',
        currency: 'XTR',
        prices: [{ label: 'Сайт под ключ', amount: o.stars || s.site.stars }],
      });
      return send(env, chatId, `Оплата заказа №${id}: <b>${o.stars || s.site.stars} ⭐</b>`, { reply_markup: { inline_keyboard: [[{ text: `Оплатить ${o.stars || s.site.stars} ⭐`, url: link }]] } });
    }
    // ---- действия владельца ----
    case 'ok':
      if (!admin) return ack('Только для владельца', true);
      await ack('Подтверждено');
      if (!(await confirmPayment(env, s, id, 'card'))) {
        const o = await one(env, 'SELECT status FROM site_orders WHERE id = ?', id);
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
      return send(env, chatId, (await sendToClient(env, s, id)) ? `✅ Ссылка отправлена клиенту (заказ №${id}).` : 'Сайт ещё не готов.');
    case 'regen': {
      if (!admin) return ack('Только для владельца', true);
      await ack('Собираю сайт…');
      await run(env, "UPDATE site_orders SET status = 'paid', gen_attempts = 0 WHERE id = ? AND status IN ('paid','ready','sent','generating')", id);
      return generateAndDeliver(env, s, id);
    }
  }
  return ack();
}

// Ответ владельца (Reply) на сообщение о заказе → клиенту
export async function relayOwnerReply(env, s, msg) {
  const link = await one(env, 'SELECT * FROM admin_links WHERE chat_id = ? AND msg_id = ?', msg.chat.id, msg.reply_to_message.message_id);
  if (!link || link.kind !== 'site') return false;
  const o = await one(env, 'SELECT * FROM site_orders WHERE id = ?', link.ref_id);
  if (!o) return false;
  await send(env, o.user_id, `💬 <b>Сообщение по заказу №${o.id}:</b>\n\n${e(msg.text)}`);
  await send(env, msg.chat.id, `✅ Отправлено клиенту (заказ №${o.id})`);
  return true;
}

export async function serveSite(env, slug) {
  const o = await one(env, "SELECT html FROM site_orders WHERE slug = ? AND status IN ('ready','sent')", slug);
  if (!o || !o.html) return new Response('Сайт не найден', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } });
  return new Response(o.html, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=300' } });
}
