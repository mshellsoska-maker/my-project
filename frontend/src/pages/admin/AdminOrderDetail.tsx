import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import { Phone, Send } from 'lucide-react'
import { useParams } from 'react-router-dom'
import { api, ApiError, type OrderStatus } from '@/api'
import { StatusTimeline } from '@/components/StatusTimeline'
import { toast } from '@/components/toast'
import { ErrorBox, Skeleton, StatusBadge } from '@/components/ui'
import { dateTime, kg, longDate, money } from '@/lib/format'
import { haptic, openLink } from '@/lib/telegram'
import { ACTION_LABEL, NEXT } from './shared'

export default function AdminOrderDetail() {
  const id = Number(useParams().id)
  const qc = useQueryClient()
  const { data: o, isLoading, error, refetch } = useQuery({ queryKey: ['admin', 'order', id], queryFn: () => api.admin.order(id) })
  const setStatus = useMutation({
    mutationFn: (s: OrderStatus) => api.admin.setStatus(id, s),
    onSuccess: (order) => {
      qc.setQueryData(['admin', 'order', id], order)
      qc.invalidateQueries({ queryKey: ['admin'] })
      qc.invalidateQueries({ queryKey: ['orders'] })
      qc.invalidateQueries({ queryKey: ['order', id] })
      haptic.success()
      toast(`Статус: ${order.status_label}`)
    },
    onError: (e) => toast(e instanceof ApiError ? e.message : 'Ошибка', 'error'),
  })

  if (isLoading) return <Skeleton className="h-64" />
  if (error || !o) return <ErrorBox error={error} onRetry={() => refetch()} />
  const next = NEXT[o.status]

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="h-display text-[30px]">{o.number}</h2>
        <StatusBadge status={o.status} label={o.status_label} />
      </div>

      {next.length > 0 && (
        <div className="grid grid-cols-2 gap-2">
          {next.map((s) => (
            <button key={s} disabled={setStatus.isPending} onClick={() => setStatus.mutate(s)} className={clsx('btn h-12', s === 'cancelled' ? 'bg-berry/10 text-berry' : 'bg-accent text-accent-ink', next.length === 1 && 'col-span-2')}>
              {ACTION_LABEL[s]}
            </button>
          ))}
        </div>
      )}

      <section className="card space-y-1 p-4 text-[14.5px]">
        <div className="text-[13px] font-semibold uppercase tracking-wider text-sub">Клиент</div>
        <div className="text-[16px] font-semibold">{o.customer_name}</div>
        <div className="flex flex-wrap gap-2 pt-2">
          <a href={`tel:${o.phone.replace(/[^\d+]/g, '')}`} className="btn-ghost h-10 text-sm"><Phone size={16} /> {o.phone}</a>
          {o.username && <button onClick={() => openLink(`https://t.me/${o.username}`)} className="btn-ghost h-10 text-sm"><Send size={16} /> @{o.username}</button>}
        </div>
      </section>

      <section className="card space-y-1 p-4 text-[14.5px]">
        <div className="text-[13px] font-semibold uppercase tracking-wider text-sub">Получение</div>
        <div className="font-semibold">{longDate(o.ready_date)}, {o.time_slot}</div>
        <div>{o.fulfillment === 'pickup' ? 'Самовывоз' : `Доставка: ${o.address}`}</div>
        <div className="text-[12.5px] text-sub">Создана {dateTime(o.created_at)}{o.is_demo ? ' · демо-заявка' : ''}</div>
      </section>

      <section className="card p-4">
        <div className="mb-2 text-[13px] font-semibold uppercase tracking-wider text-sub">Состав</div>
        <ul className="space-y-2.5">
          {o.items.map((it) => (
            <li key={it.id} className="flex gap-3 text-[14px]">
              <div className="flex-1">
                <div className="font-semibold">{it.title} × {it.quantity}</div>
                <div className="text-[12.5px] leading-snug text-sub">{it.kind === 'custom' ? it.details : it.weight_kg ? kg(it.weight_kg) : it.details}</div>
              </div>
              <span className="tabular">{money(it.line_total)}</span>
            </li>
          ))}
        </ul>
        <div className="mt-3 flex justify-between border-t border-line pt-3 font-bold"><span>Итого</span><span className="tabular">{money(o.total)}</span></div>
        {o.comment && <p className="mt-3 rounded-2xl bg-muted p-3 text-[13.5px]">💬 {o.comment}</p>}
      </section>

      <section className="card p-4">
        <div className="mb-3 text-[13px] font-semibold uppercase tracking-wider text-sub">История</div>
        <StatusTimeline order={o} />
      </section>
    </div>
  )
}
