import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv, sendUpdate, text, lastSent, callsOf, tgCalls, userFrom, api, worker, ORIGIN, TOKEN } from './harness.mjs';
import { one, setSetting, mdToTelegramHtml, splitText, today } from '../src/util.js';
import { validateInitData, signInitData } from '../src/auth.js';
import { hourly } from '../src/cron.js';
import { getSettings } from '../src/util.js';

const ADMIN = 999;

const payUpdate = (uid, payload, amount, charge, extra = {}) => ({
  message: {
    message_id: 5,
    from: userFrom(uid),
    chat: { id: uid, type: 'private' },
    date: 0,
    successful_payment: { currency: 'XTR', total_amount: amount, invoice_payload: payload, telegram_payment_charge_id: charge, provider_payment_charge_id: '', ...extra },
  },
});

test('webhook rejects wrong secret', async () => {
  const env = await makeEnv();
  const res = await sendUpdate(env, { message: {} }, 'wrong');
  assert.equal(res.status, 403);
});

test('start, welcome bonus, chat spends daily credits', async () => {
  const env = await makeEnv();
  await text(env, 1, '/start');
  let u = await one(env, 'SELECT * FROM users WHERE id = 1');
  assert.equal(u.bonus_credits, 10);
  assert.match(lastSent(1).params.text, /Откройте приложение/);
  await text(env, 1, 'Привет, расскажи анекдот');
  const reply = lastSent(1);
  assert.match(reply.params.text, /Тестовый ответ <b>нейросети<\/b>/);
  assert.doesNotMatch(reply.params.text, /think/);
  u = await one(env, 'SELECT * FROM users WHERE id = 1');
  assert.equal(u.daily_used, 1);
  assert.equal(u.total_requests, 1);
  const msgs = await one(env, 'SELECT COUNT(*) AS n FROM messages WHERE user_id = 1');
  assert.equal(msgs.n, 2);
  const ds = await one(env, 'SELECT * FROM daily_stats WHERE day = ?', today());
  assert.ok(ds.cost_usd > 0 && ds.free_cost_usd > 0);
});

test('duplicate update_id is processed once', async () => {
  const env = await makeEnv();
  await text(env, 2, '/start');
  const upd = { update_id: 777777, message: { message_id: 1, from: userFrom(2), chat: { id: 2, type: 'private' }, date: 0, text: 'вопрос' } };
  const { webhookSecret } = await import('../src/auth.js');
  const sec = await webhookSecret(TOKEN);
  for (let i = 0; i < 2; i++) {
    await worker.fetch(new Request(ORIGIN + '/tg/webhook', { method: 'POST', headers: { 'x-telegram-bot-api-secret-token': sec }, body: JSON.stringify(upd) }), env);
  }
  const u = await one(env, 'SELECT total_requests FROM users WHERE id = 2');
  assert.equal(u.total_requests, 1);
});

test('credits run out → paywall message, AI failure refunds credits', async () => {
  const env = await makeEnv();
  await text(env, 3, '/start');
  await env.DB.prepare('UPDATE users SET bonus_credits = 0, daily_used = 15 WHERE id = 3').run();
  await text(env, 3, 'ещё вопрос');
  assert.match(lastSent(3).params.text, /Недостаточно кредитов/);
  await env.DB.prepare('UPDATE users SET daily_used = 0 WHERE id = 3').run();
  env.AI.fail = true;
  await text(env, 3, 'вопрос при падении AI');
  assert.match(lastSent(3).params.text, /Кредиты возвращены/);
  const u = await one(env, 'SELECT daily_used FROM users WHERE id = 3');
  assert.equal(u.daily_used, 0);
});

test('global budget blocks free users but not paid', async () => {
  const env = await makeEnv();
  await text(env, 4, '/start');
  await env.DB.prepare("INSERT INTO daily_stats(day, cost_usd, free_cost_usd, requests) VALUES(?, 0.07, 0.07, 1)").bind(today()).run();
  await text(env, 4, 'вопрос');
  assert.match(lastSent(4).params.text, /Бесплатная мощность на сегодня исчерпана/);
  await env.DB.prepare("UPDATE users SET plan='basic', plan_until=?, sub_credits=100 WHERE id = 4").bind(Math.floor(Date.now() / 1000) + 86400).run();
  await text(env, 4, 'вопрос платного');
  assert.match(lastSent(4).params.text, /Тестовый ответ/);
  await env.DB.prepare('UPDATE daily_stats SET cost_usd = 1 WHERE day = ?').bind(today()).run();
  await text(env, 4, 'ещё');
  assert.match(lastSent(4).params.text, /перегружен/);
});

test('rate limit', async () => {
  const env = await makeEnv();
  await setSetting(env, 'rate', { min_interval_ms: 60000, per_minute: 100 });
  await text(env, 5, '/start');
  await text(env, 5, 'один');
  await text(env, 5, 'два');
  assert.match(lastSent(5).params.text, /Слишком часто/);
});

test('referral: invitee bonus, inviter reward after activation, no self-ref', async () => {
  const env = await makeEnv();
  await text(env, 10, '/start');
  await text(env, 11, '/start r_10');
  let inv = await one(env, 'SELECT * FROM users WHERE id = 11');
  assert.equal(inv.referrer_id, 10);
  assert.equal(inv.bonus_credits, 30);
  for (let i = 0; i < 3; i++) await text(env, 11, 'вопрос ' + i);
  const r = await one(env, 'SELECT * FROM users WHERE id = 10');
  assert.equal(r.bonus_credits, 60);
  await text(env, 11, 'ещё вопрос');
  assert.equal((await one(env, 'SELECT bonus_credits FROM users WHERE id = 10')).bonus_credits, 60);
  await text(env, 12, '/start r_12');
  assert.equal((await one(env, 'SELECT referrer_id FROM users WHERE id = 12')).referrer_id, null);
  // существующий пользователь не может стать рефералом
  await text(env, 10, '/start r_11');
  assert.equal((await one(env, 'SELECT referrer_id FROM users WHERE id = 10')).referrer_id, null);
});

test('stars: pre-checkout validation, payment idempotency, renewal, refund', async () => {
  const env = await makeEnv({ admin: ADMIN });
  await setSetting(env, 'payments_mode', 'live');
  await text(env, 20, '/start');
  // покупка: получение ссылки на счёт
  await sendUpdate(env, { callback_query: { id: 'cb1', from: userFrom(20), message: { message_id: 1, chat: { id: 20, type: 'private' } }, data: 'buy:plan_basic' } });
  const inv = callsOf('createInvoiceLink').pop();
  assert.equal(inv.params.currency, 'XTR');
  assert.equal(inv.params.subscription_period, 2592000);
  assert.equal(inv.params.prices[0].amount, 129);
  const payload = inv.params.payload;

  const pcq = (amount, from = 20) => ({ pre_checkout_query: { id: 'pc' + amount + from, from: userFrom(from), currency: 'XTR', total_amount: amount, invoice_payload: payload } });
  await sendUpdate(env, pcq(1));
  assert.equal(callsOf('answerPreCheckoutQuery').pop().params.ok, false);
  await sendUpdate(env, pcq(129, 21));
  assert.equal(callsOf('answerPreCheckoutQuery').pop().params.ok, false);
  await sendUpdate(env, pcq(129));
  assert.equal(callsOf('answerPreCheckoutQuery').pop().params.ok, true);

  const exp = Math.floor(Date.now() / 1000) + 30 * 86400;
  await sendUpdate(env, payUpdate(20, payload, 129, 'ch_1', { is_recurring: true, is_first_recurring: true, subscription_expiration_date: exp }));
  await sendUpdate(env, payUpdate(20, payload, 129, 'ch_1', { is_recurring: true, is_first_recurring: true, subscription_expiration_date: exp }));
  let u = await one(env, 'SELECT * FROM users WHERE id = 20');
  assert.equal(u.plan, 'basic');
  assert.equal(u.plan_until, exp);
  assert.equal(u.sub_credits, 1200);
  assert.equal(u.sub_charge_id, 'ch_1');
  assert.equal((await one(env, 'SELECT COUNT(*) AS n FROM payments')).n, 1);
  assert.match(lastSent(ADMIN).params.text, /Новая оплата/);

  // тратим кредиты подписки, затем продление сбрасывает их до лимита тарифа
  await text(env, 20, 'вопрос');
  assert.equal((await one(env, 'SELECT sub_credits FROM users WHERE id = 20')).sub_credits, 1199);
  await sendUpdate(env, payUpdate(20, payload, 129, 'ch_2', { is_recurring: true, subscription_expiration_date: exp + 30 * 86400 }));
  u = await one(env, 'SELECT * FROM users WHERE id = 20');
  assert.equal(u.sub_credits, 1200);
  assert.equal(u.plan_until, exp + 30 * 86400);
  assert.match(lastSent(20).params.text, /продлена/);

  // возврат администратором
  await text(env, ADMIN, '/start');
  await text(env, ADMIN, '/refund ch_2');
  assert.equal(callsOf('refundStarPayment').pop().params.telegram_payment_charge_id, 'ch_2');
  u = await one(env, 'SELECT * FROM users WHERE id = 20');
  assert.equal(u.plan, 'free');
  assert.equal(u.sub_credits, 0);
  assert.equal((await one(env, "SELECT status FROM payments WHERE charge_id = 'ch_2'")).status, 'refunded');
  await text(env, ADMIN, '/refund ch_2');
  assert.match(lastSent(ADMIN).params.text, /Уже возвращён/);
});

test('pack purchase adds non-expiring credits; non-admin /refund ignored', async () => {
  const env = await makeEnv({ admin: ADMIN });
  await setSetting(env, 'payments_mode', 'live');
  await text(env, 30, '/start');
  await sendUpdate(env, payUpdate(30, 'v1|pack_p300|30', 49, 'pk_1'));
  assert.equal((await one(env, 'SELECT bonus_credits FROM users WHERE id = 30')).bonus_credits, 310);
  await text(env, 30, '/refund pk_1');
  assert.equal((await one(env, "SELECT status FROM payments WHERE charge_id = 'pk_1'")).status, 'paid');
});

test('test mode: only admin can simulate, not counted as revenue', async () => {
  const env = await makeEnv({ admin: ADMIN });
  await text(env, 40, '/start');
  await sendUpdate(env, { callback_query: { id: 'c', from: userFrom(40), message: { message_id: 1, chat: { id: 40, type: 'private' } }, data: 'buy:plan_pro' } });
  assert.match(lastSent(40).params.text, /Приём оплаты включается/);
  const r1 = await api(env, 40, 'invoice', { product: 'plan_pro' });
  assert.equal(r1.status, 400);
  await text(env, ADMIN, '/start');
  const r2 = await api(env, ADMIN, 'invoice', { product: 'plan_pro' });
  assert.equal(r2.data.test, true);
  const st = await api(env, ADMIN, 'admin/stats');
  assert.equal(st.data.revenue.stars_total, 0);
  assert.equal(st.data.revenue.test_payments, 1);
  assert.equal((await one(env, `SELECT plan FROM users WHERE id = ${ADMIN}`)).plan, 'pro');
});

test('promo codes: credits, plan, double use, limits', async () => {
  const env = await makeEnv({ admin: ADMIN });
  await text(env, ADMIN, '/start');
  let r = await api(env, ADMIN, 'admin/promos', { code: 'start50', kind: 'credits', credits: 50, max_uses: 2 });
  assert.equal(r.data.ok, true);
  r = await api(env, ADMIN, 'admin/promos', { code: 'PROWEEK', kind: 'plan', plan: 'pro', days: 7, max_uses: 10 });
  assert.equal(r.data.ok, true);
  await text(env, 50, '/start');
  await text(env, 50, '/promo START50');
  assert.match(lastSent(50).params.text, /Начислено 50/);
  await text(env, 50, '/promo start50');
  assert.match(lastSent(50).params.text, /уже активировали/);
  await text(env, 51, '/start');
  await text(env, 51, '/promo START50');
  await text(env, 52, '/start');
  await text(env, 52, '/promo START50');
  assert.match(lastSent(52).params.text, /максимальное число/);
  r = await api(env, 52, 'promo', { code: 'proweek' });
  assert.equal(r.data.ok, true);
  assert.equal(r.data.user.plan, 'pro');
  assert.equal(r.data.user.balance.sub, Math.round(3500 * 7 / 30));
  assert.equal(r.data.user.autorenew, false);
});

test('claim ownership via setup link', async () => {
  const env = await makeEnv();
  const res = await worker.fetch(new Request(ORIGIN + '/setup?key=wrong'), env);
  assert.match(await res.text(), /Неверный ключ/);
  const form = new FormData();
  form.append('action', 'token');
  form.append('token', TOKEN);
  const res2 = await worker.fetch(new Request(ORIGIN + '/setup?key=setupkey123', { method: 'POST', body: form }), env);
  const html = await res2.text();
  assert.match(html, /Готово/);
  assert.ok(callsOf('setWebhook').length > 0);
  assert.equal(callsOf('setChatMenuButton').pop().params.menu_button.web_app.url, ORIGIN + '/app/');
  const m = html.match(/start=claim_([a-f0-9]+)/);
  assert.ok(m, 'claim link present');
  await text(env, 60, '/start claim_bad');
  await text(env, 60, '/start claim_' + m[1]);
  assert.match(lastSent(60).params.text, /владельцем/);
  const s = await getSettings(env, true);
  assert.deepEqual(s.admins, [60]);
  // повторно ссылка не работает
  await text(env, 61, '/start claim_' + m[1]);
  assert.deepEqual((await getSettings(env, true)).admins, [60]);
});

test('mini app API auth, chat, dialogs, admin guard, settings validation', async () => {
  const env = await makeEnv({ admin: ADMIN });
  let r = await api(env, 70, 'me', null, { auth: 'tma bad' });
  assert.equal(r.status, 401);
  r = await api(env, 70, 'me');
  assert.equal(r.status, 200);
  assert.equal(r.data.user.plan, 'free');
  assert.equal(r.data.user.balance.total, 25);
  assert.equal(r.data.is_admin, false);
  r = await api(env, 70, 'chat', { text: 'Переведи hello', mode: 'translate' });
  assert.equal(r.status, 200);
  assert.ok(r.data.dialogId);
  assert.equal(r.data.mode, 'translate');
  const sys = env.AI.calls.at(-1).input.messages[0].content;
  assert.match(sys, /переводчик/);
  r = await api(env, 70, 'chat', { text: 'x', model: 'smart' });
  assert.match(r.data.error, /BASIC/);
  r = await api(env, 70, 'dialogs');
  assert.equal(r.data.dialogs.length, 1);
  const did = r.data.dialogs[0].id;
  r = await api(env, 70, `dialogs/${did}`);
  assert.equal(r.data.messages.length, 2);
  r = await api(env, 71, `dialogs/${did}`);
  assert.equal(r.status, 404);
  r = await api(env, 70, 'admin/stats');
  assert.equal(r.status, 403);
  r = await api(env, ADMIN, 'admin/stats');
  assert.equal(r.status, 200);
  assert.equal(r.data.users.total, 3);
  r = await api(env, ADMIN, 'admin/settings', { key: 'daily_budget_usd', value: -5 });
  assert.equal(r.status, 400);
  r = await api(env, ADMIN, 'admin/settings', { key: 'admins', value: [1] });
  assert.equal(r.status, 400);
  r = await api(env, ADMIN, 'admin/settings', { key: 'free_daily_credits', value: 30 });
  assert.equal(r.data.settings.free_daily_credits, 30);
  r = await api(env, 70, 'me');
  assert.equal(r.data.user.balance.daily, 29);
  r = await api(env, ADMIN, 'admin/settings', { key: 'services', value: { ...r.data.config.services, translate: false } });
  r = await api(env, 70, 'chat', { text: 'hi', mode: 'translate' });
  assert.match(r.data.error, /недоступен/);
  r = await api(env, 70, `dialogs/${did}`, null, { method: 'DELETE' });
  assert.equal(r.data.ok, true);
  r = await api(env, 70, 'data/delete', {});
  assert.equal(r.data.ok, true);
});

test('image generation: moderation block refunds, success returns image and sends to chat', async () => {
  const env = await makeEnv();
  let r = await api(env, 80, 'image', { prompt: 'обнаженная девушка' });
  assert.equal(r.status, 400);
  assert.match(r.data.error, /нарушает правила/);
  let u = await one(env, 'SELECT daily_used, bonus_credits FROM users WHERE id = 80');
  assert.equal(u.daily_used, 0);
  r = await api(env, 80, 'image', { prompt: 'уютная кофейня киберпанк' });
  assert.equal(r.status, 200);
  assert.match(r.data.image, /^data:image\/jpeg;base64,/);
  assert.equal(callsOf('sendPhoto').pop().params.chat_id, '80');
  u = await one(env, 'SELECT daily_used FROM users WHERE id = 80');
  assert.equal(u.daily_used, 4);
});

test('voice message transcription and follow-up', async () => {
  const env = await makeEnv();
  await text(env, 90, '/start');
  await sendUpdate(env, { message: { message_id: 3, from: userFrom(90), chat: { id: 90, type: 'private' }, date: 0, voice: { file_id: 'f1', duration: 75, file_size: 1000 } } });
  const m = lastSent(90);
  assert.match(m.params.text, /привет это голосовое/);
  const btn = m.params.reply_markup.inline_keyboard[0][1].callback_data;
  assert.equal((await one(env, 'SELECT daily_used FROM users WHERE id = 90')).daily_used, 4);
  await sendUpdate(env, { callback_query: { id: 'v', from: userFrom(90), message: { message_id: 3, chat: { id: 90, type: 'private' } }, data: btn } });
  assert.match(lastSent(90).params.text, /Тестовый ответ/);
  const tooLong = { message: { message_id: 4, from: userFrom(90), chat: { id: 90, type: 'private' }, date: 0, voice: { file_id: 'f2', duration: 600 } } };
  await sendUpdate(env, tooLong);
  assert.match(lastSent(90).params.text, /Слишком длинная/);
});

test('support: AI answer, human ticket, admin reply relay', async () => {
  const env = await makeEnv({ admin: ADMIN });
  await text(env, ADMIN, '/start');
  await text(env, 100, '/start');
  await text(env, 100, '🆘 Поддержка');
  await text(env, 100, 'как отменить подписку?');
  assert.match(lastSent(100).params.text, /🤖/);
  await sendUpdate(env, { callback_query: { id: 's', from: userFrom(100), message: { message_id: 1, chat: { id: 100, type: 'private' } }, data: 'sup:human' } });
  await text(env, 100, 'Помогите, не пришли кредиты');
  assert.match(lastSent(100).params.text, /Обращение #1 принято/);
  const fwd = lastSent(ADMIN);
  assert.match(fwd.params.text, /Обращение #1/);
  const t = await one(env, 'SELECT admin_msg_id FROM tickets WHERE id = 1');
  await sendUpdate(env, { message: { message_id: 9, from: userFrom(ADMIN), chat: { id: ADMIN, type: 'private' }, date: 0, text: 'Начислили, проверьте', reply_to_message: { message_id: t.admin_msg_id } } });
  assert.match(lastSent(100).params.text, /Ответ поддержки/);
  assert.equal((await one(env, 'SELECT status FROM tickets WHERE id = 1')).status, 'answered');
});

test('cron: expires subscriptions, campaign click tracking + source attribution', async () => {
  const env = await makeEnv({ admin: ADMIN });
  await text(env, 110, '/start');
  await env.DB.prepare("UPDATE users SET plan='pro', plan_until=?, sub_credits=50 WHERE id=110").bind(Math.floor(Date.now() / 1000) - 5 * 3600).run();
  const s = await getSettings(env, true);
  const rep = await hourly(env, s, { force: true });
  assert.equal(rep.expired, 1);
  assert.equal((await one(env, 'SELECT plan FROM users WHERE id = 110')).plan, 'free');

  await text(env, ADMIN, '/start');
  await api(env, ADMIN, 'admin/campaigns', { code: 'vk_ai', name: 'VK группа' });
  const res = await worker.fetch(new Request(ORIGIN + '/go/vk_ai'), env);
  assert.equal(res.status, 302);
  assert.equal(res.headers.get('location'), 'https://t.me/PulsarTestBot?start=s_vk_ai');
  await text(env, 111, '/start s_vk_ai');
  const st = await api(env, ADMIN, 'admin/stats');
  assert.equal(st.data.campaigns[0].clicks, 1);
  assert.ok(st.data.sources.find((x) => x.source === 'vk_ai' && x.users === 1));
});

test('autopost respects enable flag and daily limit', async () => {
  const env = await makeEnv({ admin: ADMIN });
  const { autopostTick } = await import('../src/admin.js');
  await env.DB.prepare("INSERT INTO posts(text, status, created_at) VALUES('Пост номер один для канала', 'approved', 0)").run();
  let s = await getSettings(env, true);
  assert.equal(await autopostTick(env, s), 'disabled');
  await setSetting(env, 'autopost', { enabled: true, channel: '@pulsar_channel', max_per_day: 1, hours_utc: [new Date().getUTCHours()] });
  s = await getSettings(env, true);
  assert.equal(await autopostTick(env, s), 'posted');
  assert.equal(callsOf('sendMessage').pop().params.chat_id, '@pulsar_channel');
  await env.DB.prepare("INSERT INTO posts(text, status, created_at) VALUES('Пост номер два для канала', 'approved', 0)").run();
  assert.equal(await autopostTick(env, s), 'limit');
});

test('helpers: markdown → telegram html, split, initData', async () => {
  assert.equal(mdToTelegramHtml('**a** <b> `x`'), '<b>a</b> &lt;b&gt; <code>x</code>');
  assert.equal(mdToTelegramHtml('```js\nlet a=1<2\n```'), '<pre>let a=1&lt;2</pre>');
  const parts = splitText('a'.repeat(9000), 3800);
  assert.equal(parts.length, 3);
  const d = await signInitData({ auth_date: String(Math.floor(Date.now() / 1000)), user: JSON.stringify({ id: 5 }) }, TOKEN);
  assert.equal((await validateInitData(d, TOKEN)).user.id, 5);
  assert.equal(await validateInitData(d.replace('id%22%3A5', 'id%22%3A6'), TOKEN), null);
  const old = await signInitData({ auth_date: '1000', user: JSON.stringify({ id: 5 }) }, TOKEN);
  assert.equal(await validateInitData(old, TOKEN), null);
});
