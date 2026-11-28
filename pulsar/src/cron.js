// Плановые задачи (Cloudflare Cron Trigger, раз в час).
import { one, all, run, now, today, logError, setSetting, fmtDate } from './util.js';
import { expireSubscriptions, GRACE_SEC } from './billing.js';
import { autopostTick, adminSummaryText, sendBackup } from './admin.js';
import { safeSend } from './telegram.js';
import { notifyAdmins } from './bot.js';
import { spentToday } from './ai.js';
import { retryStuck } from './orders.js';

const DAY = 86400;

export async function hourly(env, s, opts = {}) {
  const report = {};
  const step = async (name, fn) => {
    try {
      report[name] = await fn();
    } catch (e) {
      report[name] = 'error';
      await logError(env, 'cron ' + name, e);
    }
  };

  // Каждые 10 минут: повтор сборки оплаченных заказов, которые не удалось собрать
  await step('orders_retry', () => retryStuck(env, s));
  if (new Date().getUTCMinutes() >= 10 && !opts.force) return report;

  await step('expired', () => expireSubscriptions(env));

  await step('expiry_notice', async () => {
    // Предупреждаем тех, у кого отменено автопродление и доступ закончится в ближайшие сутки.
    const rows = await all(
      env,
      "SELECT id, plan, plan_until FROM users WHERE plan != 'free' AND sub_canceled = 1 AND expiry_notified = 0 AND notify = 1 AND plan_until BETWEEN ? AND ?",
      now(), now() + DAY
    );
    for (const u of rows.slice(0, 50)) {
      await safeSend(env, u.id, `⏳ Ваш тариф ${(s.plans[u.plan]?.title) || u.plan} действует до ${fmtDate(u.plan_until)}. Автопродление отключено — продлить можно в разделе «Тарифы».`);
      await run(env, 'UPDATE users SET expiry_notified = 1 WHERE id = ?', u.id);
    }
    return rows.length;
  });

  await step('autopost', () => autopostTick(env, s));

  await step('cleanup', async () => {
    const t = now();
    await run(env, 'DELETE FROM messages WHERE created_at < ?', t - 30 * DAY);
    await run(env, 'DELETE FROM transcripts WHERE created_at < ?', t - 30 * DAY);
    await run(env, 'DELETE FROM updates_seen WHERE created_at < ?', t - 2 * DAY);
    await run(env, 'DELETE FROM client_updates_seen WHERE created_at < ?', t - 2 * DAY);
    await run(env, 'DELETE FROM errors WHERE created_at < ?', t - 30 * DAY);
    await run(env, 'DELETE FROM dialogs WHERE updated_at < ? AND id NOT IN (SELECT DISTINCT dialog_id FROM messages)', t - 30 * DAY);
    return 'ok';
  });

  await step('alerts', async () => {
    const e = await one(env, 'SELECT COUNT(*) AS n FROM errors WHERE created_at >= ?', now() - 3600);
    if (e.n >= 10) await notifyAdmins(env, s, `⚠️ За последний час ${e.n} ошибок. Подробности — в админ-панели → Ошибки.`);
    const spent = await spentToday(env);
    if (spent.total >= s.daily_budget_usd * 0.8 && s.alert_budget_day !== today()) {
      await setSetting(env, 'alert_budget_day', today());
      await notifyAdmins(
        env,
        s,
        `💸 Израсходовано ${Math.round((spent.total / s.daily_budget_usd) * 100)}% суточного бюджета AI ($${spent.total.toFixed(3)} из $${s.daily_budget_usd}). При достижении лимита платные функции автоматически приостановятся до 00:00 UTC.`
      );
    }
    return e.n;
  });

  if (new Date().getUTCHours() === 6) {
    await step('daily_report', async () => {
      await notifyAdmins(env, s, '☀️ Ежедневный отчёт\n\n' + (await adminSummaryText(env, s)));
      return 'sent';
    });
    await step('backup', () => sendBackup(env, s));
  }
  return report;
}
