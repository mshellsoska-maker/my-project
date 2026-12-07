import { Clock, MapPin, Moon, Navigation, Send, Settings2, Sun, SunMoon, RotateCcw } from 'lucide-react'
import { Link } from 'react-router-dom'
import { api } from '@/api'
import { resetMockDb } from '@/api/mock'
import { useConfig, useMe } from '@/api/hooks'
import { DemoNotice, PageHeader, Segmented, Skeleton } from '@/components/ui'
import { openLink } from '@/lib/telegram'
import { usePrefs } from '@/store/prefs'

const STEPS = [
  ['Выберите', 'десерты в каталоге или соберите торт в конструкторе'],
  ['Укажите', 'дату и удобный интервал получения'],
  ['Получите', 'подтверждение и статус заявки — в приложении и в боте'],
]

export default function About() {
  const { data: cfg } = useConfig()
  const { data: me } = useMe()
  const theme = usePrefs((s) => s.theme)
  const setTheme = usePrefs((s) => s.setTheme)
  if (!cfg) return <div className="space-y-4 pt-16"><Skeleton className="h-40" /><Skeleton className="h-32" /></div>
  const { shop } = cfg

  return (
    <div className="pb-10">
      <PageHeader title="О кондитерской" />
      <section className="relative mb-5 overflow-hidden rounded-4xl bg-[#2B1D16] p-6 text-[#FBF3E6]">
        <div aria-hidden className="absolute -right-10 -top-10 h-48 w-48 rounded-full bg-[#6B4632]/60 blur-2xl" />
        <div className="relative">
          <div className="h-display text-[44px] text-[#E8BE8A]">{shop.name}</div>
          <div className="mb-4 text-[12px] font-semibold uppercase tracking-[0.18em] text-[#E9DCCB]/70">{shop.tagline} · {shop.district}</div>
          <p className="text-[14.5px] leading-relaxed text-[#E9DCCB]/90">Торты, десерты и свежая выпечка.</p>
        </div>
      </section>

      <section className="card mb-4 divide-y divide-line">
        <div className="flex gap-3 p-4">
          <MapPin size={20} className="mt-0.5 shrink-0 text-accent" />
          <div className="flex-1">
            <div className="text-[15px] font-semibold">{shop.address}</div>
            <div className="text-[13px] text-sub">{shop.city}, {shop.district}</div>
          </div>
          <button onClick={() => openLink(shop.map_url)} className="grid h-10 w-10 place-items-center rounded-full bg-accent/10 text-accent active:scale-95" aria-label="Открыть на карте">
            <Navigation size={18} />
          </button>
        </div>
        <div className="flex gap-3 p-4">
          <Clock size={20} className="mt-0.5 shrink-0 text-accent" />
          <div>
            <div className="text-[15px] font-semibold">Часы работы</div>
            <div className="text-[13px] text-sub">{shop.hours ?? 'Уточняются у кондитерской'}</div>
          </div>
        </div>
        <button onClick={() => openLink(shop.telegram)} className="flex w-full gap-3 p-4 text-left active:bg-muted/60">
          <Send size={20} className="mt-0.5 shrink-0 text-accent" />
          <div>
            <div className="text-[15px] font-semibold">Telegram</div>
            <div className="text-[13px] text-sub">{shop.telegram.replace('https://', '')}</div>
          </div>
        </button>
      </section>

      <section className="card mb-4 p-5">
        <h2 className="h-display mb-4 text-[24px]">Как заказать</h2>
        <ol className="space-y-4">
          {STEPS.map(([a, b], i) => (
            <li key={a} className="flex gap-3.5">
              <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-accent text-sm font-bold text-accent-ink">{i + 1}</span>
              <p className="pt-1 text-[14.5px] leading-snug"><b>{a}</b> {b}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="mb-5">
        <h2 className="label">Оформление</h2>
        <Segmented
          value={theme}
          onChange={setTheme}
          options={[
            { value: 'auto', label: <span className="inline-flex items-center gap-1.5"><SunMoon size={15} /> Авто</span> },
            { value: 'light', label: <span className="inline-flex items-center gap-1.5"><Sun size={15} /> Светлая</span> },
            { value: 'dark', label: <span className="inline-flex items-center gap-1.5"><Moon size={15} /> Тёмная</span> },
          ]}
        />
      </section>

      {me?.is_admin && (
        <Link to="/admin" className="btn-ghost mb-3 w-full"><Settings2 size={18} /> Панель управления</Link>
      )}
      {api.mode === 'mock' && (
        <button
          className="btn mb-5 h-11 w-full text-sub"
          onClick={() => {
            resetMockDb()
            localStorage.removeItem('ladushkoff-cart')
            window.location.reload()
          }}
        >
          <RotateCcw size={16} /> Сбросить демо-данные
        </button>
      )}
      <DemoNotice />
      <p className="mt-4 text-center text-[11.5px] text-sub/80">Концепт Mini App · иллюстрации товаров демонстрационные</p>
    </div>
  )
}
