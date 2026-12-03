/** Telegram bot webhook: commands, Stars payment updates, admin login codes. */
import { Hono } from 'hono';
import { periodFor, seasonFor } from '@parallel/shared';
import type { AppEnv, Env } from '../env';
import { randomToken, safeEqual, sha256Hex } from '../lib/auth';
import { escapeHtml, miniAppLink, tg } from '../lib/telegram';
import { fulfilPayment, type SuccessfulPayment } from '../services/payments';
import type { Db } from '@parallel/database';

export const bot = new Hono<AppEnv>();

interface TgUser {
  id: number;
  first_name?: string;
  language_code?: string;
}
interface Update {
  update_id: number;
  message?: { message_id: number; chat: { id: number; type: string }; from?: TgUser; text?: string; successful_payment?: SuccessfulPayment };
  pre_checkout_query?: { id: string; from: TgUser; currency: string; total_amount: number; invoice_payload: string };
}

const T = {
  en: {
    start: 'Welcome to <b>PARALLEL</b> — your second world.\nBuild, work, trade and grow a living city with other players.',
    play: '▶️ Play',
    help: 'Commands:\n/play — open the game\n/profile — your character\n/ranking — monthly leaders\n/season — current season\n/settings — notifications & language (in game)\n/paysupport — purchases & refunds',
    noChar: 'You have no character yet — open the game to create one.',
    pay: 'Purchases are made with Telegram Stars for virtual goods only. If something went wrong with a purchase, describe the problem in a reply to this message, include the order time — refunds are handled within 3 days. Purchases never affect fair rankings: F2P and Supporters boards are separate.',
    settings: 'Settings live in the game: Menu → Settings.',
  },
  ru: {
    start: 'Добро пожаловать в <b>PARALLEL</b> — твой второй мир.\nСтрой, работай, торгуй и развивай живой город вместе с другими игроками.',
    play: '▶️ Играть',
    help: 'Команды:\n/play — открыть игру\n/profile — твой персонаж\n/ranking — лидеры месяца\n/season — текущий сезон\n/settings — уведомления и язык (в игре)\n/paysupport — покупки и возвраты',
    noChar: 'У тебя ещё нет персонажа — открой игру, чтобы создать его.',
    pay: 'Покупки совершаются за Telegram Stars и дают только виртуальные товары. Если с покупкой что-то не так — опиши проблему ответом на это сообщение и укажи время заказа, возвраты рассматриваются в течение 3 дней. Покупки не влияют на честные рейтинги: таблицы F2P и Supporters раздельные.',
    settings: 'Настройки находятся в игре: Меню → Настройки.',
  },
};

const lang = (u?: TgUser) => (u?.language_code?.startsWith('ru') ? 'ru' : 'en') as 'en' | 'ru';

function playButton(env: Env, l: 'en' | 'ru', param?: string) {
  if (env.WEBAPP_URL && !env.MINIAPP_SHORT_NAME) {
    const url = new URL(env.WEBAPP_URL);
    if (param) url.searchParams.set('tgWebAppStartParam', param);
    return { inline_keyboard: [[{ text: T[l].play, web_app: { url: url.toString() } }]] };
  }
  return { inline_keyboard: [[{ text: T[l].play, url: miniAppLink(env, param) }]] };
}

const reply = (env: Env, chatId: number, text: string, extra: Record<string, unknown> = {}) =>
  tg(env, 'sendMessage', { chat_id: chatId, text, parse_mode: 'HTML', link_preview_options: { is_disabled: true }, ...extra });

async function userByTg(db: Db, tgId: number) {
  return db
    .prepare('SELECT u.id, u.status, p.name, p.public_id, p.level, p.city_id FROM users u LEFT JOIN player_profiles p ON p.user_id = u.id WHERE u.telegram_id = ?')
    .bind(String(tgId))
    .first<{ id: number; status: string; name: string | null; public_id: string | null; level: number | null }>();
}

const START_PARAM = /^[a-zA-Z0-9_-]{1,64}$/;

async function handleCommand(env: Env, db: Db, now: number, msg: NonNullable<Update['message']>) {
  const from = msg.from;
  if (!from || !msg.text || msg.chat.type !== 'private') return;
  const l = lang(from);
  const [cmdRaw, ...args] = msg.text.trim().split(/\s+/);
  const cmd = (cmdRaw ?? '').split('@')[0]!.toLowerCase();
  const chat = msg.chat.id;
  switch (cmd) {
    case '/start': {
      const param = args[0] && START_PARAM.test(args[0]) ? args[0] : undefined;
      await reply(env, chat, T[l].start, { reply_markup: playButton(env, l, param) });
      return;
    }
    case '/play':
      await reply(env, chat, '🌆', { reply_markup: playButton(env, l) });
      return;
    case '/help':
      await reply(env, chat, T[l].help);
      return;
    case '/settings':
      await reply(env, chat, T[l].settings, { reply_markup: playButton(env, l, 'settings') });
      return;
    case '/paysupport':
      await reply(env, chat, T[l].pay);
      return;
    case '/profile': {
      const u = await userByTg(db, from.id);
      if (!u?.name) {
        await reply(env, chat, T[l].noChar, { reply_markup: playButton(env, l) });
        return;
      }
      const bal = await db.prepare("SELECT balance FROM wallets WHERE owner_type = 'user' AND owner_id = ? AND kind = 'main'").bind(u.id).first<{ balance: number }>();
      await reply(env, chat, `<b>${escapeHtml(u.name)}</b> · Lv ${u.level}\nID: <code>${u.public_id}</code>\n💰 ${bal?.balance ?? 0} PC`, { reply_markup: playButton(env, l, `player_${u.public_id}`) });
      return;
    }
    case '/ranking': {
      const p = periodFor(now);
      const rows = await db
        .prepare("SELECT p.name, s.points FROM ranking_scores s JOIN player_profiles p ON p.user_id = s.subject_id WHERE s.period_id = ? AND s.category = 'global' AND s.subject_type = 'user' ORDER BY s.points DESC, s.updated_at LIMIT 10")
        .bind(p.id)
        .all<{ name: string; points: number }>();
      const lines = rows.results.map((r, i) => `${i + 1}. ${escapeHtml(r.name)} — ${r.points}`);
      await reply(env, chat, `🏆 <b>${p.id}</b>\n${lines.join('\n') || '—'}`, { reply_markup: playButton(env, l, 'ranking') });
      return;
    }
    case '/season': {
      const s = seasonFor(now);
      const days = Math.max(0, Math.ceil((s.endsAt - now) / 86400_000));
      await reply(env, chat, `🌟 <b>${s.id}</b> · ${s.slug.replace(/-/g, ' ')}\n${l === 'ru' ? 'Осталось дней' : 'Days left'}: ${days}`, { reply_markup: playButton(env, l, 'season') });
      return;
    }
    case '/admin': {
      const u = await userByTg(db, from.id);
      if (!u) return;
      const role = await db.prepare('SELECT role FROM admin_roles WHERE user_id = ?').bind(u.id).first<{ role: string }>();
      if (!role) return; // silent for non-admins
      const code = randomToken(24);
      await db.prepare('INSERT INTO admin_login_codes (code_hash, user_id, expires_at) VALUES (?, ?, ?)').bind(await sha256Hex(code), u.id, now + 10 * 60_000).run();
      await reply(env, chat, `Admin login code (10 min, single use):\n<code>${code}</code>`);
      return;
    }
    default:
      if (cmd.startsWith('/')) await reply(env, chat, T[l].help);
  }
}

bot.post('/webhook', async (c) => {
  const secret = c.req.header('x-telegram-bot-api-secret-token') ?? '';
  if (!c.env.WEBHOOK_SECRET || !safeEqual(secret, c.env.WEBHOOK_SECRET)) return c.json({ ok: false }, 401);
  let upd: Update;
  try {
    upd = await c.req.json<Update>();
  } catch {
    return c.json({ ok: true });
  }
  const db = c.var.db;
  const now = c.var.now;
  if (upd.pre_checkout_query) {
    const q = upd.pre_checkout_query;
    const order = await db
      .prepare("SELECT o.status, o.price_stars, u.telegram_id FROM shop_orders o JOIN users u ON u.id = o.user_id WHERE o.id = ?")
      .bind(q.invoice_payload)
      .first<{ status: string; price_stars: number; telegram_id: string }>();
    const ok = c.var.flags.monetization && !!order && order.status === 'created' && order.telegram_id === String(q.from.id) && q.currency === 'XTR' && q.total_amount === order.price_stars;
    await tg(c.env, 'answerPreCheckoutQuery', ok ? { pre_checkout_query_id: q.id, ok: true } : { pre_checkout_query_id: q.id, ok: false, error_message: 'This order is no longer valid. Please try again from the game.' });
    return c.json({ ok: true });
  }
  if (upd.message?.successful_payment && upd.message.from) {
    // Always record; fulfilment is idempotent. Telegram has already charged the user, so we never reject silently:
    // mismatches are logged in payment_events for manual refund handling.
    await fulfilPayment(db, now, upd.update_id, upd.message.from.id, upd.message.successful_payment);
    return c.json({ ok: true });
  }
  if (upd.message) await handleCommand(c.env, db, now, upd.message);
  return c.json({ ok: true });
});
