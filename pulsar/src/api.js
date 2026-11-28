// REST API для Telegram Mini App. Каждый запрос подписан initData Telegram.
import { one, all, run, json, isAdmin, botToken, logError } from './util.js';
import { MODES, BRAND } from './config.js';
import { validateInitData } from './auth.js';
import * as B from './billing.js';
import { doChat, doImage, doSupportAi, createTicket, userView, UserError } from './services.js';
import { adminApi } from './admin.js';
import { TERMS, PRIVACY } from './bot.js';
import { sendPhotoBytes, safeSend } from './telegram.js';
import { base64ToBytes, escapeHtml } from './util.js';

function publicConfig(s) {
  return {
    brand: BRAND,
    bot_username: s.bot_username || '',
    payments_mode: s.payments_mode,
    free_daily_credits: s.free_daily_credits,
    credit_costs: s.credit_costs,
    limits: s.max_input_chars,
    plans: Object.entries(s.plans).filter(([, p]) => p.enabled).map(([id, p]) => ({ id, key: 'plan_' + id, ...p })),
    packs: Object.entries(s.packs).filter(([, p]) => p.enabled).map(([id, p]) => ({ id, key: 'pack_' + id, ...p })),
    services: s.services,
    modes: Object.fromEntries(
      Object.entries(MODES)
        .filter(([, m]) => s.services[m.service] !== false)
        .map(([k, m]) => [k, { title: m.title, icon: m.icon, hint: m.hint }])
    ),
    referral: s.referral,
    order: { enabled: s.order.enabled, price_rub: s.order.price_rub, eta_text: s.order.eta_text },
  };
}

export async function handleApi(env, s, req, path) {
  const auth = req.headers.get('authorization') || '';
  const initData = auth.startsWith('tma ') ? auth.slice(4) : '';
  const token = await botToken(env);
  const v = await validateInitData(initData, token);
  if (!v) return json({ error: 'unauthorized' }, 401);
  const tgUser = v.user;

  const { user } = await B.ensureUser(env, s, tgUser, v.startParam);
  if (user.banned) return json({ error: 'Доступ ограничен' }, 403);
  const method = req.method;
  const body = method === 'POST' ? await req.json().catch(() => ({})) : {};

  try {
    if (path.startsWith('admin/')) {
      if (!isAdmin(s, user.id)) return json({ error: 'forbidden' }, 403);
      return await adminApi(env, s, { method, body, url: req.url }, path.slice(6));
    }

    if (path === 'me') {
      const u = await B.getUser(env, user.id);
      const inv = await one(env, 'SELECT COUNT(*) AS n FROM users WHERE referrer_id = ?', u.id);
      const rew = await one(env, 'SELECT COUNT(*) AS n, COALESCE(SUM(credits),0) AS c FROM ref_rewards WHERE inviter_id = ?', u.id);
      return json({
        user: userView(s, u),
        is_admin: isAdmin(s, u.id),
        config: publicConfig(s),
        referral: {
          link: s.bot_username ? `https://t.me/${s.bot_username}?start=r_${u.id}` : '',
          invited: inv.n,
          rewarded: rew.n,
          credits: rew.c,
        },
      });
    }

    if (path === 'legal') return json({ terms: TERMS, privacy: PRIVACY });

    if (path === 'dialogs' && method === 'GET') {
      return json({
        dialogs: await all(env, 'SELECT id, title, mode, updated_at FROM dialogs WHERE user_id = ? ORDER BY updated_at DESC LIMIT 50', user.id),
      });
    }
    let m;
    if ((m = path.match(/^dialogs\/(\d+)$/))) {
      const id = Number(m[1]);
      const d = await one(env, 'SELECT * FROM dialogs WHERE id = ? AND user_id = ?', id, user.id);
      if (!d) return json({ error: 'Диалог не найден' }, 404);
      if (method === 'DELETE' || body.action === 'delete') {
        await run(env, 'DELETE FROM messages WHERE dialog_id = ?', id);
        await run(env, 'DELETE FROM dialogs WHERE id = ?', id);
        await run(env, 'UPDATE users SET bot_dialog_id = NULL WHERE id = ? AND bot_dialog_id = ?', user.id, id);
        return json({ ok: true });
      }
      const msgs = await all(env, 'SELECT id, role, content, created_at FROM messages WHERE dialog_id = ? ORDER BY id DESC LIMIT 100', id);
      return json({ dialog: d, messages: msgs.reverse() });
    }

    if (path === 'chat' && method === 'POST') {
      const r = await doChat(env, s, user.id, {
        dialogId: Number(body.dialog_id) || null,
        text: body.text,
        modelKey: body.model === 'smart' ? 'smart' : 'fast',
        mode: body.mode,
        via: 'app',
      });
      const u = await B.getUser(env, user.id);
      return json({ ...r, balance: B.balance(s, u) });
    }

    if (path === 'image' && method === 'POST') {
      const r = await doImage(env, s, user.id, { prompt: body.prompt, via: 'app' });
      const u = await B.getUser(env, user.id);
      if (body.send_to_chat !== false) {
        try {
          await sendPhotoBytes(env, user.id, base64ToBytes(r.b64), `🎨 ${String(body.prompt).slice(0, 200)}\n${BRAND.name}`);
        } catch (e) {
          await logError(env, 'image->chat', e);
        }
      }
      return json({ image: 'data:image/jpeg;base64,' + r.b64, credits: r.credits, balance: B.balance(s, u) });
    }

    if (path === 'invoice' && method === 'POST') {
      const key = String(body.product || '');
      const p = B.product(s, key);
      if (!p) return json({ error: 'Товар недоступен' }, 400);
      if (s.payments_mode !== 'live') {
        if (isAdmin(s, user.id)) {
          const r = await B.testPurchase(env, s, user.id, key);
          return json({ test: true, duplicate: r.duplicate });
        }
        return json({ error: 'Приём оплаты скоро откроется. Пока пользуйтесь бесплатными кредитами.' }, 400);
      }
      const link = await B.createInvoice(env, s, user.id, key);
      return json({ link });
    }

    if (path === 'subscription' && method === 'POST') {
      const r = await B.setSubscriptionCanceled(env, user.id, body.action === 'cancel');
      if (!r.ok) return json({ error: r.error }, 400);
      return json({ ok: true, user: userView(s, await B.getUser(env, user.id)) });
    }

    if (path === 'promo' && method === 'POST') {
      const r = await B.redeemPromo(env, s, user.id, body.code);
      if (!r.ok) return json({ error: r.error }, 400);
      return json({ ok: true, message: r.message, user: userView(s, await B.getUser(env, user.id)) });
    }

    if (path === 'history' && method === 'GET') {
      return json({
        usage: await all(env, 'SELECT kind, credits, ok, via, created_at FROM usage WHERE user_id = ? ORDER BY id DESC LIMIT 50', user.id),
        payments: (await B.userPayments(env, user.id)).map(({ charge_id, ...p }) => p),
      });
    }

    if (path === 'settings' && method === 'POST') {
      if (typeof body.notify === 'boolean') await run(env, 'UPDATE users SET notify = ? WHERE id = ?', body.notify ? 1 : 0, user.id);
      if (body.model === 'fast' || body.model === 'smart') {
        if (body.model === 'smart' && B.activePlan(user) === 'free') return json({ error: 'Умная модель доступна на тарифах BASIC и выше' }, 400);
        await run(env, 'UPDATE users SET model = ? WHERE id = ?', body.model, user.id);
      }
      return json({ ok: true, user: userView(s, await B.getUser(env, user.id)) });
    }

    if (path === 'support/ask' && method === 'POST') {
      return json(await doSupportAi(env, s, user.id, body.question));
    }
    if (path === 'support/ticket' && method === 'POST') {
      const id = await createTicket(env, s, user.id, body.text);
      const who = `${escapeHtml(user.first_name || '')}${user.username ? ' @' + escapeHtml(user.username) : ''} (id ${user.id})`;
      for (const adminId of s.admins || []) {
        const msg = await safeSend(env, adminId, `📩 <b>Обращение #${id}</b> (из приложения)\nОт: ${who}\n\n${escapeHtml(String(body.text).slice(0, 3000))}\n\n<i>Ответьте на это сообщение (Reply) — ответ уйдёт пользователю.</i>`);
        if (msg) await run(env, 'UPDATE tickets SET admin_msg_id = ? WHERE id = ?', msg.message_id, id);
      }
      await safeSend(env, user.id, `✅ Обращение #${id} принято. Ответ придёт в этот чат.`);
      return json({ ok: true, id });
    }

    if (path === 'data/delete' && method === 'POST') {
      // Удаление переписки пользователя по его запросу (минимизация данных)
      await run(env, 'DELETE FROM messages WHERE user_id = ?', user.id);
      await run(env, 'DELETE FROM dialogs WHERE user_id = ?', user.id);
      await run(env, 'DELETE FROM transcripts WHERE user_id = ?', user.id);
      await run(env, 'UPDATE users SET bot_dialog_id = NULL WHERE id = ?', user.id);
      return json({ ok: true });
    }

    return json({ error: 'not found' }, 404);
  } catch (e) {
    if (e instanceof UserError) return json({ error: e.message, code: e.code }, 400);
    await logError(env, 'api ' + path, e);
    return json({ error: 'Внутренняя ошибка. Попробуйте ещё раз.' }, 500);
  }
}
