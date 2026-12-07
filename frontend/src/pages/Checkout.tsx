import { useMutation, useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import { motion } from 'framer-motion'
import { Clock, Loader2, MapPin, Store, Truck } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { api, ApiError, type Fulfillment, type OrderIn } from '@/api'
import { useConfig, useProducts } from '@/api/hooks'
import { toast } from '@/components/toast'
import { DemoNotice, PageHeader, Price, Segmented, Skeleton } from '@/components/ui'
import { cartLines, linesTotal, maxLead } from '@/lib/cartLines'
import { addDays, dayParts, longDate, money } from '@/lib/format'
import { closingConfirmation, haptic, tgUser } from '@/lib/telegram'
import { uid } from '@/lib/uid'
import { validatePhone } from '@/lib/validate'
import { useCart } from '@/store/cart'
import { usePrefs } from '@/store/prefs'

export default function Checkout() {
  const items = useCart((s) => s.items)
  const clear = useCart((s) => s.clear)
  const prefs = usePrefs()
  const { data: cfg } = useConfig()
  const { data: products } = useProducts()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const submitted = useRef(false)
  const idemKey = useRef(uid()) // один ключ на попытку оформления — повторное нажатие не создаст дубль

  const [fulfillment, setFulfillment] = useState<Fulfillment>('pickup')
  const [address, setAddress] = useState('')
  const [date, setDate] = useState('')
  const [slot, setSlot] = useState('')
  const [name, setName] = useState(prefs.name || tgUser()?.first_name || '')
  const [phone, setPhone] = useState(prefs.phone)
  const [comment, setComment] = useState('')
  const [consent, setConsent] = useState(false)
  const [touched, setTouched] = useState(false)

  const lines = cartLines(items, products, cfg)
  const total = linesTotal(lines)
  const lead = maxLead(lines)
  const days = useMemo(() => {
    if (!cfg) return []
    const first = addDays(cfg.today, lead)
    return Array.from({ length: 14 }, (_, i) => addDays(first, i))
  }, [cfg, lead])

  useEffect(() => {
    if (days.length && (!date || !days.includes(date))) setDate(days[0])
  }, [days, date])

  useEffect(() => {
    closingConfirmation(true)
    return () => closingConfirmation(false)
  }, [])

  const mutation = useMutation({
    mutationFn: (data: OrderIn) => api.createOrder(data),
    onSuccess: (order) => {
      haptic.success()
      submitted.current = true // до clear(): иначе пустая корзина вызовет редирект в /cart
      prefs.setContact(name.trim(), phone.trim())
      clear()
      idemKey.current = uid()
      qc.invalidateQueries({ queryKey: ['orders'] })
      navigate(`/orders/${order.id}?new=1`, { replace: true })
    },
    onError: (e) => {
      haptic.error()
      toast(e instanceof ApiError ? e.message : 'Не удалось отправить заявку', 'error')
    },
  })

  if (!items.length && !submitted.current) return <Navigate to="/cart" replace />
  if (!cfg) return <div className="space-y-4 pt-16"><Skeleton className="h-24" /><Skeleton className="h-40" /></div>

  const errors = {
    name: name.trim().length < 2 ? 'Укажите имя' : '',
    phone: !validatePhone(phone) ? 'Укажите телефон, например +7 900 123-45-67' : '',
    address: fulfillment === 'delivery' && address.trim().length < 5 ? 'Укажите адрес доставки' : '',
    slot: !slot ? 'Выберите время' : '',
    consent: !consent ? 'Нужно согласие' : '',
  }
  const valid = Object.values(errors).every((e) => !e)

  const submit = () => {
    setTouched(true)
    if (!valid) {
      haptic.error()
      toast(Object.values(errors).find(Boolean)!, 'error')
      return
    }
    mutation.mutate({
      idempotency_key: idemKey.current,
      customer_name: name.trim(),
      phone: phone.trim(),
      fulfillment,
      address: fulfillment === 'delivery' ? address.trim() : null,
      ready_date: date,
      time_slot: slot,
      comment: comment.trim(),
      items: items.map((i) =>
        i.type === 'custom'
          ? { custom: i.config, quantity: i.qty }
          : { product_id: i.productId, quantity: i.qty, ...(i.weightKg ? { weight_kg: i.weightKg } : {}) },
      ),
    })
  }

  const err = (k: keyof typeof errors) => touched && errors[k] ? <p className="mt-1.5 text-[12.5px] font-medium text-berry">{errors[k]}</p> : null

  return (
    <div className="pb-36">
      <PageHeader title="Оформление" subtitle="Демо-заявка · без оплаты" />

      <section className="mb-6">
        <h2 className="label">Получение</h2>
        <Segmented<Fulfillment>
          value={fulfillment}
          onChange={setFulfillment}
          options={[
            { value: 'pickup', label: <span className="inline-flex items-center gap-1.5"><Store size={16} /> Самовывоз</span> },
            { value: 'delivery', label: <span className="inline-flex items-center gap-1.5"><Truck size={16} /> Доставка</span>, disabled: !cfg.delivery_enabled },
          ]}
        />
        {fulfillment === 'pickup' ? (
          <div className="mt-3 flex items-start gap-3 rounded-2xl bg-muted p-3.5 text-[14px]">
            <MapPin size={18} className="mt-0.5 shrink-0 text-accent" />
            <span>{cfg.shop.city}, {cfg.shop.address} <span className="text-sub">({cfg.shop.district})</span></span>
          </div>
        ) : (
          <div className="mt-3">
            <input value={address} onChange={(e) => setAddress(e.target.value.slice(0, 300))} placeholder="Улица, дом, квартира, подъезд" className="field" aria-label="Адрес доставки" autoComplete="street-address" />
            {err('address')}
          </div>
        )}
        {!cfg.delivery_enabled && <p className="mt-2 text-[12.5px] text-sub">Доставка появится после согласования условий с кондитерской.</p>}
      </section>

      <section className="mb-6">
        <h2 className="label">Дата</h2>
        <div className="no-scrollbar -mx-5 flex gap-2 overflow-x-auto px-5 pb-1" role="radiogroup" aria-label="Дата получения">
          {days.map((d) => {
            const p = dayParts(d)
            const on = d === date
            return (
              <button key={d} role="radio" aria-checked={on} onClick={() => { haptic.select(); setDate(d) }} className={clsx('flex h-[74px] w-[58px] shrink-0 flex-col items-center justify-center rounded-2xl border transition active:scale-95', on ? 'border-accent bg-accent text-accent-ink' : 'border-line bg-surface')}>
                <span className={clsx('text-[11px] font-semibold uppercase', on ? 'text-accent-ink/80' : p.weekend ? 'text-berry' : 'text-sub')}>{p.weekday}</span>
                <span className="text-[21px] font-extrabold leading-tight">{p.day}</span>
                <span className={clsx('text-[11px]', on ? 'text-accent-ink/80' : 'text-sub')}>{p.month}</span>
              </button>
            )
          })}
        </div>
        {lead > 0 && <p className="mt-2 text-[12.5px] text-sub">Ближайшая дата с учётом времени приготовления: {longDate(days[0])}.</p>}
      </section>

      <section className="mb-6">
        <h2 className="label flex items-center gap-1.5">Время <span className="normal-case tracking-normal text-sub/70">· демо-интервалы</span></h2>
        <div className="grid grid-cols-3 gap-2">
          {cfg.time_slots.map((s) => (
            <button key={s} onClick={() => { haptic.select(); setSlot(s) }} aria-pressed={slot === s} className={clsx('flex h-12 items-center justify-center gap-1 rounded-2xl border text-[13.5px] font-semibold transition active:scale-95', slot === s ? 'border-accent bg-accent text-accent-ink' : 'border-line bg-surface')}>
              <Clock size={13} className="opacity-60" />{s}
            </button>
          ))}
        </div>
        {err('slot')}
      </section>

      <section className="mb-6 space-y-3">
        <h2 className="label">Контакты</h2>
        <div>
          <input value={name} onChange={(e) => setName(e.target.value.slice(0, 60))} placeholder="Имя" aria-label="Имя" autoComplete="given-name" className="field" />
          {err('name')}
        </div>
        <div>
          <input value={phone} onChange={(e) => setPhone(e.target.value.replace(/[^\d+\-()\s]/g, '').slice(0, 20))} placeholder="+7 900 123-45-67" aria-label="Телефон" inputMode="tel" autoComplete="tel" className="field" />
          {err('phone')}
        </div>
        <textarea value={comment} onChange={(e) => setComment(e.target.value.slice(0, 500))} rows={3} placeholder="Комментарий: пожелания к оформлению, аллергии…" aria-label="Комментарий" className="field resize-none" />
      </section>

      <section className="card mb-5 p-4">
        <h2 className="mb-3 text-[15px] font-bold">Ваш заказ</h2>
        <ul className="mb-3 space-y-1.5 text-[14px]">
          {lines.map(({ item, total: t }) => (
            <li key={item.key} className="flex gap-3">
              <span className="flex-1 text-ink/85">{item.title}{item.type === 'product' && item.weightKg ? `, ${String(item.weightKg).replace('.', ',')} кг` : ''} <span className="text-sub">× {item.qty}</span></span>
              <span className="tabular">{money(t)}</span>
            </li>
          ))}
        </ul>
        <div className="flex items-center justify-between border-t border-line pt-3 text-[16px] font-bold">
          <span>Итого</span>
          <Price value={total} />
        </div>
      </section>

      <label className="mb-5 flex cursor-pointer items-start gap-3 text-[13px] leading-snug text-sub">
        <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-[rgb(var(--accent))]" />
        <span>Согласен(на) на обработку имени и телефона только для связи по этой заявке.</span>
      </label>
      {err('consent')}
      <DemoNotice className="mt-3" />

      <div className="pb-safe fixed inset-x-0 bottom-0 z-40 border-t border-line/70 bg-surface/92 backdrop-blur-xl">
        <div className="mx-auto max-w-md px-5 py-3">
          <motion.button whileTap={{ scale: 0.98 }} onClick={submit} disabled={mutation.isPending} className="btn-primary w-full justify-between px-6">
            <span className="inline-flex items-center gap-2">
              {mutation.isPending && <Loader2 size={18} className="animate-spin" />}
              {mutation.isPending ? 'Отправляем…' : 'Отправить демо-заявку'}
            </span>
            <span className="tabular">{money(total)}</span>
          </motion.button>
        </div>
      </div>
    </div>
  )
}
