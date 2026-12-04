/** Scheduled housekeeping (Cloudflare Cron Trigger). Every task is idempotent and bounded. */
import type { Db } from '@parallel/database';
import { utcDay } from '@parallel/shared';
import type { Env } from '../env';
import { loadSettings } from '../lib/context';
import { json } from '../lib/game';
import { ensureBotWebhook } from '../lib/botsetup';
import { tg } from '../lib/telegram';
import { finalizeDueProjects } from './projects';
import { closeDuePeriods, finalizeChampionships } from './periods';
import { pruneChat } from './chat';

/** Notification kinds worth a Telegram message (others stay in-game only). */
const PUSH_KINDS: Record<string, { setting: string; en: (p: Record<string, unknown>) => string; ru: (p: Record<string, unknown>) => string }> = {
  construction_complete: { setting: 'construction', en: () => '🏗 Your construction is complete!', ru: () => '🏗 Стройка завершена!' },
  expansion_complete: { setting: 'construction', en: () => '🗺 A new district has opened!', ru: () => '🗺 Открылся новый район!' },
  production_done: { setting: 'production', en: () => '🏭 Production batch is ready to collect.', ru: () => '🏭 Партия продукции готова.' },
  trade_offer: { setting: 'trades', en: (p) => `🤝 New trade offer from ${String(p.from ?? 'a player')}.`, ru: (p) => `🤝 Новое предложение обмена от ${String(p.from ?? 'игрока')}.` },
  market_sold: { setting: 'trades', en: (p) => `💰 Sold ${String(p.qty)} × ${String(p.itemId)}.`, ru: (p) => `💰 Продано: ${String(p.qty)} × ${String(p.itemId)}.` },
  org_invite: { setting: 'organizations', en: (p) => `🏢 Invitation to join ${String(p.org)}.`, ru: (p) => `🏢 Приглашение в ${String(p.org)}.` },
  period_result: { setting: 'rewards', en: (p) => `🏆 Month closed: you placed #${String(p.rank)} (${String(p.category)}).`, ru: (p) => `🏆 Месяц закрыт: ты на месте #${String(p.rank)} (${String(p.category)}).` },
  championship_result: { setting: 'rewards', en: (p) => `🥇 Championship result: #${String(p.rank)}.`, ru: (p) => `🥇 Итог чемпионата: место #${String(p.rank)}.` },
};

export async function notifyProductionDone(db: Db, now: number) {
  // Batches that finished but were not announced yet (column `notified`).
  await db.batch([
    db.prepare(
      `INSERT INTO notifications (user_id, kind, payload, created_at)
       SELECT b.owner_id, 'production_done', json_object('buildingId', pb.building_id, 'recipe', pb.recipe_id), ? FROM production_batches pb JOIN buildings b ON b.id = pb.building_id
       WHERE pb.status = 'running' AND pb.complete_at <= ? AND pb.notified = 0 AND b.owner_type = 'user' LIMIT 200`,
    ).bind(now, now),
    db.prepare("UPDATE production_batches SET notified = 1 WHERE status = 'running' AND complete_at <= ? AND notified = 0").bind(now),
  ]);
}

export async function deliverTelegram(env: Env, db: Db, now: number, max = 25) {
  const rows = await db
    .prepare(
      `SELECT n.id, n.user_id, n.kind, n.payload, u.telegram_id, u.language_code, s.data AS settings FROM notifications n
       JOIN users u ON u.id = n.user_id AND u.status = 'active' LEFT JOIN player_settings s ON s.user_id = n.user_id
       WHERE n.telegram_sent = 0 AND n.read_at IS NULL AND n.created_at > ? AND n.kind IN (${Object.keys(PUSH_KINDS).map(() => '?').join(',')})
       ORDER BY n.id LIMIT ?`,
    )
    .bind(now - 6 * 3600_000, ...Object.keys(PUSH_KINDS), max)
    .all<{ id: number; user_id: number; kind: string; payload: string; telegram_id: string; language_code: string | null; settings: string | null }>();
  const sent: number[] = [];
  for (const r of rows.results) {
    sent.push(r.id);
    const def = PUSH_KINDS[r.kind]!;
    const st = json<{ notifications?: Record<string, boolean>; language?: string }>(r.settings, {});
    if (st.notifications && st.notifications[def.setting] === false) continue;
    const ru = (st.language ?? r.language_code ?? '').startsWith('ru');
    await tg(env, 'sendMessage', { chat_id: Number(r.telegram_id), text: (ru ? def.ru : def.en)(json(r.payload, {})), disable_notification: false });
  }
  if (sent.length) await db.prepare(`UPDATE notifications SET telegram_sent = 1 WHERE id IN (${sent.map(() => '?').join(',')})`).bind(...sent).run();
  // Mark old/unsupported kinds as handled so the scan stays small.
  await db.prepare('UPDATE notifications SET telegram_sent = 1 WHERE telegram_sent = 0 AND created_at <= ?').bind(now - 6 * 3600_000).run();
  return sent.length;
}

export async function runCron(env: Env, now: number) {
  const db = env.DB;
  const s = await loadSettings(db, now);
  const out: Record<string, unknown> = {};
  out.projects = await finalizeDueProjects(db, now, 5, s.cfg);
  out.periods = await closeDuePeriods(db, now);
  out.championships = await finalizeChampionships(db, now, s.flags.real_prizes);
  await notifyProductionDone(db, now);
  out.bot = await ensureBotWebhook(env).then((r) => (typeof r === 'string' ? r : r.ok ? 'configured' : 'failed'));
  if (s.flags.bot_notifications && env.BOT_TOKEN) out.telegram = await deliverTelegram(env, db, now);
  // Housekeeping: expire old market listings back to sellers is lazy (on cancel); prune old notifications.
  await db.prepare('DELETE FROM notifications WHERE created_at < ? AND read_at IS NOT NULL').bind(now - 60 * 86400_000).run();
  // Private chat messages are kept 30 days (not those under an open report).
  out.chatPruned = await pruneChat(db, now);
  await db.prepare('INSERT INTO usage_daily (day, metric, value) VALUES (?, ?, 1) ON CONFLICT (day, metric) DO UPDATE SET value = value + 1').bind(utcDay(now), 'cron_runs').run();
  return out;
}
