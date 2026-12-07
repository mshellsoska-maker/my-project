import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { api } from '@/api'
import { useConfig } from '@/api/hooks'
import { ErrorBox, Skeleton } from '@/components/ui'
import { dayParts, money } from '@/lib/format'

function Tile({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="card p-4">
      <div className="text-[12px] font-semibold uppercase tracking-wider text-sub">{label}</div>
      <div className="mt-1 text-[26px] font-extrabold leading-tight tabular">{value}</div>
      {hint && <div className="text-[12px] text-sub">{hint}</div>}
    </div>
  )
}

/** Заявки по дням: одна серия, один цвет (акцент), без легенды; подсказка по наведению/касанию. */
function DailyBars({ data }: { data: { date: string; count: number }[] }) {
  const [hover, setHover] = useState<number | null>(null)
  const max = Math.max(1, ...data.map((d) => d.count))
  const ticks = max <= 4 ? Array.from({ length: max + 1 }, (_, i) => i) : [0, Math.round(max / 2), max]
  return (
    <div>
      <div className="relative flex h-40 gap-[2px] pl-6">
        {ticks.map((t) => (
          <div key={t} className="pointer-events-none absolute left-6 right-0 border-t border-line/70" style={{ bottom: `${(t / max) * 100}%` }}>
            <span className="absolute -left-6 -translate-y-1/2 text-[10.5px] text-sub tabular">{t}</span>
          </div>
        ))}
        {data.map((d, i) => {
          const p = dayParts(d.date)
          return (
            <button
              key={d.date}
              type="button"
              className="relative flex h-full flex-1 items-end"
              onMouseEnter={() => setHover(i)}
              onMouseLeave={() => setHover(null)}
              onFocus={() => setHover(i)}
              onBlur={() => setHover(null)}
              onClick={() => setHover(hover === i ? null : i)}
              aria-label={`${p.day} ${p.month}: ${d.count} заявок`}
            >
              <span className="mx-auto w-full max-w-[22px] rounded-t-[4px] bg-accent transition-opacity" style={{ height: `${(d.count / max) * 100}%`, minHeight: d.count ? 3 : 0, opacity: hover === null || hover === i ? 1 : 0.45 }} />
              {hover === i && (
                <span className="absolute bottom-[calc(100%+4px)] left-1/2 z-10 -translate-x-1/2 whitespace-nowrap rounded-lg bg-ink px-2 py-1 text-[11.5px] font-semibold text-bg shadow-lift" style={{ bottom: `calc(${(d.count / max) * 100}% + 6px)` }}>
                  {p.day} {p.month} · {d.count}
                </span>
              )}
            </button>
          )
        })}
      </div>
      <div className="mt-1.5 flex gap-[2px] pl-6">
        {data.map((d, i) => (
          <span key={d.date} className="flex-1 text-center text-[10px] text-sub tabular">{i % 2 === 1 || i === data.length - 1 ? dayParts(d.date).day : ''}</span>
        ))}
      </div>
      <table className="sr-only">
        <caption>Заявки по дням</caption>
        <tbody>{data.map((d) => <tr key={d.date}><td>{d.date}</td><td>{d.count}</td></tr>)}</tbody>
      </table>
    </div>
  )
}

export default function AdminStats() {
  const { data: s, isLoading, error, refetch } = useQuery({ queryKey: ['admin', 'stats'], queryFn: api.admin.stats })
  const { data: cfg } = useConfig()
  if (isLoading) return <div className="grid grid-cols-2 gap-3">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-24" />)}</div>
  if (error || !s) return <ErrorBox error={error} onRetry={() => refetch()} />
  const statusMax = Math.max(1, ...Object.values(s.by_status))
  const topMax = Math.max(1, ...s.top_products.map((t) => t.qty))

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3">
        <Tile label="Заявок всего" value={String(s.orders_total)} hint={`сегодня: ${s.orders_today}`} />
        <Tile label="В работе" value={String(s.active)} hint={`новых: ${s.new}`} />
        <Tile label="Сумма заявок" value={money(s.revenue)} hint="без отменённых · демо" />
        <Tile label="Средний чек" value={money(s.avg_check)} hint={`клиентов: ${s.users_total}`} />
      </div>

      <section className="card p-4">
        <h2 className="mb-4 text-[15px] font-bold">Заявки за 14 дней</h2>
        <DailyBars data={s.per_day} />
      </section>

      <section className="card p-4">
        <h2 className="mb-3 text-[15px] font-bold">По статусам</h2>
        <ul className="space-y-2.5">
          {cfg && Object.entries(s.by_status).map(([k, v]) => (
            <li key={k} className="grid grid-cols-[110px_1fr_28px] items-center gap-3 text-[13.5px]">
              <span className="text-sub">{cfg.statuses[k as keyof typeof cfg.statuses]}</span>
              <span className="h-2.5 overflow-hidden rounded-full bg-muted"><span className="block h-full rounded-full bg-accent" style={{ width: `${(v / statusMax) * 100}%` }} /></span>
              <span className="text-right font-semibold tabular">{v}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="card p-4">
        <h2 className="mb-3 text-[15px] font-bold">Популярное</h2>
        {s.top_products.length === 0 && <p className="text-sm text-sub">Пока нет данных</p>}
        <ol className="space-y-2.5">
          {s.top_products.map((t, i) => (
            <li key={t.title} className="grid grid-cols-[18px_1fr_auto] items-center gap-3 text-[14px]">
              <span className="font-display text-lg font-semibold italic text-caramel">{i + 1}</span>
              <div>
                <div className="mb-1 truncate">{t.title}</div>
                <span className="block h-1.5 rounded-full bg-accent/80" style={{ width: `${(t.qty / topMax) * 100}%` }} />
              </div>
              <span className="font-semibold tabular">{t.qty} шт.</span>
            </li>
          ))}
        </ol>
      </section>

      <p className="text-center text-[12px] text-sub">Товаров: {s.products_total}, нет в наличии: {s.products_unavailable}</p>
    </div>
  )
}
