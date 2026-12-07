import { motion } from 'framer-motion'
import { ChevronRight, ReceiptText } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useConfig, useMyOrders } from '@/api/hooks'
import { Empty, ErrorBox, PageHeader, Skeleton, StatusBadge } from '@/components/ui'
import { money, relativeDay } from '@/lib/format'

export default function Orders() {
  const { data, isLoading, error, refetch } = useMyOrders()
  const { data: cfg } = useConfig()
  return (
    <div className="pb-6">
      <PageHeader title="Мои заказы" back={false} />
      {isLoading && <div className="space-y-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-28" />)}</div>}
      {error && <ErrorBox error={error} onRetry={() => refetch()} />}
      {data && data.length === 0 && (
        <Empty icon={<ReceiptText size={30} />} title="Заказов пока нет" text="Здесь появятся ваши заявки и их статус." action={<Link to="/catalog" className="btn-primary px-7">Выбрать десерт</Link>} />
      )}
      <ul className="space-y-3">
        {data?.map((o, i) => (
          <motion.li key={o.id} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0, transition: { delay: i * 0.04 } }}>
            <Link to={`/orders/${o.id}`} className="card block p-4 active:scale-[0.99]">
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="text-[15px] font-bold">
                  {o.number} {o.is_demo && <span className="demo-pill ml-1 align-middle">демо</span>}
                </span>
                <StatusBadge status={o.status} label={o.status_label} />
              </div>
              <p className="mb-2 line-clamp-1 text-[14px] text-sub">{o.items.map((it) => it.title).join(', ')}</p>
              <div className="flex items-center justify-between text-[14px]">
                <span>{cfg ? relativeDay(o.ready_date, cfg.today) : o.ready_date} · {o.time_slot}</span>
                <span className="flex items-center gap-1 font-bold tabular">{money(o.total)} <ChevronRight size={16} className="text-sub" /></span>
              </div>
            </Link>
          </motion.li>
        ))}
      </ul>
    </div>
  )
}
