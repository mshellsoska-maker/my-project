/** Thin wrapper over the Telegram WebApp object. Works outside Telegram (dev) with graceful fallbacks. */
interface TgWebApp {
  initData: string;
  initDataUnsafe: { start_param?: string; user?: { language_code?: string } };
  colorScheme: 'light' | 'dark';
  platform: string;
  version: string;
  ready(): void;
  expand(): void;
  disableVerticalSwipes?(): void;
  setHeaderColor?(c: string): void;
  setBackgroundColor?(c: string): void;
  openInvoice?(url: string, cb: (status: 'paid' | 'cancelled' | 'failed' | 'pending') => void): void;
  openTelegramLink?(url: string): void;
  HapticFeedback?: { impactOccurred(s: 'light' | 'medium' | 'heavy'): void; notificationOccurred(s: 'success' | 'error' | 'warning'): void; selectionChanged(): void };
  BackButton?: { show(): void; hide(): void; onClick(cb: () => void): void; offClick(cb: () => void): void };
  safeAreaInset?: { top: number; bottom: number };
  contentSafeAreaInset?: { top: number; bottom: number };
  isVersionAtLeast?(v: string): boolean;
}

declare global {
  interface Window {
    Telegram?: { WebApp?: TgWebApp };
  }
}

export const tg: TgWebApp | null = typeof window !== 'undefined' && window.Telegram?.WebApp?.initData ? window.Telegram.WebApp : null;

export function initTelegram() {
  if (!tg) return;
  tg.ready();
  tg.expand();
  try {
    tg.disableVerticalSwipes?.();
    tg.setHeaderColor?.('#1d1b3a');
    tg.setBackgroundColor?.('#1d1b3a');
  } catch {
    /* older clients */
  }
}

/** start_param is used only for navigation (deep links) — never as identity. Identity = server-validated initData. */
export function startParam(): string | null {
  const p = tg?.initDataUnsafe.start_param ?? new URLSearchParams(location.search).get('tgWebAppStartParam') ?? new URLSearchParams(location.search).get('startapp');
  return p && /^[a-zA-Z0-9_-]{1,64}$/.test(p) ? p : null;
}

export const haptic = {
  tap: () => tg?.HapticFeedback?.impactOccurred('light'),
  ok: () => tg?.HapticFeedback?.notificationOccurred('success'),
  err: () => tg?.HapticFeedback?.notificationOccurred('error'),
};

export function openInvoice(url: string): Promise<string> {
  return new Promise((resolve) => {
    if (!tg?.openInvoice) return resolve('unsupported');
    tg.openInvoice(url, (s) => resolve(s));
  });
}

export function telegramLanguage(): string | null {
  return tg?.initDataUnsafe.user?.language_code ?? null;
}

export function shareLink(text: string, url: string) {
  const u = `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`;
  if (tg?.openTelegramLink) tg.openTelegramLink(u);
  else window.open(u, '_blank');
}

/** Public deep link into the Mini App (bot username is public config, not a secret). */
export function deepLink(param: string): string {
  const bot = (import.meta.env.VITE_BOT_USERNAME as string | undefined) ?? '';
  const app = (import.meta.env.VITE_MINIAPP_SHORT_NAME as string | undefined) ?? '';
  if (!bot) return `${location.origin}/?startapp=${encodeURIComponent(param)}`;
  return app ? `https://t.me/${bot}/${app}?startapp=${encodeURIComponent(param)}` : `https://t.me/${bot}?startapp=${encodeURIComponent(param)}`;
}
