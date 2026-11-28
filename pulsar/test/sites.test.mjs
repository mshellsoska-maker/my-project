import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv, sendUpdate, text, lastSent, callsOf, tgCalls, userFrom, api, worker, ORIGIN } from './harness.mjs';
import { one, setSetting, getSettings } from '../src/util.js';
import { retryStuck, parseContacts } from '../src/sites.js';

const OWNER = 999;
const C = 501;
const cb = (uid, data) => sendUpdate(env_, { callback_query: { id: 'cb' + Math.random(), from: userFrom(uid), message: { message_id: 1, chat: { id: uid, type: 'private' } }, data } });
let env_;

async function fillBrief(env, uid, name = 'Студия «Ноготок»') {
  env_ = env;
  await text(env, uid, '/start');
  await text(env, uid, '🌐 Сайт под ключ');
  assert.match(lastSent(uid).params.text, /1\/7/);
  await text(env, uid, name);
  await text(env, uid, 'Делаем маникюр и педикюр для занятых девушек');
  await text(env, uid, 'Казань');
  await text(env, uid, 'Маникюр с покрытием — 1500 ₽\nПедикюр — от 2000 ₽');
  await text(env, uid, 'Тел: +7 (900) 123-45-67, WhatsApp, Telegram @nogotok_kzn, ул. Баумана 1, 10:00–21:00');
  assert.match(lastSent(uid).params.text, /гамму/);
  await text(env, uid, 'синий');
  assert.match(lastSent(uid).params.text, /кнопкой/);
  await cb(uid, 'site:style:violet');
  await cb(uid, 'site:skip');
  assert.match(lastSent(uid).params.text, /Проверьте бриф/);
  await cb(uid, 'site:confirm');
  return one(env, 'SELECT * FROM site_orders WHERE user_id = ? ORDER BY id DESC', uid);
}

test('site order: brief → card payment claim → owner confirms → site generated → delivered', async () => {
  const env = await makeEnv({ admin: OWNER });
  await text(env, OWNER, '/start');
  const s0 = await getSettings(env, true);
  const r = await api(env, OWNER, 'admin/settings', { key: 'site', value: { ...s0.site, pay_instructions: 'СБП: +7 900 000-00-00, Т-Банк, Иван И.' } });
  assert.equal(r.data.ok, true);

  const o = await fillBrief(env, C);
  assert.equal(o.status, 'awaiting_payment');
  assert.equal(o.price_rub, 1490);
  const pay = lastSent(C);
  assert.match(pay.params.text, /СБП: \+7 900 000-00-00/);
  assert.match(pay.params.text, new RegExp(`Заказ ${o.id}`));
  assert.equal(pay.params.reply_markup.inline_keyboard[0][0].callback_data, 'site:paid:' + o.id);
  assert.match(lastSent(OWNER).params.text, /Новый заказ сайта/);

  await cb(C, 'site:paid:' + o.id);
  assert.match(lastSent(C).params.text, /в течение пары часов/);
  const claim = lastSent(OWNER);
  assert.match(claim.params.text, /Клиент сообщил об оплате/);
  assert.match(claim.params.text, /@user501/);
  assert.equal(claim.params.reply_markup.inline_keyboard[0][0].callback_data, 'site:ok:' + o.id);

  // клиент не может подтвердить оплату сам
  await cb(C, 'site:ok:' + o.id);
  assert.equal((await one(env, 'SELECT status FROM site_orders WHERE id = ?', o.id)).status, 'payment_claimed');

  await cb(OWNER, 'site:ok:' + o.id);
  const done = await one(env, 'SELECT * FROM site_orders WHERE id = ?', o.id);
  assert.equal(done.status, 'ready');
  assert.ok(done.slug.startsWith('studiya-nogotok-'));
  assert.equal(done.pay_method, 'card');
  const clientMsgs = tgCalls.filter((c) => c.method === 'sendMessage' && String(c.params.chat_id) === String(C)).map((c) => c.params.text);
  assert.ok(clientMsgs.some((t) => /Оплата по заказу №\d+ подтверждена/.test(t) && /пары часов/.test(t)));
  const ready = tgCalls.filter((c) => c.method === 'sendMessage' && String(c.params.chat_id) === String(OWNER)).pop();
  assert.match(ready.params.text, /Сайт по заказу №\d+ готов/);
  assert.match(ready.params.text, /@user501/);
  assert.match(ready.params.text, new RegExp(`/s/${done.slug}`));
  assert.equal(callsOf('sendDocument').pop().params.chat_id, String(OWNER));
  // повторное подтверждение не запускает вторую обработку
  await cb(OWNER, 'site:ok:' + o.id);
  assert.match(lastSent(OWNER).params.text, /статус уже/);

  // сайт открывается
  const res = await worker.fetch(new Request(ORIGIN + '/s/' + done.slug), env);
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.match(html, /Студия «Ноготок»/);
  assert.match(html, /Маникюр, который держится 4 недели/);
  assert.match(html, /1500 ₽/);
  assert.match(html, /tel:\+79001234567/);
  assert.match(html, /t\.me\/nogotok_kzn/);
  assert.match(html, /wa\.me\/79001234567/);
  assert.match(html, /data:image\/jpeg;base64/);
  assert.equal((await worker.fetch(new Request(ORIGIN + '/s/nope-123'), env)).status, 404);

  // ответ владельца Reply → клиенту
  await sendUpdate(env, { message: { message_id: 50, from: userFrom(OWNER), chat: { id: OWNER, type: 'private' }, date: 0, text: 'Здравствуйте! Сайт готов, посмотрите', reply_to_message: { message_id: ready.result_id ?? (await one(env, "SELECT msg_id FROM admin_links WHERE kind='site' AND ref_id = ? ORDER BY rowid DESC", o.id)).msg_id } } });
  assert.match(lastSent(C).params.text, /Сайт готов, посмотрите/);

  await cb(OWNER, 'site:send:' + o.id);
  assert.match(lastSent(C).params.text, /Ваш сайт готов/);
  assert.equal((await one(env, 'SELECT status FROM site_orders WHERE id = ?', o.id)).status, 'sent');

  const st = await api(env, OWNER, 'admin/stats');
  assert.equal(st.data.sites.rub_total, 1490);
  assert.equal(st.data.sites.paid, 1);

  await text(env, C, '/orders');
  assert.match(lastSent(C).params.text, /сайт передан/);
});

test('site order: owner rejects claim, client can cancel, no instructions → no card button', async () => {
  const env = await makeEnv({ admin: OWNER });
  await text(env, OWNER, '/start');
  const o = await fillBrief(env, 502);
  assert.match(lastSent(502).params.text, /Приём оплаты настраивается/);
  assert.equal(lastSent(502).params.reply_markup.inline_keyboard[0][0].callback_data, 'site:cancel:' + o.id);
  await cb(502, 'site:paid:' + o.id);
  await cb(OWNER, 'site:no:' + o.id);
  assert.match(lastSent(502).params.text, /не видим оплату/);
  await cb(502, 'site:cancel:' + o.id);
  assert.equal((await one(env, 'SELECT status FROM site_orders WHERE id = ?', o.id)).status, 'canceled');
});

test('site generation failure → retry by cron; escaping of user input', async () => {
  const env = await makeEnv({ admin: OWNER });
  await text(env, OWNER, '/start');
  const o = await fillBrief(env, 503, '<script>alert(1)</script> Бар');
  env.AI.siteFail = true;
  await cb(OWNER, 'site:ok:' + o.id);
  assert.equal((await one(env, 'SELECT status FROM site_orders WHERE id = ?', o.id)).status, 'paid');
  assert.match(lastSent(OWNER).params.text, /Не удалось собрать сайт/);
  env.AI.siteFail = false;
  const s = await getSettings(env, true);
  assert.equal(await retryStuck(env, s), 1);
  const done = await one(env, 'SELECT * FROM site_orders WHERE id = ?', o.id);
  assert.equal(done.status, 'ready');
  assert.doesNotMatch(done.html, /<script>alert/);
  assert.match(done.html, /&lt;script&gt;/);
});

test('site order paid with Telegram Stars', async () => {
  const env = await makeEnv({ admin: OWNER });
  await setSetting(env, 'payments_mode', 'live');
  await text(env, OWNER, '/start');
  const o = await fillBrief(env, 504);
  await cb(504, 'site:stars:' + o.id);
  const inv = callsOf('createInvoiceLink').pop();
  assert.equal(inv.params.prices[0].amount, 990);
  await sendUpdate(env, { pre_checkout_query: { id: 'pq', from: userFrom(504), currency: 'XTR', total_amount: 990, invoice_payload: inv.params.payload } });
  assert.equal(callsOf('answerPreCheckoutQuery').pop().params.ok, true);
  await sendUpdate(env, { pre_checkout_query: { id: 'pq2', from: userFrom(505), currency: 'XTR', total_amount: 990, invoice_payload: inv.params.payload } });
  assert.equal(callsOf('answerPreCheckoutQuery').pop().params.ok, false);
  await sendUpdate(env, { message: { message_id: 7, from: userFrom(504), chat: { id: 504, type: 'private' }, date: 0, successful_payment: { currency: 'XTR', total_amount: 990, invoice_payload: inv.params.payload, telegram_payment_charge_id: 'site_ch_1' } } });
  const done = await one(env, 'SELECT * FROM site_orders WHERE id = ?', o.id);
  assert.equal(done.status, 'ready');
  assert.equal(done.pay_method, 'stars');
  assert.equal((await one(env, "SELECT stars FROM payments WHERE charge_id = 'site_ch_1'")).stars, 990);
});

test('contacts parser', () => {
  assert.deepEqual(parseContacts('8 900 111 22 33 ватсап'), { phone: '+79001112233', phoneText: '8 900 111 22 33', whatsapp: '79001112233' });
  assert.equal(parseContacts('пишите t.me/my_shop').telegram, 'my_shop');
});
