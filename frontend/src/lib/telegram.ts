/* Обёртка над Telegram Web Apps SDK (https://core.telegram.org/bots/webapps).
   Вне Telegram все методы безопасно превращаются в no-op. */

interface TgButton {
  show(): void
  hide(): void
  onClick(cb: () => void): void
  offClick(cb: () => void): void
  isVisible: boolean
}

interface TgWebApp {
  initData: string
  initDataUnsafe: { user?: { id: number; first_name: string; username?: string; photo_url?: string } }
  version: string
  platform: string
  colorScheme: 'light' | 'dark'
  themeParams: Record<string, string>
  ready(): void
  expand(): void
  close(): void
  isVersionAtLeast(v: string): boolean
  setHeaderColor(c: string): void
  setBackgroundColor(c: string): void
  setBottomBarColor?(c: string): void
  enableClosingConfirmation(): void
  disableClosingConfirmation(): void
  disableVerticalSwipes?(): void
  onEvent(e: string, cb: () => void): void
  offEvent(e: string, cb: () => void): void
  openLink(url: string): void
  openTelegramLink(url: string): void
  BackButton: TgButton
  HapticFeedback: {
    impactOccurred(s: 'light' | 'medium' | 'heavy' | 'rigid' | 'soft'): void
    notificationOccurred(t: 'error' | 'success' | 'warning'): void
    selectionChanged(): void
  }
}

declare global {
  interface Window {
    Telegram?: { WebApp?: TgWebApp }
  }
}

export function webApp(): TgWebApp | undefined {
  const wa = window.Telegram?.WebApp
  // Скрипт SDK присутствует и в обычном браузере — признак Telegram: непустая initData.
  return wa && wa.initData ? wa : undefined
}

export const isTelegram = () => Boolean(webApp())

export function initData(): string {
  return webApp()?.initData ?? ''
}

export function tgUser() {
  return webApp()?.initDataUnsafe.user
}

export function initTelegram() {
  const wa = webApp()
  if (!wa) return
  wa.ready()
  wa.expand()
  try {
    if (wa.isVersionAtLeast('7.7')) wa.disableVerticalSwipes?.()
  } catch {
    /* старые клиенты */
  }
}

export function setChrome(bg: string) {
  const wa = webApp()
  if (!wa) return
  try {
    if (wa.isVersionAtLeast('6.1')) {
      wa.setHeaderColor(bg)
      wa.setBackgroundColor(bg)
    }
    if (wa.isVersionAtLeast('7.10')) wa.setBottomBarColor?.(bg)
  } catch {
    /* noop */
  }
}

export const haptic = {
  tap() {
    try {
      webApp()?.HapticFeedback.impactOccurred('light')
    } catch {
      /* noop */
    }
  },
  select() {
    try {
      webApp()?.HapticFeedback.selectionChanged()
    } catch {
      /* noop */
    }
  },
  success() {
    try {
      webApp()?.HapticFeedback.notificationOccurred('success')
    } catch {
      /* noop */
    }
  },
  error() {
    try {
      webApp()?.HapticFeedback.notificationOccurred('error')
    } catch {
      /* noop */
    }
  },
}

export function openLink(url: string) {
  const wa = webApp()
  if (wa && url.startsWith('https://t.me/')) wa.openTelegramLink(url)
  else if (wa) wa.openLink(url)
  else window.open(url, '_blank', 'noopener')
}

export function backButton(show: boolean, onClick: () => void): () => void {
  const wa = webApp()
  if (!wa || !wa.isVersionAtLeast('6.1')) return () => {}
  if (show) {
    wa.BackButton.show()
    wa.BackButton.onClick(onClick)
  } else wa.BackButton.hide()
  return () => wa.BackButton.offClick(onClick)
}

export function closingConfirmation(on: boolean) {
  const wa = webApp()
  if (!wa || !wa.isVersionAtLeast('6.2')) return
  if (on) wa.enableClosingConfirmation()
  else wa.disableClosingConfirmation()
}
