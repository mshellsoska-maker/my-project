import clsx from 'clsx'
import { motion } from 'framer-motion'
import { ChevronLeft, Minus, Plus, RefreshCw } from 'lucide-react'
import type { ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { isTelegram, haptic } from '@/lib/telegram'
import { money } from '@/lib/format'
import type { OrderStatus } from '@/api/types'

export function Price({ value, demo = true, className, suffix }: { value: number; demo?: boolean; className?: string; suffix?: string }) {
  return (
    <span className={clsx('inline-flex items-baseline gap-1 tabular', className)}>
      <span className="whitespace-nowrap">{money(value)}{suffix}</span>
      {demo && <span className="demo-pill translate-y-[-1px]" title="Демонстрационная цена">демо</span>}
    </span>
  )
}

export function Stepper({ value, onChange, min = 1, max = 20, size = 'md' }: { value: number; onChange(v: number): void; min?: number; max?: number; size?: 'sm' | 'md' }) {
  const s = size === 'sm' ? 'h-8 w-8' : 'h-11 w-11'
  const change = (v: number) => {
    haptic.select()
    onChange(v)
  }
  return (
    <div className="inline-flex items-center rounded-full bg-muted p-1">
      <button type="button" aria-label="Меньше" className={clsx(s, 'grid place-items-center rounded-full text-ink transition active:scale-90 disabled:opacity-30')} disabled={value <= min} onClick={() => change(value - 1)}>
        <Minus size={16} strokeWidth={2.4} />
      </button>
      <span className={clsx('min-w-8 text-center font-bold tabular', size === 'sm' ? 'text-sm' : 'text-base')}>{value}</span>
      <button type="button" aria-label="Больше" className={clsx(s, 'grid place-items-center rounded-full bg-surface text-ink shadow-card transition active:scale-90 disabled:opacity-30')} disabled={value >= max} onClick={() => change(value + 1)}>
        <Plus size={16} strokeWidth={2.4} />
      </button>
    </div>
  )
}

export function PageHeader({ title, subtitle, back = true, right }: { title: ReactNode; subtitle?: ReactNode; back?: boolean; right?: ReactNode }) {
  const navigate = useNavigate()
  return (
    <header className="sticky top-0 z-30 -mx-5 mb-2 flex items-center gap-3 bg-bg/85 px-5 pb-3 pt-[max(env(safe-area-inset-top),14px)] backdrop-blur-xl">
      {back && !isTelegram() && (
        <button aria-label="Назад" onClick={() => (window.history.length > 1 ? navigate(-1) : navigate('/'))} className="-ml-1 grid h-10 w-10 shrink-0 place-items-center rounded-full bg-surface shadow-card active:scale-95">
          <ChevronLeft size={22} />
        </button>
      )}
      <div className="min-w-0 flex-1">
        <h1 className="h-display truncate text-[30px]">{title}</h1>
        {subtitle && <p className="truncate text-sm text-sub">{subtitle}</p>}
      </div>
      {right}
    </header>
  )
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={clsx('animate-pulse rounded-2xl bg-muted', className)} />
}

export function Empty({ icon, title, text, action }: { icon: ReactNode; title: string; text?: string; action?: ReactNode }) {
  return (
    <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="flex flex-col items-center px-6 py-14 text-center">
      <div className="mb-5 grid h-20 w-20 place-items-center rounded-full bg-muted text-accent">{icon}</div>
      <h2 className="h-display mb-2 text-2xl">{title}</h2>
      {text && <p className="mb-6 max-w-[280px] text-[15px] leading-relaxed text-sub">{text}</p>}
      {action}
    </motion.div>
  )
}

export function ErrorBox({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const msg = error instanceof Error ? error.message : 'Не удалось загрузить данные'
  return (
    <div className="card flex flex-col items-center gap-3 p-6 text-center">
      <p className="text-[15px] text-sub">{msg}</p>
      {onRetry && (
        <button className="btn-ghost h-11" onClick={onRetry}>
          <RefreshCw size={16} /> Повторить
        </button>
      )}
    </div>
  )
}

const STATUS_STYLE: Record<OrderStatus, string> = {
  new: 'bg-caramel/15 text-caramel',
  confirmed: 'bg-accent/12 text-accent',
  baking: 'bg-[#C7843E]/15 text-[#B06A22] dark:text-[#E3A86A]',
  ready: 'bg-ok/15 text-ok',
  completed: 'bg-muted text-sub',
  cancelled: 'bg-berry/12 text-berry',
}

export function StatusBadge({ status, label }: { status: OrderStatus; label: string }) {
  return <span className={clsx('inline-flex h-7 items-center rounded-full px-3 text-xs font-bold', STATUS_STYLE[status])}>{label}</span>
}

export function DemoNotice({ className }: { className?: string }) {
  return (
    <p className={clsx('rounded-2xl border border-dashed border-caramel/40 bg-caramel/[0.07] px-4 py-3 text-[12.5px] leading-relaxed text-sub', className)}>
      <b className="text-ink">Демонстрационный концепт.</b> Не является официальным сервисом кондитерской «Ладушкоff».
      Ассортимент, цены и сроки — демонстрационные; реальные заказы не принимаются.
    </p>
  )
}

export function Segmented<T extends string>({ value, options, onChange }: { value: T; options: { value: T; label: ReactNode; disabled?: boolean }[]; onChange(v: T): void }) {
  return (
    <div className="relative grid rounded-2xl bg-muted p-1" style={{ gridTemplateColumns: `repeat(${options.length}, 1fr)` }}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          disabled={o.disabled}
          onClick={() => {
            haptic.select()
            onChange(o.value)
          }}
          className={clsx('relative z-10 h-11 rounded-xl text-sm font-semibold transition disabled:opacity-40', value === o.value ? 'text-ink' : 'text-sub')}
        >
          {value === o.value && <motion.span layoutId="seg" className="absolute inset-0 -z-10 rounded-xl bg-surface shadow-card" transition={{ type: 'spring', stiffness: 500, damping: 38 }} />}
          {o.label}
        </button>
      ))}
    </div>
  )
}
