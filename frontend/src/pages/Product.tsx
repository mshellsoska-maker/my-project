import clsx from 'clsx'
import { motion } from 'framer-motion'
import { CalendarClock, ChevronLeft, Heart, ShoppingBag } from 'lucide-react'
import { useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useConfig, useProduct } from '@/api/hooks'
import { ProductArt } from '@/components/art/ProductArt'
import { toast } from '@/components/toast'
import { DemoNotice, ErrorBox, Price, Skeleton, Stepper } from '@/components/ui'
import { addDays, kg, money, relativeDay } from '@/lib/format'
import { kgPrice } from '@/lib/pricing'
import { haptic, isTelegram } from '@/lib/telegram'
import { useCart } from '@/store/cart'
import { usePrefs } from '@/store/prefs'

const servings = (w: number) => `${Math.round(w * 4)}–${Math.round(w * 6)} порций`

export default function ProductPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { data: p, isLoading, error, refetch } = useProduct(id)
  const { data: cfg } = useConfig()
  const add = useCart((s) => s.addProduct)
  const fav = usePrefs((s) => (p ? s.favorites.includes(p.id) : false))
  const toggleFav = usePrefs((s) => s.toggleFavorite)
  const [qty, setQty] = useState(1)
  const [weight, setWeight] = useState<number>(1.5)

  if (isLoading)
    return (
      <div className="-mx-5">
        <Skeleton className="aspect-square rounded-none" />
        <div className="space-y-3 p-5">
          <Skeleton className="h-8 w-2/3" />
          <Skeleton className="h-20" />
        </div>
      </div>
    )
  if (error || !p) return <div className="pt-20"><ErrorBox error={error ?? new Error('Товар не найден')} onRetry={() => refetch()} /></div>

  const unitPrice = p.unit === 'kg' ? kgPrice(p.price, weight) : p.price
  const total = unitPrice * qty
  const kgOptions = cfg?.kg_options ?? [1, 1.5, 2, 2.5, 3]

  const onAdd = () => {
    add(p, qty, p.unit === 'kg' ? weight : null)
    haptic.success()
    toast('Добавлено в корзину')
    navigate(-1)
  }

  return (
    <div className="-mx-5 pb-32">
      <div className="relative">
        <motion.div initial={{ scale: 1.04, opacity: 0.6 }} animate={{ scale: 1, opacity: 1 }} transition={{ duration: 0.5 }}>
          <ProductArt art={p.art} imageUrl={p.image_url} alt={p.name} className="aspect-square rounded-b-[40px]" />
        </motion.div>
        <div className="absolute inset-x-0 top-0 flex justify-between p-4 pt-[max(env(safe-area-inset-top),16px)]">
          {!isTelegram() ? (
            <button aria-label="Назад" onClick={() => navigate(-1)} className="grid h-11 w-11 place-items-center rounded-full bg-surface/90 shadow-card backdrop-blur active:scale-95">
              <ChevronLeft size={22} />
            </button>
          ) : (
            <span />
          )}
          <button
            aria-label={fav ? 'Убрать из избранного' : 'В избранное'}
            aria-pressed={fav}
            onClick={() => {
              haptic.tap()
              toggleFav(p.id)
            }}
            className="grid h-11 w-11 place-items-center rounded-full bg-surface/90 shadow-card backdrop-blur active:scale-90"
          >
            <Heart size={20} className={fav ? 'text-berry' : ''} fill={fav ? 'currentColor' : 'none'} />
          </button>
        </div>
        {!p.image_url && <span className="absolute bottom-4 right-6 rounded-full bg-surface/80 px-2.5 py-1 text-[10.5px] font-semibold text-sub backdrop-blur">демо-иллюстрация</span>}
      </div>

      <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.08 }} className="px-5 pt-5">
        <div className="mb-1 flex flex-wrap items-center gap-2 text-[12px] font-bold uppercase tracking-[0.12em] text-caramel">
          {p.tags.map((t) => (
            <span key={t}>{t}</span>
          ))}
        </div>
        <h1 className="h-display mb-2 text-[36px]">{p.name}</h1>
        <div className="mb-4 flex items-center gap-3 text-lg font-bold">
          {p.unit === 'kg' ? <Price value={p.price} suffix=" за кг" /> : <Price value={p.price} />}
          {p.weight && <span className="text-sm font-medium text-sub">· {p.weight}</span>}
        </div>
        <p className="mb-5 text-[15.5px] leading-relaxed text-ink/85">{p.description}</p>

        {p.unit === 'kg' && (
          <section className="mb-5">
            <h2 className="label">Вес торта</h2>
            <div className="grid grid-cols-5 gap-2">
              {kgOptions.map((w) => (
                <button
                  key={w}
                  onClick={() => {
                    haptic.select()
                    setWeight(w)
                  }}
                  className={clsx('h-12 rounded-2xl border text-sm font-bold transition active:scale-95', weight === w ? 'border-accent bg-accent text-accent-ink' : 'border-line bg-surface')}
                >
                  {String(w).replace('.', ',')}
                </button>
              ))}
            </div>
            <p className="mt-2 text-[13px] text-sub">
              {kg(weight)} — примерно {servings(weight)}
            </p>
          </section>
        )}

        {cfg && (
          <div className="mb-5 flex items-center gap-3 rounded-2xl bg-muted px-4 py-3 text-[14px]">
            <CalendarClock size={19} className="shrink-0 text-accent" />
            <span>
              {p.lead_days === 0 ? 'Можно забрать сегодня' : `Ближайшая дата получения — ${relativeDay(addDays(cfg.today, p.lead_days), cfg.today).toLowerCase()}`}
              <span className="text-sub"> (демо-срок)</span>
            </span>
          </div>
        )}

        {p.composition && (
          <section className="mb-5">
            <h2 className="label">Состав</h2>
            <p className="text-[14.5px] leading-relaxed text-sub">{p.composition}</p>
          </section>
        )}
        <DemoNotice />
      </motion.div>

      <div className="pb-safe fixed inset-x-0 bottom-0 z-40 border-t border-line/70 bg-surface/92 backdrop-blur-xl">
        <div className="mx-auto flex max-w-md items-center gap-3 px-5 py-3">
          {p.is_available ? (
            <>
              <Stepper value={qty} onChange={setQty} />
              <button onClick={onAdd} className="btn-primary h-14 flex-1 text-[15px]">
                <ShoppingBag size={19} /> {money(total)}
              </button>
            </>
          ) : (
            <button disabled className="btn-primary flex-1">Нет в наличии</button>
          )}
        </div>
      </div>
    </div>
  )
}
