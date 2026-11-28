// Пользователи, кредиты, подписки, платежи, рефералы, промокоды.
import { one, all, run, changes, now, today, monthStart, isAdmin } from './util.js';
import { tg, safeSend } from './telegram.js';

export const GRACE_SEC = 3 * 3600; // запас на продление Star-подписки
const DAY = 86400;

// ---------- users ----------
export async function ensureUser(env, s, from, startParam = '') {
  const t = now();
  let user = await one(env, 'SELECT * FROM users WHERE id = ?', from.id);
  if (user) {
    await run(
      env,
      'UPDATE users SET username = ?, first_name = ?, last_seen = ? WHERE id = ?',
      from.username || null,
      from.first_name || null,
      t,
      from.id
    );
    return { user: { ...user, last_seen: t }, isNew: false };
  }
  let source = null;
  let referrer = null;
  if (startParam.startsWith('s_')) source = startParam.slice(2, 40);
  if (startParam.startsWith('r_') && s.referral.enabled) {
    const rid = Number(startParam.slice(2));
    if (rid && rid !== from.id) {
      const inviter = await one(env, 'SELECT id, banned FROM users WHERE id = ?', rid);
      if (inviter && !inviter.banned) {
        referrer = rid;
        source = 'referral';
      }
    }
  }
  const bonus = s.welcome_bonus + (referrer ? s.referral.invitee_bonus : 0);
  await run(
    env,
    `INSERT OR IGNORE INTO users(id, username, first_name, lang, created_at, last_seen, source, referrer_id, bonus_credits, daily_date)
     VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    from.id,
    from.username || null,
    from.first_name || null,
    from.language_code || null,
    t,
    t,
    source,
    referrer,
    bonus,
    today()
  );
  user = await one(env, 'SELECT * FROM users WHERE id = ?', from.id);
  return { user, isNew: true };
}

export const getUser = (env, id) => one(env, 'SELECT * FROM users WHERE id = ?', id);

export function activePlan(user, t = now()) {
  if (user.plan && user.plan !== 'free' && user.plan_until + GRACE_SEC > t) return user.plan;
  return 'free';
}

export function balance(s, user) {
  const plan = activePlan(user);
  const d = today();
  const dailyUsed = user.daily_date === d ? user.daily_used : 0;
  const daily = plan === 'free' ? Math.max(0, s.free_daily_credits - dailyUsed) : 0;
  const sub = plan === 'free' ? 0 : user.sub_credits;
  return { plan, daily, sub, bonus: user.bonus_credits, total: daily + sub + user.bonus_credits };
}

// Атомарное списание: сначала дневной лимит, затем кредиты подписки, затем бонусные.
export async function spend(env, s, userId, amount) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const u = await getUser(env, userId);
    const b = balance(s, u);
    if (b.total < amount) return null;
    let need = amount;
    const takeDaily = Math.min(need, b.daily);
    need -= takeDaily;
    const takeSub = Math.min(need, b.sub);
    need -= takeSub;
    const takeBonus = Math.min(need, b.bonus);
    const d = today();
    const r = await run(
      env,
      `UPDATE users SET
         daily_used = CASE WHEN daily_date = ? THEN daily_used + ? ELSE ? END,
         daily_date = ?,
         sub_credits = sub_credits - ?,
         bonus_credits = bonus_credits - ?
       WHERE id = ? AND sub_credits >= ? AND bonus_credits >= ?
         AND (CASE WHEN daily_date = ? THEN daily_used ELSE 0 END) = ?`,
      d, takeDaily, takeDaily, d, takeSub, takeBonus, userId, takeSub, takeBonus, d,
      u.daily_date === d ? u.daily_used : 0
    );
    if (changes(r) === 1) return { daily: takeDaily, sub: takeSub, bonus: takeBonus, plan: b.plan };
  }
  return null;
}

export async function refundSpend(env, userId, take) {
  if (!take) return;
  await run(
    env,
    `UPDATE users SET daily_used = MAX(0, daily_used - ?), sub_credits = sub_credits + ?, bonus_credits = bonus_credits + ? WHERE id = ?`,
    take.daily, take.sub, take.bonus, userId
  );
}

export async function logUsage(env, userId, kind, model, credits, cost, ok, via) {
  await run(
    env,
    'INSERT INTO usage(user_id, kind, model, credits, cost_usd, ok, via, created_at) VALUES(?, ?, ?, ?, ?, ?, ?, ?)',
    userId, kind, model || null, credits, cost, ok ? 1 : 0, via, now()
  );
  if (ok && kind !== 'support_ai') {
    await run(env, 'UPDATE users SET total_requests = total_requests + 1 WHERE id = ?', userId);
  }
}

// Ограничение частоты: минимальный интервал + лимит в минуту.
export async function rateLimit(env, s, userId) {
  const ms = Date.now();
  const r = await run(
    env,
    'UPDATE users SET last_req_ms = ? WHERE id = ? AND last_req_ms < ?',
    ms, userId, ms - s.rate.min_interval_ms
  );
  if (changes(r) !== 1) return false;
  const c = await one(env, 'SELECT COUNT(*) AS n FROM usage WHERE user_id = ? AND created_at > ?', userId, now() - 60);
  return !c || c.n < s.rate.per_minute;
}

// ---------- referral ----------
export async function maybeRewardReferrer(env, s, userId) {
  if (!s.referral.enabled) return null;
  const u = await getUser(env, userId);
  if (!u || !u.referrer_id || u.ref_rewarded) return null;
  if (u.total_requests < s.referral.activation_requests) return null;
  const cnt = await one(
    env,
    'SELECT COUNT(*) AS n FROM ref_rewards WHERE inviter_id = ? AND created_at >= ?',
    u.referrer_id, monthStart()
  );
  const mark = await run(env, 'UPDATE users SET ref_rewarded = 1 WHERE id = ? AND ref_rewarded = 0', userId);
  if (changes(mark) !== 1) return null;
  if (cnt && cnt.n >= s.referral.monthly_cap) return null;
  const ins = await run(
    env,
    'INSERT OR IGNORE INTO ref_rewards(inviter_id, invitee_id, credits, created_at) VALUES(?, ?, ?, ?)',
    u.referrer_id, userId, s.referral.inviter_bonus, now()
  );
  if (changes(ins) !== 1) return null;
  await run(env, 'UPDATE users SET bonus_credits = bonus_credits + ? WHERE id = ?', s.referral.inviter_bonus, u.referrer_id);
  await safeSend(
    env,
    u.referrer_id,
    `🎁 Ваш друг начал пользоваться Pulsar AI — вам начислено <b>${s.referral.inviter_bonus}</b> бонусных кредитов. Спасибо!`
  );
  return u.referrer_id;
}

// ---------- promo ----------
export async function redeemPromo(env, s, userId, rawCode) {
  const code = String(rawCode || '').trim().toUpperCase();
  if (!/^[A-Z0-9_-]{3,32}$/.test(code)) return { ok: false, error: 'Неверный формат промокода' };
  const p = await one(env, 'SELECT * FROM promos WHERE code = ?', code);
  if (!p || !p.active) return { ok: false, error: 'Промокод не найден' };
  if (p.expires_at && p.expires_at < now()) return { ok: false, error: 'Срок действия промокода истёк' };
  if (p.used >= p.max_uses) return { ok: false, error: 'Промокод уже использован максимальное число раз' };
  const ins = await run(env, 'INSERT OR IGNORE INTO promo_uses(code, user_id, created_at) VALUES(?, ?, ?)', code, userId, now());
  if (changes(ins) !== 1) return { ok: false, error: 'Вы уже активировали этот промокод' };
  const upd = await run(env, 'UPDATE promos SET used = used + 1 WHERE code = ? AND used < max_uses', code);
  if (changes(upd) !== 1) {
    await run(env, 'DELETE FROM promo_uses WHERE code = ? AND user_id = ?', code, userId);
    return { ok: false, error: 'Промокод уже использован максимальное число раз' };
  }
  if (p.kind === 'credits') {
    await run(env, 'UPDATE users SET bonus_credits = bonus_credits + ? WHERE id = ?', p.credits, userId);
    return { ok: true, message: `Начислено ${p.credits} кредитов` };
  }
  const plan = s.plans[p.plan];
  if (!plan) return { ok: false, error: 'Тариф промокода недоступен' };
  const u = await getUser(env, userId);
  const cur = activePlan(u);
  if (cur !== 'free' && cur !== p.plan) {
    // Не понижаем действующий платный тариф — начисляем эквивалент кредитами.
    const credits = Math.round((plan.credits * p.days) / 30);
    await run(env, 'UPDATE users SET bonus_credits = bonus_credits + ? WHERE id = ?', credits, userId);
    return { ok: true, message: `У вас уже есть подписка — начислено ${credits} бонусных кредитов` };
  }
  const credits = Math.round((plan.credits * p.days) / 30);
  if (cur === p.plan) {
    await run(
      env,
      'UPDATE users SET plan_until = MAX(plan_until, ?) + ?, sub_credits = sub_credits + ?, expiry_notified = 0 WHERE id = ?',
      now(), p.days * DAY, credits, userId
    );
  } else {
    await run(
      env,
      'UPDATE users SET plan = ?, plan_until = ?, sub_credits = ?, sub_charge_id = NULL, sub_canceled = 0, expiry_notified = 0 WHERE id = ?',
      p.plan, now() + p.days * DAY, credits, userId
    );
  }
  return { ok: true, message: `Активирован тариф ${plan.title} на ${p.days} дн.` };
}

// ---------- products & invoices ----------
export function product(s, key) {
  if (key.startsWith('order_')) return { key, type: 'order', id: Number(key.slice(6)), title: 'Бот под ключ', stars: s.order.stars, credits: 0 };
  if (key.startsWith('plan_')) {
    const id = key.slice(5);
    const p = s.plans[id];
    if (p && p.enabled) return { key, type: 'plan', id, ...p };
  }
  if (key.startsWith('pack_')) {
    const id = key.slice(5);
    const p = s.packs[id];
    if (p && p.enabled) return { key, type: 'pack', id, ...p };
  }
  return null;
}

export function invoicePayload(productKey, userId) {
  return `v1|${productKey}|${userId}`;
}
export function parsePayload(payload) {
  const [v, key, uid] = String(payload || '').split('|');
  if (v !== 'v1' || !key || !uid) return null;
  return { key, userId: Number(uid) };
}

export async function createInvoice(env, s, userId, productKey) {
  const p = product(s, productKey);
  if (!p) throw new Error('Товар недоступен');
  const title = p.type === 'plan' ? `Pulsar AI ${p.title} — 30 дней` : `Pulsar AI — ${p.title}`;
  const description =
    p.type === 'plan'
      ? `${p.credits} кредитов на 30 дней, умная модель, генерация изображений и голос. Продление каждые 30 дней, отмена в любой момент.`
      : `${p.credits} кредитов для AI-чата, изображений и голоса. Не сгорают.`;
  const params = {
    title,
    description,
    payload: invoicePayload(productKey, userId),
    provider_token: '',
    currency: 'XTR',
    prices: [{ label: p.title, amount: p.stars }],
  };
  if (p.type === 'plan') params.subscription_period = 2592000;
  return tg(env, 'createInvoiceLink', params);
}

export async function validatePreCheckout(env, s, q) {
  const pl = parsePayload(q.invoice_payload);
  if (!pl) return 'Неизвестный заказ';
  if (pl.userId !== q.from.id) return 'Заказ оформлен на другой аккаунт';
  if (pl.key.startsWith('order_')) {
    const o = await one(env, "SELECT * FROM bot_orders WHERE id = ? AND user_id = ? AND status IN ('awaiting_payment','payment_claimed')", Number(pl.key.slice(6)), q.from.id);
    if (!o) return 'Заказ не найден или уже оплачен';
    if (q.currency !== 'XTR' || q.total_amount !== (o.stars || s.order.stars)) return 'Сумма заказа изменилась — оформите заново';
    return null;
  }
  const p = product(s, pl.key);
  if (!p) return 'Товар больше недоступен';
  if (q.currency !== 'XTR' || q.total_amount !== p.stars) return 'Цена изменилась — оформите заказ заново';
  const u = await getUser(env, q.from.id);
  if (!u || u.banned) return 'Аккаунт заблокирован';
  return null;
}

// Применение оплаты. Идемпотентно по telegram_payment_charge_id.
export async function applyPayment(env, s, userId, sp, isTest = false) {
  const pl = parsePayload(sp.invoice_payload);
  if (!pl) throw new Error('bad payload');
  const p = product(s, pl.key) || productFallback(s, pl.key);
  if (!p) throw new Error('unknown product ' + pl.key);
  const t = now();
  const ins = await run(
    env,
    `INSERT OR IGNORE INTO payments(user_id, charge_id, product, stars, is_recurring, is_first_recurring, sub_expiration, is_test, created_at)
     VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    userId, sp.telegram_payment_charge_id, pl.key, sp.total_amount,
    sp.is_recurring ? 1 : 0, sp.is_first_recurring ? 1 : 0, sp.subscription_expiration_date || null,
    isTest ? 1 : 0, t
  );
  if (changes(ins) !== 1) return { duplicate: true, product: p };

  const u = await getUser(env, userId);
  if (p.type === 'plan') {
    const until = sp.subscription_expiration_date || t + 30 * DAY;
    const cur = activePlan(u);
    // При смене тарифа остаток кредитов старого тарифа переносим в бонусные.
    const carry = cur !== 'free' && cur !== p.id ? u.sub_credits : 0;
    await run(
      env,
      `UPDATE users SET plan = ?, plan_until = ?, sub_credits = ?, bonus_credits = bonus_credits + ?,
         sub_canceled = 0, expiry_notified = 0, sub_charge_id = CASE WHEN ? THEN ? ELSE sub_charge_id END
       WHERE id = ?`,
      p.id, until, p.credits, carry, sp.is_recurring ? 1 : 0, sp.telegram_payment_charge_id, userId
    );
    // Если у пользователя была подписка на другой тариф — отменяем автопродление старой.
    if (!isTest && cur !== 'free' && cur !== p.id && u.sub_charge_id && u.sub_charge_id !== sp.telegram_payment_charge_id) {
      try {
        await tg(env, 'editUserStarSubscription', {
          user_id: userId,
          telegram_payment_charge_id: u.sub_charge_id,
          is_canceled: true,
        });
      } catch {}
    }
  } else if (p.type === 'pack') {
    await run(env, 'UPDATE users SET bonus_credits = bonus_credits + ? WHERE id = ?', p.credits, userId);
  }
  return { duplicate: false, product: p };
}

function productFallback(s, key) {
  // Продление подписки на тариф, который позже выключили, всё равно должно засчитаться.
  if (key.startsWith('plan_') && s.plans[key.slice(5)]) return { key, type: 'plan', id: key.slice(5), ...s.plans[key.slice(5)] };
  if (key.startsWith('pack_') && s.packs[key.slice(5)]) return { key, type: 'pack', id: key.slice(5), ...s.packs[key.slice(5)] };
  return null;
}

export async function refundPayment(env, s, chargeId, { callTelegram = true } = {}) {
  const pay = await one(env, 'SELECT * FROM payments WHERE charge_id = ?', chargeId);
  if (!pay) return { ok: false, error: 'Платёж не найден' };
  if (pay.status === 'refunded') return { ok: false, error: 'Уже возвращён' };
  if (callTelegram && !pay.is_test) {
    await tg(env, 'refundStarPayment', { user_id: pay.user_id, telegram_payment_charge_id: chargeId });
  }
  const upd = await run(
    env,
    "UPDATE payments SET status = 'refunded', refunded_at = ? WHERE charge_id = ? AND status = 'paid'",
    now(), chargeId
  );
  if (changes(upd) !== 1) return { ok: false, error: 'Уже возвращён' };
  const p = productFallback(s, pay.product);
  if (pay.product.startsWith('order_')) {
    await run(env, "UPDATE bot_orders SET status = 'canceled', updated_at = ? WHERE id = ?", now(), Number(pay.product.slice(6)));
  } else if (pay.product.startsWith('plan_')) {
    await run(
      env,
      "UPDATE users SET plan = 'free', plan_until = 0, sub_credits = 0, sub_canceled = 1 WHERE id = ? AND plan = ?",
      pay.user_id, pay.product.slice(5)
    );
  } else if (p) {
    await run(env, 'UPDATE users SET bonus_credits = MAX(0, bonus_credits - ?) WHERE id = ?', p.credits, pay.user_id);
  }
  return { ok: true, payment: pay };
}

export async function setSubscriptionCanceled(env, userId, canceled) {
  const u = await getUser(env, userId);
  if (!u || !u.sub_charge_id || activePlan(u) === 'free') return { ok: false, error: 'Нет активной подписки с автопродлением' };
  await tg(env, 'editUserStarSubscription', {
    user_id: userId,
    telegram_payment_charge_id: u.sub_charge_id,
    is_canceled: !!canceled,
  });
  await run(env, 'UPDATE users SET sub_canceled = ? WHERE id = ?', canceled ? 1 : 0, userId);
  return { ok: true };
}

// Тестовый режим: имитация успешной оплаты (только для администраторов, не считается выручкой).
export async function testPurchase(env, s, userId, productKey) {
  if (!isAdmin(s, userId)) throw new Error('Тестовая оплата доступна только администратору');
  const p = product(s, productKey);
  if (!p) throw new Error('Товар недоступен');
  const sp = {
    currency: 'XTR',
    total_amount: p.stars,
    invoice_payload: invoicePayload(productKey, userId),
    telegram_payment_charge_id: 'test_' + crypto.randomUUID(),
    is_recurring: p.type === 'plan',
    is_first_recurring: p.type === 'plan',
    subscription_expiration_date: p.type === 'plan' ? now() + 30 * DAY : undefined,
  };
  return applyPayment(env, s, userId, sp, true);
}

export async function expireSubscriptions(env) {
  const r = await run(
    env,
    "UPDATE users SET plan = 'free', sub_credits = 0 WHERE plan != 'free' AND plan_until + ? < ?",
    GRACE_SEC, now()
  );
  return changes(r);
}

export async function userPayments(env, userId) {
  return all(
    env,
    'SELECT product, stars, status, is_test, is_recurring, created_at, charge_id FROM payments WHERE user_id = ? ORDER BY id DESC LIMIT 30',
    userId
  );
}
