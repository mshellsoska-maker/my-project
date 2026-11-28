// Обработчик обновлений Telegram-бота.
import { one, all, run, changes, now, isAdmin, escapeHtml, fmtDate, logError, base64ToBytes, setSetting } from './util.js';
import { BRAND, MODES } from './config.js';
import { tg, send, sendRich, safeSend, sendPhotoBytes, downloadFile } from './telegram.js';
import * as B from './billing.js';
import { doChat, doImage, doVoice, doSupportAi, createTicket, getOrCreateDialog, UserError, userView } from './services.js';
import { adminSummaryText } from './admin.js';
import * as ORD from './orders.js';
import * as CB from './clientbot.js';

export async function notifyAdmins(env, s, text, extra = {}) {
  for (const id of s.admins || []) await safeSend(env, id, text, extra);
}

function appUrl(s, origin) {
  return (s.app_url || origin) + '/app/';
}

function botLink(s) {
  return s.bot_username ? `https://t.me/${s.bot_username}` : '';
}

export function mainKeyboard() {
  return {
    keyboard: [
      [{ text: '🤖 Бот под ключ' }],
      [{ text: '💬 Новый чат' }, { text: '🎨 Картинка' }],
      [{ text: '💎 Тарифы' }, { text: '👤 Профиль' }],
      [{ text: '🎁 Пригласить друга' }, { text: '🆘 Поддержка' }],
    ],
    resize_keyboard: true,
    is_persistent: true,
  };
}

function appButton(s, origin, text = '🚀 Открыть Pulsar AI', hash = '') {
  return { text, web_app: { url: appUrl(s, origin) + hash } };
}

function welcomeText(s, user, isNew) {
  const b = B.balance(s, user);
  return (
    `<b>⚡ ${BRAND.name}</b> — ${BRAND.slogan.toLowerCase()}.\n\n` +
    (s.order.enabled ? `🤖 <b>Telegram-бот для вашего бизнеса за ${s.order.price_rub} ₽</b> — приём заявок, каталог с ценами, AI-ответы клиентам 24/7. Ответьте на 6 вопросов — бот будет готов ${s.order.eta_text}.\n\n` : '') +
    `Что я умею прямо здесь, в Telegram:\n` +
    `💬 AI-чат — вопросы, тексты, идеи, учёба\n` +
    `🎨 Генерация изображений по описанию\n` +
    `🎙 Расшифровка голосовых — просто перешлите голосовое\n` +
    `🌍 Переводчик · ✍️ Копирайтер · 📅 Контент-план · 💼 Бизнес · 👨‍💻 Код\n\n` +
    (isNew ? `🎁 Вам начислено <b>${user.bonus_credits}</b> приветственных кредитов.\n` : '') +
    `Сейчас доступно: <b>${b.total}</b> кредитов (${b.plan === 'free' ? `${s.free_daily_credits} бесплатно каждые сутки` : 'тариф ' + s.plans[b.plan]?.title}).\n\n` +
    `Просто напишите сообщение — и я отвечу. Я — нейросеть, а не человек.`
  );
}

export function plansText(s) {
  const c = s.credit_costs;
  let t = `<b>💎 Тарифы ${BRAND.name}</b>\n\n`;
  t += `<b>FREE</b> — 0 ⭐\n${s.free_daily_credits} кредитов каждые сутки, быстрая модель\n\n`;
  for (const [id, p] of Object.entries(s.plans)) {
    if (!p.enabled) continue;
    t += `<b>${p.title}</b> — ${p.stars} ⭐ / 30 дней\n${p.credits} кредитов, умная модель, длинные сообщения, приоритет\n\n`;
  }
  const packs = Object.values(s.packs).filter((p) => p.enabled);
  if (packs.length) t += `<b>Пакеты кредитов</b> (не сгорают): ${packs.map((p) => `${p.title} — ${p.stars} ⭐`).join(' · ')}\n\n`;
  t += `Расход: сообщение — ${c.fast} (умная модель — ${c.smart}), картинка — ${c.image}, минута голоса — ${c.voice_min}.\n`;
  t += `Оплата звёздами Telegram ⭐. Подписку можно отменить в любой момент.`;
  if (s.payments_mode !== 'live') t += `\n\n<i>⚙️ Оплата сейчас в тестовом режиме и скоро откроется.</i>`;
  return t;
}

function plansKeyboard(s) {
  const rows = [];
  for (const [id, p] of Object.entries(s.plans)) if (p.enabled) rows.push([{ text: `${p.title} — ${p.stars} ⭐`, callback_data: `buy:plan_${id}` }]);
  const packs = Object.entries(s.packs).filter(([, p]) => p.enabled);
  if (packs.length) rows.push(packs.map(([id, p]) => ({ text: `${p.title} — ${p.stars} ⭐`, callback_data: `buy:pack_${id}` })));
  return { inline_keyboard: rows };
}

function profileText(s, u) {
  const v = userView(s, u);
  const b = v.balance;
  let t = `<b>👤 Профиль</b>\n\n`;
  t += `Тариф: <b>${v.plan_title}</b>`;
  if (v.plan !== 'free') t += ` до ${fmtDate(v.plan_until)}${v.autorenew ? ' (автопродление)' : ' (без автопродления)'}`;
  t += `\nДоступно кредитов: <b>${b.total}</b>\n`;
  if (b.plan === 'free') t += `• бесплатные на сегодня: ${b.daily}\n`;
  else t += `• по тарифу: ${b.sub}\n`;
  t += `• бонусные: ${b.bonus}\n`;
  t += `Модель в чате: ${u.model === 'smart' ? 'умная' : 'быстрая'} · Режим: ${MODES[u.bot_mode]?.title || 'ассистент'}\n`;
  t += `Запросов всего: ${u.total_requests}\nУведомления: ${u.notify ? 'вкл' : 'выкл'}`;
  return t;
}

function profileKeyboard(s, u, origin) {
  const v = userView(s, u);
  const rows = [
    [{ text: '🧾 История', callback_data: 'm:history' }, { text: '🎟 Промокод', callback_data: 'm:promo' }],
    [
      { text: u.model === 'smart' ? '⚡ Быстрая модель' : '🧠 Умная модель', callback_data: `model:${u.model === 'smart' ? 'fast' : 'smart'}` },
      { text: u.notify ? '🔕 Выкл. уведомления' : '🔔 Вкл. уведомления', callback_data: 'm:notify' },
    ],
  ];
  if (v.plan !== 'free' && u.sub_charge_id) {
    rows.push([v.autorenew ? { text: '⏸ Отменить автопродление', callback_data: 'sub:cancel' } : { text: '▶️ Возобновить автопродление', callback_data: 'sub:resume' }]);
  }
  rows.push([{ text: '💎 Тарифы', callback_data: 'm:plans' }, appButton(s, origin, '📱 Приложение', '#profile')]);
  return { inline_keyboard: rows };
}

function modesKeyboard(s) {
  const rows = [];
  const entries = Object.entries(MODES).filter(([, m]) => s.services[m.service] !== false);
  for (let i = 0; i < entries.length; i += 2) {
    rows.push(entries.slice(i, i + 2).map(([k, m]) => ({ text: `${m.icon} ${m.title}`, callback_data: `mode:${k}` })));
  }
  return { inline_keyboard: rows };
}

async function refText(env, s, u) {
  const link = s.bot_username ? `https://t.me/${s.bot_username}?start=r_${u.id}` : '(ссылка появится после настройки бота)';
  const inv = await one(env, 'SELECT COUNT(*) AS n FROM users WHERE referrer_id = ?', u.id);
  const rew = await one(env, 'SELECT COUNT(*) AS n, COALESCE(SUM(credits),0) AS c FROM ref_rewards WHERE inviter_id = ?', u.id);
  return {
    link,
    text:
      `<b>🎁 Приглашайте друзей</b>\n\n` +
      `Друг получит +${s.referral.invitee_bonus} кредитов при старте, а вы — <b>+${s.referral.inviter_bonus}</b>, когда он сделает ${s.referral.activation_requests} запроса к нейросетям (до ${s.referral.monthly_cap} друзей в месяц).\n` +
      `Это бонусные кредиты, а не деньги.\n\n` +
      `Ваша ссылка:\n<code>${link}</code>\n\n` +
      `Приглашено: ${inv ? inv.n : 0} · Засчитано: ${rew ? rew.n : 0} · Получено: ${rew ? rew.c : 0} кредитов`,
  };
}

async function historyText(env, u) {
  const rows = await all(env, 'SELECT kind, credits, ok, created_at FROM usage WHERE user_id = ? ORDER BY id DESC LIMIT 12', u.id);
  const pays = await B.userPayments(env, u.id);
  const names = { chat: '💬 Чат', image: '🎨 Картинка', voice: '🎙 Голос', support_ai: '🆘 Поддержка' };
  let t = '<b>🧾 Последние действия</b>\n';
  if (!rows.length) t += 'Пока пусто.\n';
  for (const r of rows) t += `${fmtDate(r.created_at)} ${names[r.kind] || r.kind} ${r.ok ? `−${r.credits}` : '(ошибка, не списано)'}\n`;
  t += '\n<b>💳 Покупки</b>\n';
  if (!pays.length) t += 'Покупок пока нет.';
  for (const p of pays.slice(0, 8)) t += `${fmtDate(p.created_at)} ${p.product} — ${p.stars} ⭐ ${p.status === 'refunded' ? '(возврат)' : ''}${p.is_test ? ' [тест]' : ''}\n`;
  return t;
}

async function handleBuy(env, s, chatId, userId, key) {
  const p = B.product(s, key);
  if (!p) return send(env, chatId, 'Этот тариф сейчас недоступен.');
  if (s.payments_mode !== 'live') {
    if (isAdmin(s, userId)) {
      const r = await B.testPurchase(env, s, userId, key);
      return send(env, chatId, `🧪 Тестовая оплата «${p.title}» проведена${r.duplicate ? ' (дубликат)' : ''}. В выручку не засчитывается.`);
    }
    return send(env, chatId, '⚙️ Приём оплаты включается. Пока пользуйтесь бесплатными кредитами — мы сообщим, когда оплата откроется.');
  }
  const link = await B.createInvoice(env, s, userId, key);
  return send(
    env,
    chatId,
    p.type === 'plan'
      ? `Подписка <b>${p.title}</b>: ${p.credits} кредитов на 30 дней за <b>${p.stars} ⭐</b>.\nПродлевается автоматически каждые 30 дней, отменить можно в любой момент.\nОформляя оплату, вы принимаете /terms.`
      : `Пакет <b>${p.title}</b> за <b>${p.stars} ⭐</b>. Кредиты не сгорают.\nОформляя оплату, вы принимаете /terms.`,
    { reply_markup: { inline_keyboard: [[{ text: `Оплатить ${p.stars} ⭐`, url: link }]] } }
  );
}

export const TERMS = `<b>Условия использования ${BRAND.name}</b>

1. Сервис предоставляет доступ к нейросетям (AI-чат, изображения, расшифровка речи) через Telegram-бота и Mini App. Ответы формирует нейросеть, они могут содержать ошибки — проверяйте важную информацию.
2. Оплата производится в Telegram Stars. Подписка действует 30 дней и продлевается автоматически, пока вы её не отмените. Кредиты подписки действуют до конца периода, кредиты пакетов не сгорают.
3. Возврат: если услуга не была оказана из-за технической ошибки, напишите /paysupport — мы рассмотрим обращение и при обоснованности вернём звёзды через Telegram.
4. Запрещено использовать сервис для незаконных целей, создания запрещённого контента, спама и обхода ограничений сервиса. При нарушении доступ может быть ограничен.
5. Ограничения: действуют лимиты частоты и длины запросов; при перегрузке бесплатный доступ может быть временно ограничен.
6. Сервис не является официальным продуктом OpenAI, Anthropic, Google, Meta или Telegram.
7. Поддержка: кнопка «Поддержка» или /paysupport по вопросам оплаты.
8. «Бот под ключ»: оплата переводом владельцу сервиса (подтверждается вручную после поступления средств) или звёздами Telegram. Бот собирается после подтверждения оплаты и работает на сервере Pulsar AI, пока заказ активен. Клиент подключает его под своим именем, передав токен из @BotFather; токен используется только для работы бота. Если бот не был передан по нашей вине — деньги возвращаются.`;

export const PRIVACY = `<b>Политика конфиденциальности ${BRAND.name}</b>

• Мы храним: ваш Telegram ID, имя и username (из Telegram), язык, баланс и тариф, историю покупок, журнал использования (тип запроса, списанные кредиты), источник перехода.
• История диалогов хранится 30 дней для работы контекста и затем удаляется автоматически. Вы можете удалить диалоги сами в приложении.
• Изображения и голосовые не сохраняются на наших серверах после обработки (расшифровка хранится 30 дней).
• Тексты запросов передаются для обработки нейросетям Cloudflare Workers AI. Не отправляйте пароли, данные карт и другую чувствительную информацию.
• Платёжные данные обрабатывает Telegram — мы их не получаем.
• Мы не продаём и не передаём данные третьим лицам для рекламы.
• «Бот под ключ»: храним ответы из заявки на бота, токен вашего бота (только для его работы, не показывается в интерфейсах) и заявки ваших клиентов (имя, контакт, комментарий) — их видите только вы в своём боте.
• Удаление данных: напишите в поддержку «удалить мои данные».`;

async function sendMenu(env, s, chatId, u, isNew, origin) {
  await send(env, chatId, welcomeText(s, u, isNew), { reply_markup: mainKeyboard() });
  await send(env, chatId, 'Откройте приложение — там чат, генератор изображений, тарифы и профиль:', {
    reply_markup: { inline_keyboard: [[appButton(s, origin)], [{ text: '🧭 Режимы чата', callback_data: 'm:newchat' }, { text: '💎 Тарифы', callback_data: 'm:plans' }]] },
  });
}

async function handleCommand(env, s, msg, u, cmd, arg, origin) {
  const chatId = msg.chat.id;
  const admin = isAdmin(s, u.id);
  switch (cmd) {
    case '/start':
    case '/menu':
      return sendMenu(env, s, chatId, u, false, origin);
    case '/order':
      return ORD.startBrief(env, s, chatId, u.id);
    case '/orders': {
      const r = await ORD.listOrdersText(env, s, u.id);
      return send(env, chatId, r.text, r.kb ? { reply_markup: r.kb } : {});
    }
    case '/cancel':
      await run(env, 'UPDATE users SET state = NULL, order_draft = NULL WHERE id = ?', u.id);
      return send(env, chatId, 'Действие отменено.', { reply_markup: mainKeyboard() });
    case '/app':
      return send(env, chatId, 'Открыть приложение:', { reply_markup: { inline_keyboard: [[appButton(s, origin)]] } });
    case '/new':
    case '/mode':
      return send(env, chatId, 'Выберите режим — начнётся новый диалог:', { reply_markup: modesKeyboard(s) });
    case '/image':
      if (arg) return runImage(env, s, chatId, u, arg);
      await setState(env, u.id, 'await_image');
      return send(env, chatId, '🎨 Опишите картинку одним сообщением. Например: «уютная кофейня в стиле киберпанк, неон, дождь»');
    case '/plans':
    case '/buy':
      return send(env, chatId, plansText(s), { reply_markup: plansKeyboard(s) });
    case '/profile':
    case '/balance':
      return send(env, chatId, profileText(s, u), { reply_markup: profileKeyboard(s, u, origin) });
    case '/ref':
      return send(env, chatId, (await refText(env, s, u)).text);
    case '/promo':
      if (arg) return runPromo(env, s, chatId, u, arg);
      await setState(env, u.id, 'await_promo');
      return send(env, chatId, '🎟 Отправьте промокод одним сообщением.');
    case '/support':
      await setState(env, u.id, 'await_support_ai');
      return send(env, chatId, '🆘 Опишите вопрос — AI-помощник ответит сразу. Нужен человек? Нажмите кнопку ниже.', {
        reply_markup: { inline_keyboard: [[{ text: '👤 Написать человеку', callback_data: 'sup:human' }]] },
      });
    case '/paysupport':
      await setState(env, u.id, 'await_support_pay');
      return send(
        env,
        chatId,
        '💳 <b>Поддержка по оплате</b>\nОпишите проблему одним сообщением (что купили, когда, что пошло не так). Обращение получит владелец сервиса — ответ придёт сюда. Возврат звёзд выполняется через Telegram.'
      );
    case '/terms':
      return send(env, chatId, TERMS);
    case '/privacy':
      return send(env, chatId, PRIVACY);
    case '/help':
      return send(
        env,
        chatId,
        `<b>Как пользоваться</b>\n• Пишите сообщение — ответит нейросеть\n• /order — заказать бота под ключ · /orders — мои заказы\n• /new — новый диалог и выбор режима\n• /image описание — картинка\n• Перешлите голосовое — получите текст\n• /plans — тарифы · /profile — баланс\n• /ref — пригласить друга · /promo — промокод\n• /support — помощь · /paysupport — оплата\n• /terms · /privacy`
      );
    // ----- администратор -----
    case '/admin':
    case '/stats':
      if (!admin) break;
      return send(env, chatId, await adminSummaryText(env, s), {
        reply_markup: { inline_keyboard: [[appButton(s, origin, '🛠 Админ-панель', '#admin')]] },
      });
    case '/refund': {
      if (!admin) break;
      if (!arg) return send(env, chatId, 'Использование: /refund <charge_id>');
      try {
        const r = await B.refundPayment(env, s, arg.trim());
        if (!r.ok) return send(env, chatId, '❌ ' + r.error);
        await safeSend(env, r.payment.user_id, '↩️ Возврат по вашему платежу выполнен, звёзды вернутся на баланс Telegram.');
        return send(env, chatId, `✅ Возврат выполнен: ${r.payment.stars} ⭐ пользователю ${r.payment.user_id}`);
      } catch (e) {
        return send(env, chatId, '❌ Ошибка возврата: ' + escapeHtml(e.message));
      }
    }
    case '/grant': {
      if (!admin) break;
      const [uid, n] = (arg || '').split(/\s+/).map(Number);
      if (!uid || !n) return send(env, chatId, 'Использование: /grant <user_id> <кредиты>');
      const r = await run(env, 'UPDATE users SET bonus_credits = MAX(0, bonus_credits + ?) WHERE id = ?', n, uid);
      return send(env, chatId, changes(r) ? `✅ Пользователю ${uid}: ${n > 0 ? '+' : ''}${n} кредитов` : 'Пользователь не найден');
    }
    case '/ban':
    case '/unban': {
      if (!admin) break;
      const uid = Number(arg);
      if (!uid) return send(env, chatId, `Использование: ${cmd} <user_id>`);
      await run(env, 'UPDATE users SET banned = ? WHERE id = ?', cmd === '/ban' ? 1 : 0, uid);
      return send(env, chatId, `✅ Готово`);
    }
  }
  return send(env, chatId, 'Неизвестная команда. /help — список команд.');
}

async function setState(env, userId, state) {
  await run(env, 'UPDATE users SET state = ? WHERE id = ?', state, userId);
}

async function runPromo(env, s, chatId, u, code) {
  const r = await B.redeemPromo(env, s, u.id, code);
  return send(env, chatId, r.ok ? `✅ ${r.message}` : `❌ ${r.error}`);
}

async function runImage(env, s, chatId, u, prompt) {
  await tg(env, 'sendChatAction', { chat_id: chatId, action: 'upload_photo' }).catch(() => {});
  try {
    const r = await doImage(env, s, u.id, { prompt, via: 'bot' });
    await sendPhotoBytes(env, chatId, base64ToBytes(r.b64), `🎨 ${prompt.slice(0, 200)}\n−${r.credits} кредитов · ${BRAND.name}`);
  } catch (e) {
    await replyError(env, s, chatId, e);
  }
}

async function replyError(env, s, chatId, e) {
  if (e instanceof UserError) {
    const kb = ['credits', 'plan', 'budget'].includes(e.code)
      ? { reply_markup: { inline_keyboard: [[{ text: '💎 Тарифы', callback_data: 'm:plans' }]] } }
      : {};
    return send(env, chatId, e.message, kb);
  }
  await logError(env, 'bot', e);
  return send(env, chatId, 'Произошла ошибка. Попробуйте ещё раз чуть позже.');
}

async function runChat(env, s, chatId, u, text) {
  await tg(env, 'sendChatAction', { chat_id: chatId, action: 'typing' }).catch(() => {});
  try {
    const r = await doChat(env, s, u.id, { dialogId: u.bot_dialog_id, text, modelKey: u.model, mode: u.bot_mode, via: 'bot' });
    if (r.dialogId !== u.bot_dialog_id) await run(env, 'UPDATE users SET bot_dialog_id = ? WHERE id = ?', r.dialogId, u.id);
    await sendRich(env, chatId, r.reply);
  } catch (e) {
    await replyError(env, s, chatId, e);
  }
}

async function forwardTicket(env, s, u, id, text, kind) {
  const who = `${escapeHtml(u.first_name || '')}${u.username ? ' @' + escapeHtml(u.username) : ''} (id ${u.id})`;
  for (const adminId of s.admins || []) {
    const m = await safeSend(
      env,
      adminId,
      `📩 <b>Обращение #${id}</b> ${kind === 'pay' ? '[ОПЛАТА]' : ''}\nОт: ${who}\n\n${escapeHtml(text)}\n\n<i>Ответьте на это сообщение (Reply) — ответ уйдёт пользователю.</i>`
    );
    if (m) await run(env, 'UPDATE tickets SET admin_msg_id = ? WHERE id = ?', m.message_id, id);
  }
}

async function handleText(env, s, msg, u, origin) {
  const chatId = msg.chat.id;
  const text = msg.text.trim();

  // Ответ администратора на обращение
  if (isAdmin(s, u.id) && msg.reply_to_message) {
    if (await ORD.relayOwnerReply(env, s, msg)) return;
    const t = await one(env, 'SELECT * FROM tickets WHERE admin_msg_id = ?', msg.reply_to_message.message_id);
    if (t) {
      await send(env, t.user_id, `💬 <b>Ответ поддержки</b> на обращение #${t.id}:\n\n${escapeHtml(text)}`);
      await run(env, "UPDATE tickets SET status = 'answered', answer = ?, answered_at = ? WHERE id = ?", text, now(), t.id);
      return send(env, chatId, `✅ Ответ на #${t.id} отправлен`);
    }
  }

  const menu = {
    '🤖 Бот под ключ': '/order',
    '💬 Новый чат': '/new',
    '🎨 Картинка': '/image',
    '💎 Тарифы': '/plans',
    '👤 Профиль': '/profile',
    '🎁 Пригласить друга': '/ref',
    '🆘 Поддержка': '/support',
  };
  if (menu[text]) {
    await setState(env, u.id, null);
    return handleCommand(env, s, msg, u, menu[text], '', origin);
  }
  if (text.startsWith('/')) {
    const [c, ...rest] = text.split(/\s+/);
    const cmd = c.split('@')[0].toLowerCase();
    const arg = rest.join(' ');
    if (cmd === '/start' && arg) return handleStartParam(env, s, msg, u, arg, origin);
    await setState(env, u.id, null);
    return handleCommand(env, s, msg, u, cmd, arg, origin);
  }

  const state = u.state;
  if (state && state.startsWith('ord:')) {
    const key = state.slice(4);
    if (key.startsWith('token:')) return ORD.handleTokenMessage(env, s, msg, u, Number(key.slice(6)));
    if (key === 'features') return send(env, chatId, 'Отметьте функции кнопками выше 👆 и нажмите «Готово» (или /cancel).');
    if (key === 'confirm') return send(env, chatId, 'Подтвердите заявку кнопкой выше 👆 или нажмите /cancel.');
    return ORD.handleBriefAnswer(env, s, chatId, u, key, text);
  }
  if (state) await setState(env, u.id, null);
  switch (state) {
    case 'await_image':
      return runImage(env, s, chatId, u, text);
    case 'await_promo':
      return runPromo(env, s, chatId, u, text);
    case 'await_support':
    case 'await_support_pay': {
      try {
        const id = await createTicket(env, s, u.id, text);
        await forwardTicket(env, s, u, id, text, state === 'await_support_pay' ? 'pay' : 'general');
        return send(env, chatId, `✅ Обращение #${id} принято. Ответ придёт сюда, в этот чат.`);
      } catch (e) {
        return replyError(env, s, chatId, e);
      }
    }
    case 'await_support_ai': {
      try {
        await tg(env, 'sendChatAction', { chat_id: chatId, action: 'typing' }).catch(() => {});
        const r = await doSupportAi(env, s, u.id, text);
        return sendRich(env, chatId, '🤖 ' + r.answer, {
          reply_markup: { inline_keyboard: [[{ text: '👤 Написать человеку', callback_data: 'sup:human' }]] },
        });
      } catch (e) {
        return replyError(env, s, chatId, e);
      }
    }
  }
  return runChat(env, s, chatId, u, text);
}

async function handleStartParam(env, s, msg, u, param, origin) {
  if (param.startsWith('claim_')) {
    const token = param.slice(6);
    if (s.claim_token && token === s.claim_token) {
      const admins = [...new Set([...(s.admins || []), u.id])];
      await setSetting(env, 'admins', admins);
      await setSetting(env, 'claim_token', '');
      return send(env, msg.chat.id, '👑 Вы назначены владельцем и администратором. Команда /admin — сводка, кнопка ниже — админ-панель.', {
        reply_markup: { inline_keyboard: [[appButton(s, origin, '🛠 Админ-панель', '#admin')]] },
      });
    }
    return send(env, msg.chat.id, 'Ссылка недействительна или уже использована.');
  }
  if (param === 'order') return ORD.startBrief(env, s, msg.chat.id, u.id);
  if (param.startsWith('demo_')) {
    if (await CB.startDemo(env, s, msg.chat.id, msg.from, param.slice(5))) return;
    return send(env, msg.chat.id, 'Демо-бот не найден.');
  }
  return sendMenu(env, s, msg.chat.id, u, false, origin);
}

async function handleVoice(env, s, msg, u) {
  const chatId = msg.chat.id;
  const media = msg.voice || msg.audio || msg.video_note;
  if (media.file_size && media.file_size > 19 * 1024 * 1024) return send(env, chatId, 'Файл слишком большой (максимум 19 МБ).');
  await tg(env, 'sendChatAction', { chat_id: chatId, action: 'typing' }).catch(() => {});
  try {
    if (s.services.voice === false) throw new UserError('Сервис временно недоступен.');
    const bytes = await downloadFile(env, media.file_id);
    const r = await doVoice(env, s, u.id, { bytes, duration: media.duration || 60, via: 'bot' });
    await sendRich(env, chatId, `📝 **Расшифровка** (−${r.credits} кр.):\n\n${r.text}`, {
      reply_markup: {
        inline_keyboard: [[{ text: '🤖 Ответить на это', callback_data: `v:r:${r.id}` }, { text: '📌 Кратко', callback_data: `v:s:${r.id}` }]],
      },
    });
  } catch (e) {
    await replyError(env, s, chatId, e);
  }
}

async function handleCallback(env, s, q, origin) {
  const data = q.data || '';
  const chatId = q.message ? q.message.chat.id : q.from.id;
  const { user: u } = await B.ensureUser(env, s, q.from);
  const ack = (text, alert = false) => tg(env, 'answerCallbackQuery', { callback_query_id: q.id, text, show_alert: alert }).catch(() => {});
  if (u.banned) return ack('Доступ ограничен', true);

  if (data.startsWith('ord:')) return ORD.handleOrderCallback(env, s, q, u, ack);
  if (data.startsWith('cb:')) {
    if (u.state && u.state.startsWith('demo:') && (await CB.demoCallback(env, s, Number(u.state.slice(5)), q))) return;
    return ack('Демо завершено');
  }
  if (data.startsWith('buy:')) {
    await ack();
    try {
      return await handleBuy(env, s, chatId, u.id, data.slice(4));
    } catch (e) {
      await logError(env, 'buy', e);
      return send(env, chatId, 'Не удалось создать счёт. Попробуйте ещё раз.');
    }
  }
  if (data.startsWith('mode:')) {
    const key = data.slice(5);
    if (!MODES[key]) return ack();
    const d = await getOrCreateDialog(env, u.id, null, key);
    await run(env, 'UPDATE users SET bot_mode = ?, bot_dialog_id = ?, state = NULL WHERE id = ?', key, d.id, u.id);
    await ack(MODES[key].title);
    return send(env, chatId, `${MODES[key].icon} <b>${MODES[key].title}</b>\n${MODES[key].hint}. Новый диалог начат — пишите!`);
  }
  if (data.startsWith('model:')) {
    const key = data.slice(6) === 'smart' ? 'smart' : 'fast';
    if (key === 'smart' && B.activePlan(u) === 'free') return ack('Умная модель доступна на тарифах BASIC и выше', true);
    await run(env, 'UPDATE users SET model = ? WHERE id = ?', key, u.id);
    return ack(key === 'smart' ? `🧠 Умная модель (${s.credit_costs.smart} кр./сообщение)` : `⚡ Быстрая модель (${s.credit_costs.fast} кр./сообщение)`, true);
  }
  if (data.startsWith('v:')) {
    const [, act, id] = data.split(':');
    const t = await one(env, 'SELECT text FROM transcripts WHERE id = ? AND user_id = ?', Number(id), u.id);
    await ack();
    if (!t) return send(env, chatId, 'Расшифровка не найдена (хранится 30 дней).');
    const text = act === 's' ? `Сделай краткое содержание (главные мысли списком):\n\n${t.text}` : t.text;
    return runChat(env, s, chatId, u, text.slice(0, s.max_input_chars[B.activePlan(u) === 'free' ? 'free' : 'paid']));
  }
  if (data === 'sub:cancel' || data === 'sub:resume') {
    try {
      const r = await B.setSubscriptionCanceled(env, u.id, data === 'sub:cancel');
      if (!r.ok) return ack(r.error, true);
      await ack(data === 'sub:cancel' ? 'Автопродление отменено. Доступ сохранится до конца периода.' : 'Автопродление возобновлено', true);
      const fresh = await B.getUser(env, u.id);
      return send(env, chatId, profileText(s, fresh), { reply_markup: profileKeyboard(s, fresh, origin) });
    } catch (e) {
      await logError(env, 'sub', e);
      return ack('Не удалось изменить подписку. Попробуйте позже или через настройки Telegram.', true);
    }
  }
  if (data === 'sup:human') {
    await run(env, "UPDATE users SET state = 'await_support' WHERE id = ?", u.id);
    await ack();
    return send(env, chatId, '👤 Опишите вопрос одним сообщением — его получит владелец сервиса. Ответ придёт сюда.');
  }
  await ack();
  switch (data) {
    case 'm:plans':
      return send(env, chatId, plansText(s), { reply_markup: plansKeyboard(s) });
    case 'm:profile':
      return send(env, chatId, profileText(s, u), { reply_markup: profileKeyboard(s, u, origin) });
    case 'm:newchat':
      return send(env, chatId, 'Выберите режим — начнётся новый диалог:', { reply_markup: modesKeyboard(s) });
    case 'm:history':
      return send(env, chatId, await historyText(env, u));
    case 'm:promo':
      await setState(env, u.id, 'await_promo');
      return send(env, chatId, '🎟 Отправьте промокод одним сообщением.');
    case 'm:notify': {
      await run(env, 'UPDATE users SET notify = 1 - notify WHERE id = ?', u.id);
      const fresh = await B.getUser(env, u.id);
      return send(env, chatId, `Уведомления ${fresh.notify ? 'включены 🔔' : 'выключены 🔕'}`);
    }
  }
}

async function handlePayment(env, s, msg) {
  const sp = msg.successful_payment;
  const userId = msg.from.id;
  const r = await B.applyPayment(env, s, userId, sp);
  if (r.duplicate) return;
  const p = r.product;
  if (p.type === 'order') {
    await notifyAdmins(env, s, `💰 <b>Оплата звёздами</b>: бот, заказ №${p.id} — ${sp.total_amount} ⭐\ncharge_id: <code>${escapeHtml(sp.telegram_payment_charge_id)}</code>`);
    await ORD.confirmPayment(env, s, p.id, 'stars');
    return;
  }
  const u = await B.getUser(env, userId);
  const renewal = sp.is_recurring && !sp.is_first_recurring;
  await send(
    env,
    msg.chat.id,
    p.type === 'plan'
      ? `✅ ${renewal ? 'Подписка продлена' : 'Подписка оформлена'}: <b>${p.title}</b> до ${fmtDate(u.plan_until)}.\nНачислено ${p.credits} кредитов. Спасибо! 💜`
      : `✅ Оплата прошла: +${p.credits} кредитов. Спасибо! 💜`
  );
  await notifyAdmins(
    env,
    s,
    `💰 <b>${renewal ? 'Продление' : 'Новая оплата'}</b>: ${p.title} — ${sp.total_amount} ⭐\nПользователь: ${escapeHtml(u.first_name || '')} ${u.username ? '@' + escapeHtml(u.username) : ''} (id ${u.id}), источник: ${escapeHtml(u.source || '—')}\ncharge_id: <code>${escapeHtml(sp.telegram_payment_charge_id)}</code>`
  );
}

export async function handleUpdate(env, s, update, origin) {
  // Защита от повторной доставки одного и того же обновления
  if (update.update_id != null) {
    const r = await run(env, 'INSERT OR IGNORE INTO updates_seen(update_id, created_at) VALUES(?, ?)', update.update_id, now());
    if (changes(r) !== 1) return;
  }

  if (update.pre_checkout_query) {
    const q = update.pre_checkout_query;
    const err = await B.validatePreCheckout(env, s, q).catch(() => 'Ошибка проверки заказа');
    return tg(env, 'answerPreCheckoutQuery', err ? { pre_checkout_query_id: q.id, ok: false, error_message: err } : { pre_checkout_query_id: q.id, ok: true });
  }

  if (update.callback_query) return handleCallback(env, s, update.callback_query, origin);

  if (update.my_chat_member) {
    const m = update.my_chat_member;
    if (m.chat.type === 'private' && m.new_chat_member?.status === 'kicked') {
      await run(env, 'UPDATE users SET notify = 0 WHERE id = ?', m.from.id);
    }
    return;
  }

  const msg = update.message;
  if (!msg || !msg.from || msg.from.is_bot) return;
  if (msg.chat.type !== 'private') return; // работаем только в личных чатах

  const startParam = msg.text && msg.text.startsWith('/start ') ? msg.text.slice(7).trim() : '';
  const { user, isNew } = await B.ensureUser(env, s, msg.from, startParam);
  if (msg.successful_payment) return handlePayment(env, s, msg);
  if (msg.refunded_payment) {
    await B.refundPayment(env, s, msg.refunded_payment.telegram_payment_charge_id, { callTelegram: false });
    return notifyAdmins(env, s, `↩️ Возврат через Telegram: ${msg.refunded_payment.total_amount} ⭐, пользователь ${msg.from.id}`);
  }
  if (user.banned) return send(env, msg.chat.id, 'Доступ ограничен. Если это ошибка — напишите /paysupport.');

  if (isNew) {
    await sendMenu(env, s, msg.chat.id, user, true, origin);
    if (startParam.startsWith('claim_')) return handleStartParam(env, s, msg, user, startParam, origin);
    if (startParam === 'order') return ORD.startBrief(env, s, msg.chat.id, user.id);
    if (startParam.startsWith('demo_')) return handleStartParam(env, s, msg, user, startParam, origin);
    if (msg.text && msg.text.startsWith('/start')) return;
  }
  if (user.state && user.state.startsWith('demo:')) {
    const txt = (msg.text || '').trim();
    if (txt === CB.EXIT_DEMO || txt === '/exit' || txt === '/menu' || (txt.startsWith('/start') && !txt.startsWith('/start demo_'))) {
      await run(env, 'UPDATE users SET state = NULL WHERE id = ?', user.id);
      return sendMenu(env, s, msg.chat.id, user, false, origin);
    }
    if (!txt.startsWith('/start demo_') && (msg.text || msg.contact) && (await CB.demoMessage(env, s, Number(user.state.slice(5)), msg))) return;
  }
  if (msg.voice || msg.audio || msg.video_note) return handleVoice(env, s, msg, user);
  if (msg.text) return handleText(env, s, msg, user, origin);
  if (msg.photo || msg.document || msg.video || msg.sticker) {
    return send(env, msg.chat.id, 'Пока я работаю с текстом и голосовыми. Опишите задачу словами 🙂');
  }
}
