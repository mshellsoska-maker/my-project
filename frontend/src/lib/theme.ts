import { useEffect } from 'react'
import { usePrefs } from '@/store/prefs'
import { setChrome, webApp } from './telegram'

const BG = { light: '#FBF6EF', dark: '#17110D' }

function systemScheme(): 'light' | 'dark' {
  const wa = webApp()
  if (wa) return wa.colorScheme
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

export function useThemeSync() {
  const pref = usePrefs((s) => s.theme)
  useEffect(() => {
    const apply = () => {
      const scheme = pref === 'auto' ? systemScheme() : pref
      document.documentElement.classList.toggle('dark', scheme === 'dark')
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', BG[scheme])
      setChrome(BG[scheme])
    }
    apply()
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)')
    mq?.addEventListener?.('change', apply)
    const wa = webApp()
    wa?.onEvent('themeChanged', apply)
    return () => {
      mq?.removeEventListener?.('change', apply)
      wa?.offEvent('themeChanged', apply)
    }
  }, [pref])
}
