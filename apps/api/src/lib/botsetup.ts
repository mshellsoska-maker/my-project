/**
 * Bot setup from Worker secrets: webhook (with secret header), command menu, Mini App menu button and short
 * description. Lets the owner add BOT_TOKEN in the Cloudflare dashboard and never paste it anywhere else.
 */
import type { Env } from '../env';
import { tg } from './telegram';

const BOT_COMMANDS = {
  en: [
    ['play', 'Open the game'],
    ['profile', 'Your character'],
    ['ranking', 'Monthly leaders'],
    ['season', 'Current season'],
    ['settings', 'Notifications & language'],
    ['help', 'Help & rules'],
    ['paysupport', 'Purchases & refunds'],
  ],
  ru: [
    ['play', 'Открыть игру'],
    ['profile', 'Твой персонаж'],
    ['ranking', 'Лидеры месяца'],
    ['season', 'Текущий сезон'],
    ['settings', 'Уведомления и язык'],
    ['help', 'Помощь и правила'],
    ['paysupport', 'Покупки и возвраты'],
  ],
} as const;

/** Extra commands shown only in the chats of staff listed in ADMIN_TELEGRAM_IDS (the bot checks roles anyway). */
const ADMIN_COMMANDS = [
  ['admin', 'Админка: меню'],
  ['p', 'Найти игрока: /p имя или ID'],
  ['grant', 'Выдать PC: /grant ID сумма'],
  ['maint', 'Техработы: /maint on | off'],
  ['ban', 'Бан: /ban ID причина'],
  ['unban', 'Разбан: /unban ID'],
] as const;

/** Updates the webhook asks Telegram for; callback_query = taps on the admin panel's inline buttons. */
export const ALLOWED_UPDATES = ['message', 'pre_checkout_query', 'callback_query'];

export interface BotSetupResult {
  ok: boolean;
  webhook: string;
  steps: Record<string, true | string>;
}

export const webhookUrl = (origin: string) => `${origin.replace(/\/+$/, '')}/api/v1/telegram/webhook`;

export async function setupBot(env: Env, origin: string): Promise<BotSetupResult> {
  const webhook = webhookUrl(origin);
  const webAppUrl = env.WEBAPP_URL || `${origin.replace(/\/+$/, '')}/`;
  const steps: Record<string, true | string> = {};
  const run = async (name: string, method: string, body: Record<string, unknown>) => {
    const r = await tg(env, method, body);
    steps[name] = r.ok ? true : (r.description ?? 'failed');
  };
  await run('webhook', 'setWebhook', { url: webhook, secret_token: env.WEBHOOK_SECRET, allowed_updates: ALLOWED_UPDATES, drop_pending_updates: true });
  await run('commands_en', 'setMyCommands', { commands: BOT_COMMANDS.en.map(([command, description]) => ({ command, description })) });
  await run('commands_ru', 'setMyCommands', { commands: BOT_COMMANDS.ru.map(([command, description]) => ({ command, description })), language_code: 'ru' });
  const admins = (env.ADMIN_TELEGRAM_IDS ?? '').split(',').map((x) => Number(x.trim())).filter((x) => Number.isInteger(x) && x > 0);
  for (const id of admins.slice(0, 10))
    await run(`commands_admin_${id}`, 'setMyCommands', {
      commands: [...ADMIN_COMMANDS, ...BOT_COMMANDS.ru].map(([command, description]) => ({ command, description })),
      scope: { type: 'chat', chat_id: id },
    });
  await run('menu_button', 'setChatMenuButton', { menu_button: { type: 'web_app', text: 'Play', web_app: { url: webAppUrl } } });
  await run('description_ru', 'setMyShortDescription', { short_description: 'Твой второй мир: живи, работай, строй и торгуй в общем городе.', language_code: 'ru' });
  await run('description_en', 'setMyShortDescription', { short_description: 'Your Second World: live, work, build and trade in a shared city.' });
  return { ok: Object.values(steps).every((v) => v === true), webhook, steps };
}

/**
 * Cron hook: once BOT_TOKEN and WEBHOOK_SECRET exist and WEBAPP_URL is known, make sure the webhook points at
 * this Worker. One cheap getWebhookInfo call per run; full setup only when the URL differs.
 */
export async function ensureBotWebhook(env: Env): Promise<BotSetupResult | 'ok' | 'skipped'> {
  if (!env.BOT_TOKEN || !env.WEBHOOK_SECRET || !env.WEBAPP_URL) return 'skipped';
  let origin: string;
  try {
    origin = new URL(env.WEBAPP_URL).origin;
  } catch {
    return 'skipped';
  }
  const info = await tg<{ url?: string; allowed_updates?: string[] }>(env, 'getWebhookInfo', {});
  if (!info.ok) return 'skipped';
  // also re-run the setup when the webhook was made before admin buttons (callback_query) existed
  const updates = info.result?.allowed_updates ?? [];
  if (info.result?.url === webhookUrl(origin) && ALLOWED_UPDATES.every((u) => updates.includes(u))) return 'ok';
  return setupBot(env, origin);
}
