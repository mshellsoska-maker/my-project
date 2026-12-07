import clsx from 'clsx'
import { AnimatePresence, motion } from 'framer-motion'
import { CakeSlice, House, LayoutGrid, ReceiptText, ShoppingBag } from 'lucide-react'
import { NavLink } from 'react-router-dom'
import { cartCount, useCart } from '@/store/cart'
import { haptic } from '@/lib/telegram'

const items = [
  { to: '/', label: 'Главная', icon: House, end: true },
  { to: '/catalog', label: 'Каталог', icon: LayoutGrid },
  { to: '/constructor', label: 'Свой торт', icon: CakeSlice, accent: true },
  { to: '/cart', label: 'Корзина', icon: ShoppingBag, badge: true },
  { to: '/orders', label: 'Заказы', icon: ReceiptText },
]

export function BottomNav() {
  const count = useCart((s) => cartCount(s.items))
  return (
    <nav className="pb-safe fixed inset-x-0 bottom-0 z-40 border-t border-line/70 bg-surface/90 backdrop-blur-xl" aria-label="Основная навигация">
      <ul className="mx-auto grid max-w-md grid-cols-5 px-2 pt-1.5">
        {items.map(({ to, label, icon: Icon, end, accent, badge }) => (
          <li key={to}>
            <NavLink to={to} end={end} onClick={() => haptic.select()} className="group flex flex-col items-center gap-0.5 pb-1.5 pt-1">
              {({ isActive }) => (
                <>
                  <span className={clsx('relative grid h-9 w-12 place-items-center rounded-2xl transition', accent ? (isActive ? 'bg-accent text-accent-ink' : 'bg-accent/12 text-accent') : isActive ? 'text-accent' : 'text-sub')}>
                    {isActive && !accent && <motion.span layoutId="nav-pill" className="absolute inset-0 rounded-2xl bg-accent/12" transition={{ type: 'spring', stiffness: 500, damping: 40 }} />}
                    <Icon size={21} strokeWidth={isActive ? 2.3 : 1.9} className="relative" />
                    <AnimatePresence>
                      {badge && count > 0 && (
                        <motion.span key={count} initial={{ scale: 0.4 }} animate={{ scale: 1 }} exit={{ scale: 0 }} className="absolute -right-0.5 -top-0.5 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-berry px-1 text-[10.5px] font-bold text-white">
                          {count > 99 ? '99' : count}
                        </motion.span>
                      )}
                    </AnimatePresence>
                  </span>
                  <span className={clsx('text-[10.5px] font-semibold', isActive ? 'text-ink' : 'text-sub')}>{label}</span>
                </>
              )}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  )
}
