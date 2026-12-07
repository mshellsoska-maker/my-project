import { useMutation, useQueryClient } from '@tanstack/react-query'
import { AnimatePresence, motion } from 'framer-motion'
import { CalendarDays, MapPin, MessageCircle, PartyPopper } from 'lucide-react'
import { useState } from 'react'
import { useParams, useSearchParams } from 'react-router-dom'
import { api, ApiError } from '@/api'
import { useConfig, useOrder } from '@/api/hooks'
import { StatusTimeline } from '@/components/StatusTimeline'
import { toast } from '@/components/toast'
import { DemoNotice, ErrorBox, PageHeader, Price, Skeleton, StatusBadge } from '@/components/ui'
import { kg, longDate, money } from '@/lib/format'
import { haptic, openLink } from '@/lib/telegram'

export default function OrderDetail() {
  const id = Number(useParams().id)
  const [params] = useSearchParams()
  const isNew = params.get('new') === '1'
  const { data: o, isLoading, error, refetch } = useOrder(id)
  const { data: cfg } = useConfig()
  const qc = useQueryClient()
  const [confirm, setConfirm] = useState(false)
  const cancel = useMutation({
    mutationFn: () => api.cancelOrder(id),
    onSuccess: (order) => {
      qc.setQueryData(['order', id], order)
      qc.invalidateQueries({ queryKey: ['orders'] })
      haptic.success()
      toast('Заявка отменена')
      setConfirm(false)
    },
    onError: (e) => toast(e instanceof ApiError ? e.message : 'Не удалось отменить', 'error'),
  })

  if (isLoading) return <div className="space-y-4 pt-16"><Skeleton className="h-32" /><Skeleton className="h-60" /></div>
  if (error || !o) return <div className="pt-16"><ErrorBox error={error} onRetry={() => refetch()} /></div>

  return (
    <div className="pb-10">
      <PageHeader title={o.number} subtitle={o.is_demo ? 'Демо-заявка' : undefined} right={<StatusBadge status={o.status} label={o.status_label} />} />

      {isNew && (
        <motion.div initial={{ opacity: 0, scale: 0.94 }} animate={{ opacity: 1, scale: 1 }} transition={{ type: 'spring', stiffness: 260, damping: 20 }} className="mb-5 overflow-hidden rounded-4xl bg-[#2B1D16] p-5 text-[#FBF3E6]">
          <motion.div initial={{ rotate: -20, scale: 0 }} animate={{ rotate: 0, scale: 1 }} transition={{ delay: 0.15, type: 'spring' }} className="mb-3 grid h-12 w-12 place-items-center rounded-full bg-[#D9A46C] text-[#2B1D16]">
            <PartyPopper size={24} />
          </motion.div>
          <h2 className="h-display mb-1 text-[28px]">Заявка отправлена!</h2>
          <p className="text-[14px] leading-relaxed text-[#E9DCCB]/85">
            Статус будет обновляться здесь и в чате с ботом. <b className="text-[#FBF3E6]">Это демонстрационная заявка</b> — в кондитерскую она не передаётся.
          </p>
        </motion.div>
      )}

      <section className="card mb-4 p-5">
        <StatusTimeline order={o} />
      </section>

      <section className="card mb-4 space-y-3 p-5 text-[14.5px]">
        <div className="flex gap-3">
          <CalendarDays size={19} className="mt-0.5 shrink-0 text-accent" />
          <div><div className="font-semibold">{longDate(o.ready_date)}</div><div className="text-sub">{o.time_slot}</div></div>
        </div>
        <div className="flex gap-3">
          <MapPin size={19} className="mt-0.5 shrink-0 text-accent" />
          <div>
            <div className="font-semibold">{o.fulfillment === 'pickup' ? 'Самовывоз' : 'Доставка'}</div>
            <div className="text-sub">{o.fulfillment === 'pickup' ? (cfg ? `${cfg.shop.address}, ${cfg.shop.district}` : '') : o.address}</div>
          </div>
        </div>
      </section>

      <section className="card mb-4 p-5">
        <h2 className="mb-3 text-[15px] font-bold">Состав заявки</h2>
        <ul className="mb-3 space-y-3">
          {o.items.map((it) => (
            <li key={it.id} className="flex gap-3 text-[14px]">
              <div className="flex-1">
                <div className="font-semibold">{it.title} <span className="font-normal text-sub">× {it.quantity}</span></div>
                <div className="text-[12.5px] leading-snug text-sub">{it.kind === 'custom' ? it.details : it.weight_kg ? kg(it.weight_kg) : it.details}</div>
              </div>
              <span className="tabular">{money(it.line_total)}</span>
            </li>
          ))}
        </ul>
        <div className="flex justify-between border-t border-line pt-3 text-[16px] font-bold"><span>Итого</span><Price value={o.total} demo={o.is_demo} /></div>
        {o.comment && <p className="mt-3 rounded-2xl bg-muted p-3 text-[13.5px] text-sub">«{o.comment}»</p>}
      </section>

      <div className="mb-5 grid gap-2.5">
        {cfg && (
          <button className="btn-ghost w-full" onClick={() => openLink(cfg.shop.telegram)}>
            <MessageCircle size={18} /> Написать кондитерской
          </button>
        )}
        {o.status === 'new' && (
          <button className="btn h-12 w-full text-berry" onClick={() => setConfirm(true)}>Отменить заявку</button>
        )}
      </div>
      <DemoNotice />

      <AnimatePresence>
        {confirm && (
          <motion.div className="fixed inset-0 z-50 flex items-end bg-black/40" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setConfirm(false)}>
            <motion.div role="dialog" aria-modal="true" aria-label="Подтверждение отмены" className="pb-safe mx-auto w-full max-w-md rounded-t-4xl bg-surface p-6" initial={{ y: 300 }} animate={{ y: 0 }} exit={{ y: 300 }} transition={{ type: 'spring', stiffness: 400, damping: 36 }} onClick={(e) => e.stopPropagation()}>
              <div className="mx-auto mb-5 h-1.5 w-10 rounded-full bg-line" />
              <h2 className="h-display mb-2 text-[26px]">Отменить заявку?</h2>
              <p className="mb-6 text-[14.5px] text-sub">Заявка {o.number} будет отменена. Это действие нельзя отменить.</p>
              <div className="grid grid-cols-2 gap-3 pb-2">
                <button className="btn-ghost" onClick={() => setConfirm(false)}>Оставить</button>
                <button className="btn h-12 bg-berry text-white" disabled={cancel.isPending} onClick={() => cancel.mutate()}>Отменить</button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
