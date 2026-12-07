import { useQuery } from '@tanstack/react-query'
import clsx from 'clsx'
import { ChevronRight, Inbox, Search } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { api, type OrderStatus } from '@/api'
import { useConfig } from '@/api/hooks'
import { Empty, ErrorBox, Skeleton, StatusBadge } from '@/components/ui'
import { dateTime, money, relativeDay } from '@/lib/format'

export default function AdminOrders() {
  const [params, setParams] = useSearchParams()
  const status = params.get('status') ?? ''
  const [q, setQ] = useState('')
  const [dq, setDq] = useState('')
  const { data: cfg } = useConfig()
  useEffect(() => {
    const t = setTimeout(() => setDq(q.trim()), 300)
    return () => clearTimeout(t)
  }, [q])
  const orders = useQuery({ queryKey: ['admin', 'orders', status, dq], queryFn: () => api.admin.orders({ status: status || undefined, q: dq || undefined }), refetchInterval: 15_000 })
  const stats = useQuery({ queryKey: ['admin', 'stats'], queryFn: api.admin.stats })
  const statuses = cfg ? (Object.entries(cfg.statuses) as [OrderStatus, string][]) : []

  return (
    <div>
      <label className="relative mb-3 block">
        <Search size={18} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-sub" />
        <input value={q} onChange={(e) => setQ(e.target.value.slice(0, 60))} placeholder="Номер, имя или телефон" aria-label="Поиск заявок" className="field h-12 pl-11" />
      </label>
      <div className="no-scrollbar -mx-5 mb-4 flex gap-2 overflow-x-auto px-5">
        <button className={clsx('chip h-9', !status && 'chip-on')} onClick={() => setParams({}, { replace: true })}>Все</button>
        {statuses.map(([s, label]) => (
          <button key={s} className={clsx('chip h-9', status === s && 'chip-on')} onClick={() => setParams({ status: s }, { replace: true })}>
            {label}
            {stats.data && stats.data.by_status[s] > 0 && <span className="tabular opacity-70">{stats.data.by_status[s]}</span>}
          </button>
        ))}
      </div>
      {orders.isLoading && <div className="space-y-2.5">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-24" />)}</div>}
      {orders.error && <ErrorBox error={orders.error} onRetry={() => orders.refetch()} />}
      {orders.data?.length === 0 && <Empty icon={<Inbox size={28} />} title="Заявок нет" text="Здесь появятся новые заявки клиентов." />}
      <ul className="space-y-2.5">
        {orders.data?.map((o) => (
          <li key={o.id}>
            <Link to={`/admin/orders/${o.id}`} className={clsx('card flex items-center gap-3 p-4 active:scale-[0.99]', o.status === 'new' && 'ring-1 ring-caramel/50')}>
              <div className="min-w-0 flex-1">
                <div className="mb-1 flex items-center gap-2">
                  <span className="font-bold">{o.number}</span>
                  <StatusBadge status={o.status} label={o.status_label} />
                </div>
                <div className="truncate text-[14px]">{o.customer_name} · <span className="text-sub">{o.phone}</span></div>
                <div className="text-[12.5px] text-sub">
                  к {cfg ? relativeDay(o.ready_date, cfg.today).toLowerCase() : o.ready_date}, {o.time_slot} · создана {dateTime(o.created_at)}
                </div>
              </div>
              <div className="text-right">
                <div className="font-bold tabular">{money(o.total)}</div>
                <ChevronRight size={18} className="ml-auto text-sub" />
              </div>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  )
}
