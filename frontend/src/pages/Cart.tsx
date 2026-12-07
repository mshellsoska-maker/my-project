import { AnimatePresence, motion } from 'framer-motion'
import { ArrowRight, ShoppingBag, Trash2 } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { useConfig, useProducts } from '@/api/hooks'
import { ProductArt } from '@/components/art/ProductArt'
import { CakeBuilderArt } from '@/components/art/CakeBuilderArt'
import { Empty, PageHeader, Price, Stepper } from '@/components/ui'
import { cartLines, linesTotal } from '@/lib/cartLines'
import { kg, money, plural } from '@/lib/format'
import { haptic } from '@/lib/telegram'
import { useCart } from '@/store/cart'

export default function Cart() {
  const items = useCart((s) => s.items)
  const setQty = useCart((s) => s.setQty)
  const remove = useCart((s) => s.remove)
  const clear = useCart((s) => s.clear)
  const { data: cfg } = useConfig()
  const { data: products } = useProducts()
  const navigate = useNavigate()
  const lines = cartLines(items, products, cfg)
  const total = linesTotal(lines)
  const count = items.reduce((s, i) => s + i.qty, 0)
  const hasUnavailable = lines.some((l) => !l.available)

  if (!items.length)
    return (
      <div>
        <PageHeader title="Корзина" back={false} />
        <Empty
          icon={<ShoppingBag size={30} />}
          title="Корзина пуста"
          text="Загляните в каталог или соберите торт в конструкторе."
          action={
            <Link to="/catalog" className="btn-primary px-7">
              В каталог <ArrowRight size={18} />
            </Link>
          }
        />
      </div>
    )

  return (
    <div className="pb-44">
      <PageHeader
        title="Корзина"
        subtitle={`${count} ${plural(count, ['позиция', 'позиции', 'позиций'])}`}
        back={false}
        right={
          <button onClick={() => { haptic.tap(); clear() }} className="text-sm font-semibold text-sub active:text-berry">
            Очистить
          </button>
        }
      />
      <ul className="space-y-3">
        <AnimatePresence initial={false}>
          {lines.map(({ item, total: lineTotal, unitPrice, available }) => (
            <motion.li key={item.key} layout initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, x: -40, height: 0, marginTop: 0 }} className="card flex gap-3 overflow-hidden p-3">
              <div className="h-[92px] w-[92px] shrink-0 overflow-hidden rounded-2xl">
                {item.type === 'custom' ? (
                  cfg ? <div className="h-full w-full bg-[#F1E2CD]"><CakeBuilderArt cfg={cfg.constructor} value={item.config} /></div> : null
                ) : (
                  <Link to={`/product/${item.productId}`}><ProductArt art={item.art} imageUrl={item.imageUrl} alt={item.title} className="h-full w-full" /></Link>
                )}
              </div>
              <div className="flex min-w-0 flex-1 flex-col">
                <div className="flex items-start gap-2">
                  <h3 className="flex-1 text-[15px] font-semibold leading-tight">{item.title}</h3>
                  <button aria-label="Удалить" onClick={() => { haptic.tap(); remove(item.key) }} className="-mr-1 -mt-1 grid h-8 w-8 place-items-center rounded-full text-sub active:bg-muted">
                    <Trash2 size={16} />
                  </button>
                </div>
                <p className="mb-2 line-clamp-2 text-[12.5px] leading-snug text-sub">
                  {item.type === 'custom' ? item.details : item.unit === 'kg' && item.weightKg ? `${kg(item.weightKg)} · ${money(unitPrice)}` : money(unitPrice)}
                </p>
                {!available && <p className="mb-1 text-[12.5px] font-semibold text-berry">Сейчас нет в наличии</p>}
                <div className="mt-auto flex items-center justify-between">
                  <Stepper size="sm" value={item.qty} min={0} onChange={(v) => setQty(item.key, v)} />
                  <span className={available ? 'text-[15px] font-bold tabular' : 'text-[15px] font-bold text-sub line-through'}>{money(lineTotal)}</span>
                </div>
              </div>
            </motion.li>
          ))}
        </AnimatePresence>
      </ul>

      <div className="mt-5 rounded-3xl bg-muted p-4 text-[14px]">
        <div className="mb-1 flex justify-between"><span className="text-sub">Товары</span><Price value={total} /></div>
        <div className="flex justify-between"><span className="text-sub">Самовывоз</span><span>бесплатно</span></div>
        <p className="mt-3 text-[12.5px] leading-relaxed text-sub">Итоговую стоимость и детали подтвердит кондитерская. Оплата в демо-версии не принимается.</p>
      </div>

      <div className="fixed inset-x-0 bottom-[calc(64px+env(safe-area-inset-bottom))] z-30 px-5 pb-3">
        <button disabled={hasUnavailable || total === 0} onClick={() => navigate('/checkout')} className="btn-primary mx-auto flex w-full max-w-md justify-between px-6">
          <span>{hasUnavailable ? 'Уберите недоступные позиции' : 'Оформить'}</span>
          {!hasUnavailable && <span className="tabular">{money(total)}</span>}
        </button>
      </div>
    </div>
  )
}
