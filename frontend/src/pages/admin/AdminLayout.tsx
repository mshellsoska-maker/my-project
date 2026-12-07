import clsx from 'clsx'
import { BarChart3, ClipboardList, Package, Settings, ShieldAlert, Store } from 'lucide-react'
import { Link, NavLink, Outlet } from 'react-router-dom'
import { useMe } from '@/api/hooks'
import { Empty, Skeleton } from '@/components/ui'

const TABS = [
  { to: '/admin', label: 'Заявки', icon: ClipboardList, end: true },
  { to: '/admin/products', label: 'Товары', icon: Package },
  { to: '/admin/stats', label: 'Статистика', icon: BarChart3 },
  { to: '/admin/settings', label: 'Настройки', icon: Settings },
]

export default function AdminLayout() {
  const { data: me, isLoading } = useMe()
  if (isLoading) return <div className="pt-16"><Skeleton className="h-40" /></div>
  if (!me?.is_admin)
    return <Empty icon={<ShieldAlert size={30} />} title="Нет доступа" text="Панель управления доступна только администраторам кондитерской." action={<Link to="/" className="btn-primary px-6">На главную</Link>} />

  return (
    <div className="pb-10">
      <header className="sticky top-0 z-30 -mx-5 bg-bg/90 px-5 pb-2 pt-[max(env(safe-area-inset-top),14px)] backdrop-blur-xl">
        <div className="mb-3 flex items-center justify-between">
          <div>
            <div className="text-[11px] font-bold uppercase tracking-[0.16em] text-caramel">Ладушкоff · демо</div>
            <h1 className="h-display text-[28px]">Панель управления</h1>
          </div>
          <Link to="/" className="grid h-10 w-10 place-items-center rounded-full bg-surface shadow-card" aria-label="В магазин"><Store size={18} /></Link>
        </div>
        <nav className="no-scrollbar -mx-5 flex gap-2 overflow-x-auto px-5 pb-1">
          {TABS.map(({ to, label, icon: Icon, end }) => (
            <NavLink key={to} to={to} end={end} className={({ isActive }) => clsx('chip', isActive && 'chip-on')}>
              <Icon size={15} /> {label}
            </NavLink>
          ))}
        </nav>
      </header>
      <div className="pt-3">
        <Outlet />
      </div>
    </div>
  )
}
