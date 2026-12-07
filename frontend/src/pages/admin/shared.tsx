import clsx from 'clsx'
import type { OrderStatus } from '@/api/types'

export const NEXT: Record<OrderStatus, OrderStatus[]> = {
  new: ['confirmed', 'cancelled'],
  confirmed: ['baking', 'ready', 'cancelled'],
  baking: ['ready', 'cancelled'],
  ready: ['completed', 'cancelled'],
  completed: [],
  cancelled: [],
}

export const ACTION_LABEL: Record<OrderStatus, string> = {
  new: 'Новая',
  confirmed: 'Подтвердить',
  baking: 'В работу',
  ready: 'Готова к выдаче',
  completed: 'Выдана',
  cancelled: 'Отменить',
}

export function Toggle({ on, onChange, label, disabled }: { on: boolean; onChange(v: boolean): void; label: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={(e) => {
        e.preventDefault()
        e.stopPropagation()
        onChange(!on)
      }}
      className={clsx('relative h-7 w-12 shrink-0 rounded-full transition disabled:opacity-40', on ? 'bg-ok' : 'bg-line')}
    >
      <span className={clsx('absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-all', on ? 'left-[22px]' : 'left-0.5')} />
    </button>
  )
}
