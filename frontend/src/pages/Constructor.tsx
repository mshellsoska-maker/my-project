import clsx from 'clsx'
import { AnimatePresence, motion } from 'framer-motion'
import { Check, ShoppingBag, Sparkles } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useConfig } from '@/api/hooks'
import type { CustomCake, Option } from '@/api/types'
import { CakeBuilderArt, CakeSlice } from '@/components/art/CakeBuilderArt'
import { toast } from '@/components/toast'
import { ErrorBox, PageHeader, Skeleton } from '@/components/ui'
import { money } from '@/lib/format'
import { quoteCustomCake } from '@/lib/pricing'
import { haptic } from '@/lib/telegram'
import { useCart } from '@/store/cart'

const INITIAL: CustomCake = { size: 's15', sponge: 'vanilla', filling: 'strawberry', coating: 'cream', decor: ['berries'], inscription: '' }

function Section({ n, title, hint, children }: { n: number; title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="mb-7">
      <div className="mb-3 flex items-baseline gap-2.5">
        <span className="font-display text-[22px] font-semibold italic text-caramel">{String(n).padStart(2, '0')}</span>
        <h2 className="h-display text-[24px]">{title}</h2>
        {hint && <span className="ml-auto text-[12px] text-sub">{hint}</span>}
      </div>
      {children}
    </section>
  )
}

const extra = (o: Option) => (o.extra_per_kg ? `+${o.extra_per_kg} ₽/кг` : 'базовый')

function Swatches({ options, value, onPick }: { options: Option[]; value: string; onPick(id: string): void }) {
  return (
    <div className="no-scrollbar -mx-5 flex gap-2.5 overflow-x-auto px-5 pb-1">
      {options.map((o) => {
        const on = value === o.id
        return (
          <button key={o.id} onClick={() => onPick(o.id)} aria-pressed={on} className={clsx('flex w-[104px] shrink-0 flex-col items-start rounded-2xl border bg-surface p-3 text-left transition active:scale-95', on ? 'border-accent ring-1 ring-accent' : 'border-line')}>
            <span className="relative mb-2.5 h-9 w-9 rounded-full shadow-inner ring-1 ring-black/5" style={{ background: o.color }}>
              {on && (
                <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }} className="absolute -right-1 -top-1 grid h-5 w-5 place-items-center rounded-full bg-accent text-accent-ink">
                  <Check size={12} strokeWidth={3} />
                </motion.span>
              )}
            </span>
            <span className="text-[13.5px] font-semibold leading-tight">{o.label}</span>
            <span className="mt-0.5 text-[11.5px] text-sub">{extra(o)}</span>
          </button>
        )
      })}
    </div>
  )
}

export default function Constructor() {
  const { data: cfg, error, refetch } = useConfig()
  const [cake, setCake] = useState<CustomCake>(INITIAL)
  const addCustom = useCart((s) => s.addCustom)
  const navigate = useNavigate()
  const quote = useMemo(() => (cfg ? quoteCustomCake(cfg.constructor, cake) : null), [cfg, cake])

  if (error) return <div className="pt-20"><ErrorBox error={error} onRetry={() => refetch()} /></div>
  if (!cfg || !quote) return <div className="space-y-4 pt-16"><Skeleton className="h-72" /><Skeleton className="h-24" /><Skeleton className="h-24" /></div>

  const c = cfg.constructor
  const set = <K extends keyof CustomCake>(k: K, v: CustomCake[K]) => {
    haptic.select()
    setCake((s) => ({ ...s, [k]: v }))
  }
  const toggleDecor = (id: string) => set('decor', cake.decor.includes(id) ? cake.decor.filter((d) => d !== id) : [...cake.decor, id])
  const sponge = c.sponges.find((s) => s.id === cake.sponge)!
  const filling = c.fillings.find((s) => s.id === cake.filling)!

  const onAdd = () => {
    addCustom({ ...cake, inscription: cake.inscription.trim() }, quote.price, quote.details)
    haptic.success()
    toast('Торт добавлен в корзину')
    setCake(INITIAL)
    navigate('/cart')
  }

  return (
    <div className="pb-36">
      <PageHeader title="Свой торт" subtitle={`Демо-конструктор · готовим от ${c.lead_days} дней`} back={false} />

      <div className="relative -mx-5 mb-6 overflow-hidden px-5">
        <div className="relative overflow-hidden rounded-4xl bg-[radial-gradient(110%_90%_at_50%_25%,#FFF8EE_0%,#F1E2CD_60%,#E6D2B8_100%)] dark:bg-[radial-gradient(110%_90%_at_50%_25%,#3A2B21_0%,#241A14_70%)]">
          <motion.div key={cake.size + cake.coating} initial={{ scale: 0.96, opacity: 0.6 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: 'spring', stiffness: 260, damping: 22 }} className="mx-auto aspect-[1.1] max-w-[360px]">
            <CakeBuilderArt cfg={c} value={cake} />
          </motion.div>
          <div className="absolute left-4 top-4 w-[64px] rounded-2xl bg-surface/85 p-1.5 shadow-card backdrop-blur" title="Срез: бисквит и начинка">
            <div className="h-[44px]">
              <CakeSlice sponge={sponge.color ?? '#F0D29A'} filling={filling.color ?? '#E2526A'} cream="#FBF4EA" />
            </div>
            <div className="mt-0.5 text-center text-[9.5px] font-semibold text-sub">в разрезе</div>
          </div>
          <div className="absolute right-4 top-4 rounded-2xl bg-surface/85 px-3 py-2 text-right shadow-card backdrop-blur">
            <div className="text-[10px] font-bold uppercase tracking-wider text-sub">итого · демо</div>
            <AnimatePresence mode="popLayout">
              <motion.div key={quote.price} initial={{ y: 8, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: -8, opacity: 0 }} className="text-lg font-extrabold tabular">
                {money(quote.price)}
              </motion.div>
            </AnimatePresence>
          </div>
        </div>
      </div>

      <Section n={1} title="Размер">
        <div className="grid grid-cols-3 gap-2.5">
          {c.sizes.map((s) => (
            <button key={s.id} onClick={() => set('size', s.id)} aria-pressed={cake.size === s.id} className={clsx('rounded-2xl border px-2 py-3 text-center transition active:scale-95', cake.size === s.id ? 'border-accent bg-accent text-accent-ink' : 'border-line bg-surface')}>
              <div className="text-[17px] font-extrabold">{s.label}</div>
              <div className={clsx('text-[11.5px]', cake.size === s.id ? 'text-accent-ink/80' : 'text-sub')}>{s.serves}</div>
              {s.tiers > 1 && <div className={clsx('text-[11px] font-semibold', cake.size === s.id ? 'text-accent-ink/90' : 'text-caramel')}>2 яруса</div>}
            </button>
          ))}
        </div>
      </Section>

      <Section n={2} title="Бисквит">
        <Swatches options={c.sponges} value={cake.sponge} onPick={(v) => set('sponge', v)} />
      </Section>

      <Section n={3} title="Начинка">
        <Swatches options={c.fillings} value={cake.filling} onPick={(v) => set('filling', v)} />
      </Section>

      <Section n={4} title="Покрытие">
        <Swatches options={c.coatings} value={cake.coating} onPick={(v) => set('coating', v)} />
      </Section>

      <Section n={5} title="Декор" hint="можно несколько">
        <div className="flex flex-wrap gap-2">
          {c.decor.map((d) => {
            const on = cake.decor.includes(d.id)
            return (
              <button key={d.id} onClick={() => toggleDecor(d.id)} aria-pressed={on} className={clsx('chip h-11', on && 'chip-on')}>
                {on ? <Check size={15} strokeWidth={3} /> : <Sparkles size={14} />}
                {d.label}
                <span className={clsx('text-[12px] font-medium', on ? 'text-accent-ink/80' : 'text-sub/80')}>+{d.price} ₽</span>
              </button>
            )
          })}
        </div>
      </Section>

      <Section n={6} title="Надпись" hint={`+${c.inscription_price} ₽`}>
        <div className="relative">
          <input
            value={cake.inscription}
            onChange={(e) => setCake((s) => ({ ...s, inscription: e.target.value.slice(0, c.inscription_max) }))}
            placeholder="Например: С днём рождения, Лиза!"
            aria-label="Надпись на торте"
            className="field pr-16"
            maxLength={c.inscription_max}
          />
          <span className="absolute right-4 top-1/2 -translate-y-1/2 text-[12px] text-sub tabular">{cake.inscription.length}/{c.inscription_max}</span>
        </div>
        <p className="mt-2 text-[12.5px] text-sub">Пожелания к оформлению можно оставить в комментарии при оформлении заказа.</p>
      </Section>

      <div className="fixed inset-x-0 bottom-[calc(64px+env(safe-area-inset-bottom))] z-30 px-5 pb-3">
        <div className="mx-auto flex max-w-md items-center gap-3 rounded-3xl border border-line/70 bg-surface/95 p-2 pl-4 shadow-lift backdrop-blur-xl">
          <div className="min-w-0 flex-1">
            <div className="text-[11px] font-semibold text-sub">{c.sizes.find((s) => s.id === cake.size)?.label} · демо-цена</div>
            <div className="text-[19px] font-extrabold tabular">{money(quote.price)}</div>
          </div>
          <button onClick={onAdd} className="btn-primary h-12 px-5 text-[15px]">
            <ShoppingBag size={18} /> В корзину
          </button>
        </div>
      </div>
    </div>
  )
}
