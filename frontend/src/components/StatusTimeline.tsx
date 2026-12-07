import clsx from 'clsx'
import { motion } from 'framer-motion'
import { Check, X } from 'lucide-react'
import type { Order, OrderStatus } from '@/api/types'
import { dateTime } from '@/lib/format'

const FLOW: { s: OrderStatus; label: string; hint: string }[] = [
  { s: 'new', label: 'Заявка отправлена', hint: 'Кондитерская скоро её увидит' },
  { s: 'confirmed', label: 'Подтверждена', hint: 'Детали согласованы' },
  { s: 'baking', label: 'Готовится', hint: 'Кондитеры уже работают' },
  { s: 'ready', label: 'Готова к выдаче', hint: 'Можно забирать' },
  { s: 'completed', label: 'Выдана', hint: 'Приятного аппетита!' },
]

export function StatusTimeline({ order }: { order: Order }) {
  const at = (s: OrderStatus) => order.events.find((e) => e.status === s)?.created_at
  if (order.status === 'cancelled') {
    return (
      <div className="flex items-center gap-3 rounded-2xl bg-berry/10 p-4 text-berry">
        <span className="grid h-9 w-9 place-items-center rounded-full bg-berry text-white"><X size={18} /></span>
        <div>
          <div className="font-bold">Заявка отменена</div>
          {at('cancelled') && <div className="text-[12.5px] opacity-80">{dateTime(at('cancelled')!)}</div>}
        </div>
      </div>
    )
  }
  const current = FLOW.findIndex((f) => f.s === order.status)
  return (
    <ol className="relative">
      {FLOW.map((f, i) => {
        const done = i < current || order.status === 'completed'
        const active = i === current && order.status !== 'completed'
        const time = at(f.s)
        return (
          <li key={f.s} className="relative flex gap-3.5 pb-5 last:pb-0">
            {i < FLOW.length - 1 && <span className={clsx('absolute left-[15px] top-8 h-[calc(100%-28px)] w-0.5 rounded', i < current ? 'bg-accent' : 'bg-line')} />}
            <span className={clsx('relative grid h-8 w-8 shrink-0 place-items-center rounded-full border-2', done ? 'border-accent bg-accent text-accent-ink' : active ? 'border-accent bg-surface text-accent' : 'border-line bg-surface text-sub/50')}>
              {done ? <Check size={15} strokeWidth={3} /> : <span className="h-2 w-2 rounded-full bg-current" />}
              {active && <motion.span className="absolute inset-[-5px] rounded-full border-2 border-accent/40" animate={{ scale: [1, 1.18, 1], opacity: [0.8, 0, 0.8] }} transition={{ repeat: Infinity, duration: 2 }} />}
            </span>
            <div className="pt-1">
              <div className={clsx('text-[15px] font-semibold leading-tight', !done && !active && 'text-sub')}>{f.label}</div>
              <div className="text-[12.5px] text-sub">{time ? dateTime(time) : active ? f.hint : ''}</div>
            </div>
          </li>
        )
      })}
    </ol>
  )
}
