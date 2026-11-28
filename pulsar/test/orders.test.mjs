import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv, sendUpdate, text, lastSent, callsOf, tgCalls, userFrom, api, worker, ORIGIN, TOKEN } from './harness.mjs';
import { one, setSetting, getSettings } from '../src/util.js';
import { retryStuck } from '../src/orders.js';

const OWNER = 999;
const CLIENT_TOKEN = '7777777:BBclientTokenForTests_abcdefghijklmnopq';
let env_;
const cb = (uid, data) => sendUpdate(env_, { callback_query: { id: 'cb' + Math.random(), from: userFrom(uid), message: { message_id: 1, chat: { id: uid, type: 'private' } }, data } });
const sentTo = (uid) => tgCalls.filter((c) => c.method === 'sendMessage' && String(c.params.chat_id) === String(uid)).map((c) => c.params.text);

async function fillBrief(env, uid, name = 'Студия «Ноготок»') {
  env_ = env;
  await text(env, uid, '/start');
  await text(env, uid, '🤖 Бот под ключ');
  assert.match(lastSent(uid).params.text, /1\/6/);
  await text(env, uid, name);
  await text(env, uid, 'Маникюр и педикюр в Казани для занятых девушек');
  await text(env, uid, 'Маникюр с покрытием — 1500 ₽\nПедикюр — от 2000 ₽');
  await text(env, uid, '+7 900 123-45-67, ул. Баумана 1, 10:00–21:00');
  assert.match(lastSent(uid).params.text, /Что должен уметь бот/);
  await text(env, uid, 'всё');
  assert.match(lastSent(uid).params.text, /кнопками выше/);
  await cb(uid, 'ord:feat:faq'); // выключить FAQ
  await cb(uid, 'ord:featdone');
  await cb(uid, 'ord:skip');
  assert.match(lastSent(uid).params.text, /Проверьте заявку/);
  assert.doesNotMatch(lastSent(uid).params.text, /Частые вопросы,/);
  await cb(uid, 'ord:confirm');
  return one(env, 'SELECT * FROM bot_orders WHERE user_id = ? ORDER BY id DESC', uid);
}

test('bot order: brief → card claim → owner confirms → bot built → demo → client connects token → live requests', async () => {
  const env = await makeEnv({ admin: OWNER });
  await text(env, OWNER, '/start');
  const s0 = await getSettings(env, true);
  let r = await api(env, OWNER, 'admin/settings', { key: 'order', value: { ...s0.order, pay_instructions: 'СБП: +7 900 000-00-00, Т-Банк, Иван И.' } });
  assert.equal(r.data.ok, true);

  const C = 601;
  const o = await fillBrief(env, C);
  assert.equal(o.status, 'awaiting_payment');
  assert.equal(o.price_rub, 2990);
  assert.deepEqual(JSON.parse(o.brief).features, ['catalog', 'requests', 'ai', 'contacts']);
  const pay = lastSent(C);
  assert.match(pay.params.text, /СБП: \+7 900 000-00-00/);
  assert.equal(pay.params.reply_markup.inline_keyboard[0][0].callback_data, 'ord:paid:' + o.id);

  await cb(C, 'ord:paid:' + o.id);
  assert.match(lastSent(C).params.text, /в течение пары часов/);
  const claim = lastSent(OWNER);
  assert.match(claim.params.text, /Клиент сообщил об оплате/);
  assert.match(claim.params.text, /@user601/);

  await cb(C, 'ord:ok:' + o.id); // клиент не может подтвердить сам
  assert.equal((await one(env, 'SELECT status FROM bot_orders WHERE id = ?', o.id)).status, 'payment_claimed');

  await cb(OWNER, 'ord:ok:' + o.id);
  const done = await one(env, 'SELECT * FROM bot_orders WHERE id = ?', o.id);
  assert.equal(done.status, 'ready');
  const bot = await one(env, 'SELECT * FROM client_bots WHERE id = ?', done.bot_id);
  assert.equal(bot.status, 'demo');
  assert.equal(bot.admin_id, C);
  assert.ok(sentTo(C).some((t) => /Оплата по заказу №\d+ подтверждена/.test(t) && /пары часов/.test(t)));
  const ready = sentTo(OWNER).pop();
  assert.match(ready, /Бот по заказу №\d+ готов/);
  assert.match(ready, /@user601/);
  assert.match(ready, new RegExp(`start=demo_${bot.slug}`));
  assert.match(callsOf('sendDocument').pop().params.document, /file/);

  // демо: владелец открывает бота по ссылке
  await text(env, OWNER, '/start demo_' + bot.slug);
  assert.ok(sentTo(OWNER).some((t) => /Демо бота «Студия «Ноготок»»/.test(t)));
  assert.match(lastSent(OWNER).params.text, /Это бот студии/);
  const kb = lastSent(OWNER).params.reply_markup.keyboard.flat().map((b) => b.text);
  assert.deepEqual(kb, ['📋 Услуги и цены', '📝 Оставить заявку', '📞 Контакты', 'ℹ️ О нас', '⬅️ Выйти из демо']);
  await text(env, OWNER, '📋 Услуги и цены');
  assert.match(lastSent(OWNER).params.text, /Маникюр с покрытием<\/b> — 1500 ₽/);
  await cb(OWNER, 'cb:svc:0');
  assert.match(lastSent(OWNER).params.text, /Снятие, обработка/);
  await cb(OWNER, 'cb:req:0');
  assert.match(lastSent(OWNER).params.text, /Как вас зовут/);
  await text(env, OWNER, 'Анна');
  await sendUpdate(env, { message: { message_id: 3, from: userFrom(OWNER), chat: { id: OWNER, type: 'private' }, date: 0, contact: { phone_number: '+79991112233', first_name: 'Анна' } } });
  await text(env, OWNER, 'Завтра после 18:00');
  assert.match(lastSent(OWNER).params.text, /Так эта заявка придёт владельцу/);
  assert.match(lastSent(OWNER).params.text, /\+79991112233/);
  await text(env, OWNER, 'Сколько стоит педикюр?');
  assert.match(lastSent(OWNER).params.text, /🤖/);
  const sys = env.AI.calls.at(-1).input.messages[0].content;
  assert.match(sys, /Педикюр: от 2000 ₽/);
  await text(env, OWNER, '⬅️ Выйти из демо');
  assert.equal((await one(env, `SELECT state FROM users WHERE id = ${OWNER}`)).state, null);

  // владелец отправляет клиенту
  await cb(OWNER, 'ord:send:' + o.id);
  assert.match(lastSent(C).params.text, /Ваш бот готов/);
  assert.equal(lastSent(C).params.reply_markup.inline_keyboard[0][0].callback_data, 'ord:connect:' + o.id);

  // клиент подключает токен
  await cb(C, 'ord:connect:' + o.id);
  await text(env, C, 'не токен');
  assert.match(lastSent(C).params.text, /не похоже на токен/);
  await text(env, C, TOKEN);
  assert.match(lastSent(C).params.text, /токен нашего бота/);
  await text(env, C, CLIENT_TOKEN);
  assert.match(lastSent(C).params.text, /Бот @NogotokKznBot запущен/);
  const wh = callsOf('setWebhook').pop();
  assert.equal(wh.token, CLIENT_TOKEN);
  assert.equal(wh.params.url, ORIGIN + '/cb/' + bot.id);
  const live = await one(env, 'SELECT * FROM client_bots WHERE id = ?', bot.id);
  assert.equal(live.status, 'live');
  assert.equal((await one(env, 'SELECT status FROM bot_orders WHERE id = ?', o.id)).status, 'live');
  assert.ok(callsOf('deleteMessage').length > 0);

  // покупатель клиента пишет в его бота
  const post = (u, secret) => worker.fetch(new Request(ORIGIN + '/cb/' + bot.id, { method: 'POST', headers: { 'x-telegram-bot-api-secret-token': secret }, body: JSON.stringify(u) }), env);
  assert.equal((await post({ update_id: 1, message: {} }, 'bad')).status, 403);
  const B = 777;
  const m = (id, extra) => ({ update_id: id, message: { message_id: id, from: userFrom(B), chat: { id: B, type: 'private' }, date: 0, ...extra } });
  await post(m(10, { text: '/start' }), live.webhook_secret);
  let last = callsOf('sendMessage').pop();
  assert.equal(last.token, CLIENT_TOKEN);
  assert.match(last.params.text, /Это бот студии/);
  await post(m(11, { text: '📝 Оставить заявку' }), live.webhook_secret);
  await post(m(12, { text: 'Мария' }), live.webhook_secret);
  await post(m(13, { text: '+7 911 222-33-44' }), live.webhook_secret);
  await post(m(14, { text: '-' }), live.webhook_secret);
  await post(m(14, { text: '-' }), live.webhook_secret); // повтор доставки
  const toClient = callsOf('sendMessage').filter((c) => c.token === CLIENT_TOKEN && String(c.params.chat_id) === String(C));
  assert.equal(toClient.length, 1);
  assert.match(toClient[0].params.text, /Новая заявка/);
  assert.match(toClient[0].params.text, /Мария/);
  assert.equal((await one(env, 'SELECT COUNT(*) AS n FROM client_requests WHERE bot_id = ? AND is_demo = 0', bot.id)).n, 1);
  // клиент смотрит заявки в своём боте
  await post({ update_id: 20, message: { message_id: 20, from: userFrom(C), chat: { id: C, type: 'private' }, date: 0, text: '/requests' } }, live.webhook_secret);
  assert.match(callsOf('sendMessage').pop().params.text, /Мария/);

  const st = await api(env, OWNER, 'admin/stats');
  assert.equal(st.data.orders.rub_total, 2990);
  assert.equal(st.data.client_bots.live, 1);
  const ol = await api(env, OWNER, 'admin/orders');
  assert.equal(ol.data.orders[0].requests, 1);
  assert.equal(ol.data.orders[0].bot_username, 'NogotokKznBot');
  assert.equal(JSON.stringify(ol.data).includes(CLIENT_TOKEN), false);

  // владелец отключает бота
  r = await api(env, OWNER, 'admin/orders/' + o.id, { action: 'disable_bot' });
  assert.equal(r.data.ok, true);
  assert.equal((await post(m(30, { text: '/start' }), live.webhook_secret)).status, 403);
});

test('bot order: owner rejects claim; cancel; no instructions shows only cancel', async () => {
  const env = await makeEnv({ admin: OWNER });
  await text(env, OWNER, '/start');
  const o = await fillBrief(env, 602);
  assert.match(lastSent(602).params.text, /Приём оплаты настраивается/);
  await cb(602, 'ord:paid:' + o.id);
  await cb(OWNER, 'ord:no:' + o.id);
  assert.match(lastSent(602).params.text, /не видим оплату/);
  await cb(602, 'ord:cancel:' + o.id);
  assert.equal((await one(env, 'SELECT status FROM bot_orders WHERE id = ?', o.id)).status, 'canceled');
});

test('bot order: generation failure → cron retry', async () => {
  const env = await makeEnv({ admin: OWNER });
  await text(env, OWNER, '/start');
  const o = await fillBrief(env, 603, '<b>Бар</b>');
  env.AI.orderFail = true;
  await cb(OWNER, 'ord:ok:' + o.id);
  assert.equal((await one(env, 'SELECT status FROM bot_orders WHERE id = ?', o.id)).status, 'paid');
  assert.match(lastSent(OWNER).params.text, /Не удалось собрать бота/);
  env.AI.orderFail = false;
  assert.equal(await retryStuck(env, await getSettings(env, true)), 1);
  assert.equal((await one(env, 'SELECT status FROM bot_orders WHERE id = ?', o.id)).status, 'ready');
  const b = await one(env, 'SELECT * FROM client_bots WHERE order_id = ?', o.id);
  assert.equal(JSON.parse(b.config).name, '<b>Бар</b>');
  await text(env, OWNER, '/start demo_' + b.slug);
  assert.ok(sentTo(OWNER).some((t) => t.includes('Демо бота «&lt;b&gt;Бар&lt;/b&gt;»')));
});

test('bot order paid with Telegram Stars', async () => {
  const env = await makeEnv({ admin: OWNER });
  await setSetting(env, 'payments_mode', 'live');
  await text(env, OWNER, '/start');
  const o = await fillBrief(env, 604);
  await cb(604, 'ord:stars:' + o.id);
  const inv = callsOf('createInvoiceLink').pop();
  assert.equal(inv.params.prices[0].amount, 1990);
  await sendUpdate(env, { pre_checkout_query: { id: 'pq', from: userFrom(604), currency: 'XTR', total_amount: 1990, invoice_payload: inv.params.payload } });
  assert.equal(callsOf('answerPreCheckoutQuery').pop().params.ok, true);
  await sendUpdate(env, { message: { message_id: 7, from: userFrom(604), chat: { id: 604, type: 'private' }, date: 0, successful_payment: { currency: 'XTR', total_amount: 1990, invoice_payload: inv.params.payload, telegram_payment_charge_id: 'ord_ch_1' } } });
  const done = await one(env, 'SELECT * FROM bot_orders WHERE id = ?', o.id);
  assert.equal(done.status, 'ready');
  assert.equal(done.pay_method, 'stars');
});
