// Админ-панель: статистика, настройки, пользователи, промокоды, кампании, автопостинг.
import { one, all, run, changes, now, today, json, setSetting, getSettings, escapeHtml, logError } from './util.js';
import { GRACE_SEC, refundPayment } from './billing.js';
import { tg, send, safeSend, sendDocumentText } from './telegram.js';
import * as ai from './ai.js';
import { SEED_POSTS } from './seed_posts.js';

const DAY = 86400;

export async function computeStats(env, s) {
  const t = now();
  const d30 = t - 30 * DAY;
  const d7 = t - 7 * DAY;
  const dayStart = Math.floor(Date.UTC(...(() => { const x = new Date(); return [x.getUTCFullYear(), x.getUTCMonth(), x.getUTCDate()]; })()) / 1000);
  const q = (sql, ...a) => one(env, sql, ...a);

  const users = await q(
    `SELECT COUNT(*) AS total,
       SUM(CASE WHEN created_at >= ? THEN 1 ELSE 0 END) AS new_today,
       SUM(CASE WHEN created_at >= ? THEN 1 ELSE 0 END) AS new_7d,
       SUM(CASE WHEN last_seen >= ? THEN 1 ELSE 0 END) AS active_today,
       SUM(CASE WHEN last_seen >= ? THEN 1 ELSE 0 END) AS active_7d,
       SUM(CASE WHEN plan != 'free' AND plan_until + ? > ? THEN 1 ELSE 0 END) AS paid_active
     FROM users`,
    dayStart, d7, t - DAY, d7, GRACE_SEC, t
  );
  const rev = await q(
    `SELECT COALESCE(SUM(CASE WHEN status='paid' THEN stars END),0) AS stars_total,
       COALESCE(SUM(CASE WHEN status='paid' AND created_at >= ? THEN stars END),0) AS stars_today,
       COALESCE(SUM(CASE WHEN status='paid' AND created_at >= ? THEN stars END),0) AS stars_30d,
       COALESCE(SUM(CASE WHEN status='refunded' THEN stars END),0) AS stars_refunded,
       COUNT(CASE WHEN status='paid' THEN 1 END) AS payments,
       COUNT(DISTINCT CASE WHEN status='paid' THEN user_id END) AS payers
     FROM payments WHERE is_test = 0`,
    dayStart, d30
  );
  const tests = await q('SELECT COUNT(*) AS n FROM payments WHERE is_test = 1');
  const cost = await q(
    'SELECT COALESCE(SUM(cost_usd),0) AS c30, COALESCE(SUM(requests),0) AS r30 FROM daily_stats WHERE day >= ?',
    new Date(d30 * 1000).toISOString().slice(0, 10)
  );
  const costToday = await q('SELECT COALESCE(cost_usd,0) AS c, COALESCE(free_cost_usd,0) AS f, COALESCE(requests,0) AS r FROM daily_stats WHERE day = ?', today());
  const kinds = await all(
    env,
    'SELECT kind, COUNT(*) AS n, SUM(ok) AS ok FROM usage WHERE created_at >= ? GROUP BY kind ORDER BY n DESC',
    d30
  );
  const products = await all(
    env,
    "SELECT product, COUNT(*) AS n, SUM(stars) AS stars FROM payments WHERE is_test = 0 AND status = 'paid' GROUP BY product ORDER BY stars DESC"
  );
  const sources = await all(
    env,
    `SELECT COALESCE(u.source, 'direct') AS source, COUNT(*) AS users,
       SUM(CASE WHEN u.total_requests > 0 THEN 1 ELSE 0 END) AS activated,
       COUNT(DISTINCT p.user_id) AS payers, COALESCE(SUM(p.stars),0) AS stars
     FROM users u LEFT JOIN payments p ON p.user_id = u.id AND p.is_test = 0 AND p.status = 'paid'
     GROUP BY COALESCE(u.source, 'direct') ORDER BY users DESC LIMIT 30`
  );
  const campaigns = await all(env, 'SELECT code, name, clicks FROM campaigns ORDER BY created_at DESC LIMIT 50');
  const errors24 = await q('SELECT COUNT(*) AS n FROM errors WHERE created_at >= ?', t - DAY);
  const tickets = await q("SELECT COUNT(*) AS n FROM tickets WHERE status = 'open'");
  const orders = await q(
    `SELECT COUNT(*) AS orders,
       SUM(CASE WHEN status IN ('awaiting_payment','payment_claimed') THEN 1 ELSE 0 END) AS awaiting,
       SUM(CASE WHEN status = 'payment_claimed' THEN 1 ELSE 0 END) AS to_check,
       SUM(CASE WHEN paid_at IS NOT NULL AND status != 'canceled' THEN 1 ELSE 0 END) AS paid,
       COALESCE(SUM(CASE WHEN paid_at IS NOT NULL AND status != 'canceled' AND pay_method = 'card' THEN price_rub END),0) AS rub_total,
       COALESCE(SUM(CASE WHEN paid_at >= ? AND status != 'canceled' AND pay_method = 'card' THEN price_rub END),0) AS rub_30d
     FROM bot_orders`,
    d30
  );

  const usdStar = s.usd_per_star;
  const revenue30Usd = rev.stars_30d * usdStar;
  const server = s.server_cost_usd_month;
  return {
    users,
    revenue: { ...rev, usd_30d: revenue30Usd, usd_total: rev.stars_total * usdStar, test_payments: tests.n },
    costs: {
      api_today_usd: costToday ? costToday.c : 0,
      api_today_free_usd: costToday ? costToday.f : 0,
      api_30d_usd: cost.c30,
      server_month_usd: server,
      budget_today_usd: s.daily_budget_usd,
    },
    profit_30d_usd: revenue30Usd - cost.c30 - server,
    requests: { today: costToday ? costToday.r : 0, d30: cost.r30, by_kind: kinds },
    conversion: users.total ? rev.payers / users.total : 0,
    products,
    sources,
    campaigns,
    orders,
    client_bots: await q("SELECT COUNT(*) AS total, SUM(CASE WHEN status = 'live' THEN 1 ELSE 0 END) AS live FROM client_bots"),
    errors_24h: errors24.n,
    open_tickets: tickets.n,
    payments_mode: s.payments_mode,
  };
}

export async function adminSummaryText(env, s) {
  const st = await computeStats(env, s);
  const u = st.users;
  const r = st.revenue;
  return (
    `<b>📊 Pulsar AI — сводка</b>\n\n` +
    `👥 Пользователи: ${u.total} (новых сегодня: ${u.new_today || 0}, за 7 дн.: ${u.new_7d || 0})\n` +
    `🟢 Активны сегодня: ${u.active_today || 0} · за 7 дн.: ${u.active_7d || 0}\n` +
    `💎 Платных подписок: ${u.paid_active || 0}\n` +
    `💰 Выручка: сегодня ${r.stars_today} ⭐ · 30 дн. ${r.stars_30d} ⭐ (≈$${r.usd_30d.toFixed(2)}) · всего ${r.stars_total} ⭐\n` +
    `↩️ Возвраты: ${r.stars_refunded} ⭐ · 🧪 тестовых платежей: ${r.test_payments}\n` +
    `🤖 Расходы AI: сегодня $${st.costs.api_today_usd.toFixed(4)} из $${st.costs.budget_today_usd} · 30 дн. $${st.costs.api_30d_usd.toFixed(3)}\n` +
    `📈 Прибыль 30 дн. (оценка): $${st.profit_30d_usd.toFixed(2)}\n` +
    `🔁 Запросов сегодня: ${st.requests.today} · Конверсия в оплату: ${(st.conversion * 100).toFixed(1)}%\n` +
    `⚠️ Ошибок за 24ч: ${st.errors_24h} · 📩 Открытых обращений: ${st.open_tickets}\n` +
    `🤖 Боты под ключ: заказов ${st.orders.orders || 0}, оплачено ${st.orders.paid || 0}, ждут проверки оплаты: ${st.orders.to_check || 0}, выручка переводами ${st.orders.rub_total} ₽, запущено ботов: ${st.client_bots.live || 0}\n` +
    `💳 Режим оплаты Stars: <b>${s.payments_mode === 'live' ? 'боевой' : 'тестовый'}</b>${s.order.pay_instructions ? '' : '\n⚠️ Не указаны реквизиты для оплаты заказов — Админ-панель → Заказы'}`
  );
}

// ---------- валидация настроек ----------
const num = (v, min, max) => typeof v === 'number' && isFinite(v) && v >= min && v <= max;
const EDITABLE = {
  payments_mode: (v) => v === 'test' || v === 'live',
  daily_budget_usd: (v) => num(v, 0, 1000),
  free_share: (v) => num(v, 0, 1),
  free_daily_credits: (v) => num(v, 0, 1000),
  welcome_bonus: (v) => num(v, 0, 10000),
  usd_per_star: (v) => num(v, 0, 1),
  server_cost_usd_month: (v) => num(v, 0, 10000),
  support_ai_daily: (v) => num(v, 0, 1000),
  credit_costs: (v) => v && ['fast', 'smart', 'image', 'voice_min'].every((k) => num(v[k], 0, 1000)),
  rate: (v) => v && num(v.min_interval_ms, 0, 60000) && num(v.per_minute, 1, 1000),
  referral: (v) =>
    v && typeof v.enabled === 'boolean' && num(v.inviter_bonus, 0, 10000) && num(v.invitee_bonus, 0, 10000) &&
    num(v.monthly_cap, 0, 10000) && num(v.activation_requests, 0, 1000),
  plans: (v) =>
    v && Object.values(v).every((p) => p && typeof p.title === 'string' && num(p.stars, 1, 10000) && num(p.credits, 0, 1e6) && typeof p.enabled === 'boolean'),
  packs: (v) =>
    v && Object.values(v).every((p) => p && typeof p.title === 'string' && num(p.stars, 1, 10000) && num(p.credits, 1, 1e6) && typeof p.enabled === 'boolean'),
  services: (v) => v && Object.values(v).every((x) => typeof x === 'boolean'),
  autopost: (v) =>
    v && typeof v.enabled === 'boolean' && typeof v.channel === 'string' && num(v.max_per_day, 0, 10) &&
    Array.isArray(v.hours_utc) && v.hours_utc.every((h) => num(h, 0, 23)),
  order: (v) =>
    v && typeof v.enabled === 'boolean' && num(v.price_rub, 1, 1e6) && num(v.stars, 1, 10000) && typeof v.stars_enabled === 'boolean' &&
    typeof v.card_enabled === 'boolean' && typeof v.pay_instructions === 'string' && v.pay_instructions.length <= 500 &&
    typeof v.eta_text === 'string' && v.eta_text.length >= 3 && v.eta_text.length <= 60 && num(v.ai_daily_per_bot, 0, 10000),
  models: (v) => v && ['fast', 'smart', 'image', 'stt'].every((k) => v[k] && typeof v[k].id === 'string' && v[k].id.startsWith('@cf/')),
};

export function editableSettings(s) {
  const out = {};
  for (const k of Object.keys(EDITABLE)) out[k] = s[k];
  return out;
}

// ---------- автопостинг ----------
export async function generatePost(env, s, topic) {
  const sys =
    `Ты — SMM-копирайтер сервиса Pulsar AI (Telegram-бот с нейросетями: AI-чат, генерация изображений, расшифровка голосовых, переводчик, копирайтер, контент-план, бизнес-помощник, помощник программиста; бесплатно ${s.free_daily_credits} кредитов в сутки; оплата звёздами Telegram). ` +
    'Напиши короткий пост для Telegram-канала (до 600 символов) на русском: цепляющий первый абзац, польза, конкретный пример запроса, призыв попробовать. Без выдуманных отзывов, цифр и скидок. Без хэштегов-спама (максимум 2). /no_think';
  const r = await ai.chat(env, s, 'fast', [{ role: 'system', content: sys }, { role: 'user', content: `Тема: ${String(topic || 'польза AI-помощника в повседневных задачах').slice(0, 300)}` }], 600);
  await ai.addCost(env, r.cost, true);
  const ins = await run(env, "INSERT INTO posts(text, status, origin, created_at) VALUES(?, 'draft', 'ai', ?)", r.text, now());
  return { id: ins.meta.last_row_id, text: r.text };
}

export async function publishPost(env, s, post) {
  const ch = s.autopost.channel;
  if (!ch) throw new Error('Канал для автопостинга не указан');
  const url = s.bot_username ? `https://t.me/${s.bot_username}?start=s_channel` : null;
  const m = await tg(env, 'sendMessage', {
    chat_id: ch,
    text: post.text,
    link_preview_options: { is_disabled: true },
    ...(url ? { reply_markup: { inline_keyboard: [[{ text: '⚡ Попробовать бесплатно', url }]] } } : {}),
  });
  await run(env, "UPDATE posts SET status = 'posted', posted_at = ?, channel_msg_id = ? WHERE id = ?", now(), m.message_id, post.id);
  return m;
}

export async function autopostTick(env, s) {
  const a = s.autopost;
  if (!a.enabled || !a.channel) return 'disabled';
  const hour = new Date().getUTCHours();
  if (!a.hours_utc.includes(hour)) return 'not-hour';
  const dayStart = Math.floor(new Date(today() + 'T00:00:00Z').getTime() / 1000);
  const c = await one(env, "SELECT COUNT(*) AS n FROM posts WHERE status = 'posted' AND posted_at >= ?", dayStart);
  if (c.n >= a.max_per_day) return 'limit';
  const hourStart = now() - (now() % 3600);
  const recent = await one(env, "SELECT COUNT(*) AS n FROM posts WHERE status = 'posted' AND posted_at >= ?", hourStart);
  if (recent.n > 0) return 'already';
  const post = await one(env, "SELECT * FROM posts WHERE status = 'approved' ORDER BY id ASC LIMIT 1");
  if (!post) return 'empty';
  await publishPost(env, s, post);
  return 'posted';
}

// ---------- резервная копия ----------
export async function sendBackup(env, s) {
  const tables = ['users', 'payments', 'promos', 'promo_uses', 'ref_rewards', 'campaigns', 'posts', 'tickets', 'daily_stats', 'settings'];
  const dump = { created_at: new Date().toISOString(), tables: {} };
  for (const tbl of tables) dump.tables[tbl] = await all(env, `SELECT * FROM ${tbl} LIMIT 20000`);
  const body = JSON.stringify(dump);
  for (const id of s.admins || []) {
    try {
      await sendDocumentText(env, id, `pulsar-backup-${today()}.json`, body, '🗄 Ежедневная резервная копия базы Pulsar AI (без переписки пользователей).');
    } catch (e) {
      await logError(env, 'backup', e);
    }
  }
  return body.length;
}

// ---------- HTTP API ----------
export async function adminApi(env, s, req, path) {
  const { method, body } = req;
  const url = new URL(req.url);

  if (path === 'stats') return json(await computeStats(env, s));

  if (path === 'settings') {
    if (method === 'GET') return json({ settings: editableSettings(s) });
    const { key, value } = body;
    if (!EDITABLE[key]) return json({ error: 'Эту настройку нельзя менять' }, 400);
    if (!EDITABLE[key](value)) return json({ error: 'Неверное значение' }, 400);
    await setSetting(env, key, value);
    const fresh = await getSettings(env, true);
    return json({ ok: true, settings: editableSettings(fresh) });
  }

  if (path === 'users') {
    const qtext = (url.searchParams.get('q') || '').trim();
    const rows = qtext
      ? await all(
          env,
          'SELECT id, username, first_name, plan, plan_until, sub_credits, bonus_credits, total_requests, source, banned, created_at, last_seen FROM users WHERE id = ? OR username LIKE ? OR first_name LIKE ? ORDER BY last_seen DESC LIMIT 50',
          Number(qtext) || 0, `%${qtext.replace(/^@/, '')}%`, `%${qtext}%`
        )
      : await all(env, 'SELECT id, username, first_name, plan, plan_until, sub_credits, bonus_credits, total_requests, source, banned, created_at, last_seen FROM users ORDER BY last_seen DESC LIMIT 50');
    return json({ users: rows });
  }
  let m;
  if ((m = path.match(/^users\/(\d+)$/)) && method === 'POST') {
    const id = Number(m[1]);
    if (typeof body.grant === 'number' && body.grant !== 0) {
      await run(env, 'UPDATE users SET bonus_credits = MAX(0, bonus_credits + ?) WHERE id = ?', Math.round(body.grant), id);
    }
    if (typeof body.banned === 'boolean') await run(env, 'UPDATE users SET banned = ? WHERE id = ?', body.banned ? 1 : 0, id);
    return json({ ok: true, user: await one(env, 'SELECT id, bonus_credits, banned FROM users WHERE id = ?', id) });
  }

  if (path === 'promos') {
    if (method === 'GET') return json({ promos: await all(env, 'SELECT * FROM promos ORDER BY created_at DESC LIMIT 100') });
    const code = String(body.code || '').trim().toUpperCase();
    if (!/^[A-Z0-9_-]{3,32}$/.test(code)) return json({ error: 'Код: 3–32 символа A-Z, 0-9, _ -' }, 400);
    const kind = body.kind === 'plan' ? 'plan' : 'credits';
    if (kind === 'plan' && !s.plans[body.plan]) return json({ error: 'Неизвестный тариф' }, 400);
    const r = await run(
      env,
      'INSERT OR IGNORE INTO promos(code, kind, credits, plan, days, max_uses, expires_at, created_at) VALUES(?, ?, ?, ?, ?, ?, ?, ?)',
      code, kind, Math.max(0, Number(body.credits) || 0), kind === 'plan' ? body.plan : null,
      Math.max(0, Math.min(365, Number(body.days) || 0)), Math.max(1, Number(body.max_uses) || 1),
      body.expires_days ? now() + Number(body.expires_days) * DAY : 0, now()
    );
    if (!changes(r)) return json({ error: 'Такой код уже есть' }, 400);
    return json({ ok: true });
  }
  if ((m = path.match(/^promos\/([A-Z0-9_-]+)\/toggle$/)) && method === 'POST') {
    await run(env, 'UPDATE promos SET active = 1 - active WHERE code = ?', m[1]);
    return json({ ok: true });
  }

  if (path === 'campaigns') {
    if (method === 'GET') return json({ campaigns: (await computeStats(env, s)).sources, list: await all(env, 'SELECT * FROM campaigns ORDER BY created_at DESC') });
    const code = String(body.code || '').trim().toLowerCase();
    if (!/^[a-z0-9_]{2,30}$/.test(code)) return json({ error: 'Код: 2–30 символов a-z, 0-9, _' }, 400);
    await run(env, 'INSERT OR IGNORE INTO campaigns(code, name, created_at) VALUES(?, ?, ?)', code, String(body.name || code).slice(0, 80), now());
    return json({ ok: true });
  }

  if (path === 'posts') {
    if (method === 'GET') return json({ posts: await all(env, 'SELECT * FROM posts ORDER BY id DESC LIMIT 100') });
    const text = String(body.text || '').trim();
    if (text.length < 10 || text.length > 4000) return json({ error: 'Текст 10–4000 символов' }, 400);
    await run(env, "INSERT INTO posts(text, status, origin, created_at) VALUES(?, 'draft', 'manual', ?)", text, now());
    return json({ ok: true });
  }
  if (path === 'posts/generate' && method === 'POST') {
    try {
      return json({ ok: true, post: await generatePost(env, s, body.topic) });
    } catch (e) {
      return json({ error: 'Не удалось сгенерировать: ' + e.message }, 500);
    }
  }
  if (path === 'posts/seed' && method === 'POST') {
    let n = 0;
    for (const text of SEED_POSTS) {
      const ex = await one(env, 'SELECT id FROM posts WHERE text = ?', text);
      if (!ex) {
        await run(env, "INSERT INTO posts(text, status, origin, created_at) VALUES(?, 'draft', 'plan', ?)", text, now());
        n++;
      }
    }
    return json({ ok: true, added: n });
  }
  if ((m = path.match(/^posts\/(\d+)$/)) && method === 'POST') {
    const id = Number(m[1]);
    if (body.action === 'publish') {
      const post = await one(env, 'SELECT * FROM posts WHERE id = ?', id);
      if (!post) return json({ error: 'Пост не найден' }, 404);
      try {
        await publishPost(env, s, post);
        return json({ ok: true });
      } catch (e) {
        return json({ error: 'Не удалось опубликовать: ' + e.message + '. Добавьте бота администратором канала.' }, 400);
      }
    }
    if (!['approved', 'rejected', 'draft'].includes(body.status)) return json({ error: 'Неверный статус' }, 400);
    if (typeof body.text === 'string' && body.text.trim().length >= 10) {
      await run(env, 'UPDATE posts SET text = ? WHERE id = ? AND status != ?', body.text.trim().slice(0, 4000), id, 'posted');
    }
    await run(env, "UPDATE posts SET status = ? WHERE id = ? AND status != 'posted'", body.status, id);
    return json({ ok: true });
  }

  if (path === 'payments') {
    return json({ payments: await all(env, 'SELECT * FROM payments ORDER BY id DESC LIMIT 100') });
  }
  if (path === 'refund' && method === 'POST') {
    try {
      const r = await refundPayment(env, s, String(body.charge_id || ''));
      if (!r.ok) return json({ error: r.error }, 400);
      await safeSend(env, r.payment.user_id, '↩️ Возврат по вашему платежу выполнен, звёзды вернутся на баланс Telegram.');
      return json({ ok: true });
    } catch (e) {
      return json({ error: 'Ошибка возврата: ' + e.message }, 500);
    }
  }

  if (path === 'tickets') {
    return json({ tickets: await all(env, 'SELECT t.*, u.username, u.first_name FROM tickets t LEFT JOIN users u ON u.id = t.user_id ORDER BY t.id DESC LIMIT 100') });
  }
  if ((m = path.match(/^tickets\/(\d+)\/reply$/)) && method === 'POST') {
    const t = await one(env, 'SELECT * FROM tickets WHERE id = ?', Number(m[1]));
    const text = String(body.text || '').trim();
    if (!t || !text) return json({ error: 'Нет обращения или текста' }, 400);
    await send(env, t.user_id, `💬 <b>Ответ поддержки</b> на обращение #${t.id}:\n\n${escapeHtml(text)}`);
    await run(env, "UPDATE tickets SET status = 'answered', answer = ?, answered_at = ? WHERE id = ?", text, now(), t.id);
    return json({ ok: true });
  }

  if (path === 'orders') {
    return json({
      orders: await all(
        env,
        `SELECT o.id, o.user_id, o.username, o.first_name, o.brief, o.price_rub, o.stars, o.pay_method, o.status, o.gen_attempts, o.created_at, o.paid_at,
           b.id AS bot_id, b.slug, b.status AS bot_status, b.bot_username,
           (SELECT COUNT(*) FROM client_requests r WHERE r.bot_id = b.id AND r.is_demo = 0) AS requests
         FROM bot_orders o LEFT JOIN client_bots b ON b.id = o.bot_id ORDER BY o.id DESC LIMIT 100`
      ),
    });
  }
  if ((m = path.match(/^orders\/(\d+)$/)) && method === 'POST') {
    const ORD = await import('./orders.js');
    const id = Number(m[1]);
    let ok = false;
    if (body.action === 'confirm') ok = await ORD.confirmPayment(env, s, id, 'card');
    else if (body.action === 'reject') ok = await ORD.rejectClaim(env, s, id);
    else if (body.action === 'send') ok = await ORD.sendToClient(env, s, id);
    else if (body.action === 'regen') ok = await ORD.regenerate(env, s, id);
    else if (body.action === 'cancel') {
      ok = changes(await run(env, "UPDATE bot_orders SET status = 'canceled', updated_at = ? WHERE id = ? AND status IN ('awaiting_payment','payment_claimed')", now(), id)) === 1;
    } else if (body.action === 'disable_bot') {
      const o = await one(env, 'SELECT bot_id FROM bot_orders WHERE id = ?', id);
      const CBm = await import('./clientbot.js');
      ok = !!(o && o.bot_id && (await CBm.disableClientBot(env, o.bot_id)));
    }
    return ok ? json({ ok: true }) : json({ error: 'Действие недоступно для текущего статуса заказа' }, 400);
  }

  if (path === 'errors') return json({ errors: await all(env, 'SELECT * FROM errors ORDER BY id DESC LIMIT 50') });

  if (path === 'backup' && method === 'POST') {
    const size = await sendBackup(env, s);
    return json({ ok: true, size });
  }

  return json({ error: 'not found' }, 404);
}
