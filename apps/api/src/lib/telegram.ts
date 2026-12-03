/** Minimal Telegram Bot API client. The bot token lives only in Worker secrets — never in the frontend. */
import type { Env } from '../env';

export interface TgResult<T = unknown> {
  ok: boolean;
  result?: T;
  description?: string;
}

/** Test hook: replaced in tests to avoid network calls. */
export let tgFetch: (url: string, init: RequestInit) => Promise<Response> = (u, i) => fetch(u, i);
export function setTgFetch(f: typeof tgFetch) {
  tgFetch = f;
}

export async function tg<T = unknown>(env: Env, method: string, body: Record<string, unknown>): Promise<TgResult<T>> {
  if (!env.BOT_TOKEN) return { ok: false, description: 'BOT_TOKEN not configured' };
  try {
    const res = await tgFetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/${method}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    return (await res.json()) as TgResult<T>;
  } catch (e) {
    // Never log the URL (contains the token).
    return { ok: false, description: e instanceof Error ? e.name : 'network_error' };
  }
}

/** Mini App deep link: t.me/<bot>/<app>?startapp=<param> (or the bot with ?startapp when no short name). */
export function miniAppLink(env: Env, startParam?: string): string {
  const bot = env.BOT_USERNAME ?? 'parallel_bot';
  const p = startParam ? `?startapp=${encodeURIComponent(startParam)}` : '';
  return env.MINIAPP_SHORT_NAME ? `https://t.me/${bot}/${env.MINIAPP_SHORT_NAME}${p}` : `https://t.me/${bot}${p ? `${p}` : '?startapp'}`;
}

export const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
