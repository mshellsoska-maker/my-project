import type { Config } from 'tailwindcss'

const v = (name: string) => `rgb(var(--${name}) / <alpha-value>)`

export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  darkMode: ['class'],
  theme: {
    extend: {
      colors: {
        bg: v('bg'),
        surface: v('surface'),
        muted: v('muted'),
        ink: v('ink'),
        sub: v('sub'),
        line: v('line'),
        accent: v('accent'),
        'accent-ink': v('accent-ink'),
        caramel: v('caramel'),
        berry: v('berry'),
        ok: v('ok'),
      },
      fontFamily: {
        display: ['"Cormorant Garamond"', 'Georgia', 'serif'],
        sans: ['Manrope', 'system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'sans-serif'],
      },
      borderRadius: { '4xl': '2rem' },
      boxShadow: {
        card: '0 1px 2px rgb(var(--shadow) / 0.06), 0 8px 24px -12px rgb(var(--shadow) / 0.18)',
        lift: '0 12px 32px -12px rgb(var(--shadow) / 0.35)',
      },
    },
  },
  plugins: [],
} satisfies Config
