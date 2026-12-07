/* Автономный демо-режим: данные хранятся в localStorage браузера, сервер не нужен.
   Повторяет ключевые правила бэкенда (пересчёт цен, сроки, идемпотентность, переходы статусов). */
import catalog from '@shared/catalog.json'
import { kgPrice, quoteCustomCake } from '@/lib/pricing'
import { addDays, toIso } from '@/lib/format'
import {
  ApiError,
  type AdminOrder,
  type Api,
  type AppConfig,
  type Category,
  type ConstructorConfig,
  type Order,
  type OrderItem,
  type OrderStatus,
  type Product,
  type ShopSettings,
} from './types'

const KEY = 'ladushkoff-demo-db-v1'
const STATUSES: Record<OrderStatus, string> = {
  new: 'Новая',
  confirmed: 'Подтверждена',
  baking: 'Готовится',
  ready: 'Готова к выдаче',
  completed: 'Выдана',
  cancelled: 'Отменена',
}
const TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  new: ['confirmed', 'cancelled'],
  confirmed: ['baking', 'ready', 'cancelled'],
  baking: ['ready', 'cancelled'],
  ready: ['completed', 'cancelled'],
  completed: [],
  cancelled: [],
}

interface Db {
  categories: Category[]
  products: (Product & { is_deleted?: boolean })[]
  orders: (AdminOrder & { idempotency_key: string })[]
  settings: ShopSettings
  seq: { product: number; order: number; item: number }
}

const cfg = catalog.constructor as unknown as ConstructorConfig

function todayMsk(): string {
  // Москва = UTC+3 без перехода на летнее время
  return toIso(new Date(Date.now() + 3 * 3600_000))
}

function seed(): Db {
  const categories: Category[] = catalog.categories.map((c, i) => ({ id: i + 1, slug: c.slug, name: c.name, sort: c.sort }))
  const products: Product[] = catalog.products.map((p, i) => {
    const cat = categories.find((c) => c.slug === p.category)!
    return {
      id: i + 1,
      slug: p.slug,
      category_id: cat.id,
      category_slug: cat.slug,
      name: p.name,
      description: p.description,
      composition: p.composition ?? '',
      unit: p.unit as Product['unit'],
      price: p.price,
      weight: (p as { weight?: string }).weight ?? null,
      lead_days: p.lead_days,
      tags: p.tags,
      art: p.art as Product['art'],
      image_url: null,
      is_available: true,
      is_demo: true,
      sort: i,
    }
  })
  const db: Db = {
    categories,
    products,
    orders: [],
    settings: { delivery_enabled: false, accepting_orders: true },
    seq: { product: products.length, order: 0, item: 0 },
  }
  // Демо-заявки для статистики админ-панели
  const names = ['Анна (демо)', 'Мария (демо)', 'Игорь (демо)', 'Ольга (демо)', 'Дмитрий (демо)', 'Екатерина (демо)']
  const sts: OrderStatus[] = ['completed', 'completed', 'completed', 'ready', 'baking', 'confirmed', 'new', 'new', 'cancelled', 'completed']
  const flow: OrderStatus[] = ['new', 'confirmed', 'baking', 'ready', 'completed']
  const t = todayMsk()
  let r = 7
  const rnd = (n: number) => ((r = (r * 9301 + 49297) % 233280), Math.floor((r / 233280) * n))
  for (let n = 0; n < 10; n++) {
    const st = sts[n]
    const created = addDays(t, -rnd(10))
    const items: OrderItem[] = []
    const count = 1 + rnd(3)
    for (let k = 0; k < count; k++) {
      const p = products[rnd(products.length)]
      const w = p.unit === 'kg' ? [1.5, 2, 2.5][rnd(3)] : null
      const qty = p.unit === 'kg' ? 1 : 1 + rnd(4)
      const up = w ? kgPrice(p.price, w) : p.price
      items.push({ id: ++db.seq.item, product_id: p.id, kind: 'product', title: p.name, details: p.weight ?? '', unit_price: up, quantity: qty, weight_kg: w, line_total: up * qty, options: {} })
    }
    const chain = st === 'cancelled' ? (['new', 'cancelled'] as OrderStatus[]) : flow.slice(0, flow.indexOf(st) + 1)
    const id = ++db.seq.order
    db.orders.push({
      id,
      number: `LD-${1000 + id}`,
      idempotency_key: `seed-${n}`,
      status: st,
      status_label: STATUSES[st],
      customer_name: names[n % names.length],
      phone: `+7 900 000-00-${String(n).padStart(2, '0')}`,
      fulfillment: 'pickup',
      address: null,
      ready_date: addDays(created, 2),
      time_slot: '12:00–14:00',
      comment: 'Демонстрационная заявка',
      total: items.reduce((s, i) => s + i.line_total, 0),
      is_demo: true,
      created_at: `${created}T0${(n % 9) + 1}:15:00Z`,
      items,
      events: chain.map((s, k) => ({ status: s, created_at: `${created}T${String(9 + k * 2).padStart(2, '0')}:00:00Z` })),
      user_id: n < 3 ? 1 : 100 + n,
      username: null,
    })
  }
  return db
}

function load(): Db {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) return JSON.parse(raw) as Db
  } catch {
    /* повреждённые данные — пересоздаём */
  }
  const db = seed()
  save(db)
  return db
}

function save(db: Db) {
  try {
    localStorage.setItem(KEY, JSON.stringify(db))
  } catch {
    /* приватный режим браузера */
  }
}

const delay = <T,>(v: T, ms = 220): Promise<T> =>
  new Promise((res) => setTimeout(() => res(structuredClone(v)), ms))

const fail = (msg: string, status = 422): Promise<never> =>
  new Promise((_, rej) => setTimeout(() => rej(new ApiError(msg, status)), 200))

const ME_ID = 1
const visible = (db: Db) => db.products.filter((p) => !p.is_deleted).sort((a, b) => a.sort - b.sort)
const strip = ({ idempotency_key: _k, ...o }: Db['orders'][number]): AdminOrder => (void _k, o)
const asCustomer = (o: Db['orders'][number]): Order => {
  const { user_id: _u, username: _n, ...rest } = strip(o)
  void _u
  void _n
  return rest
}

function changeStatus(o: Db['orders'][number], st: OrderStatus): string | null {
  if (o.status === st) return null
  if (!TRANSITIONS[o.status].includes(st)) return `Нельзя перевести заявку из «${STATUSES[o.status]}» в «${STATUSES[st]}»`
  o.status = st
  o.status_label = STATUSES[st]
  o.events.push({ status: st, created_at: new Date().toISOString() })
  return null
}

export const mockApi: Api = {
  mode: 'mock',
  async config() {
    const db = load()
    const c: AppConfig = {
      mode: 'demo',
      shop: catalog.shop as AppConfig['shop'],
      time_slots: catalog.time_slots,
      kg_options: catalog.kg_options,
      booking_window_days: catalog.booking_window_days,
      constructor: cfg,
      statuses: STATUSES,
      today: todayMsk(),
      ...db.settings,
    }
    return delay(c, 120)
  },
  me: () => delay({ id: ME_ID, first_name: 'Гость', username: null, is_admin: true, via_telegram: false }, 50),
  categories: () => delay(load().categories, 80),
  async products(p) {
    let list = visible(load())
    if (p?.category) list = list.filter((x) => x.category_slug === p.category)
    if (p?.q) {
      const q = p.q.trim().toLocaleLowerCase('ru')
      list = list.filter((x) => `${x.name} ${x.description} ${x.tags.join(' ')}`.toLocaleLowerCase('ru').includes(q))
    }
    return delay(list)
  },
  async product(id) {
    const p = visible(load()).find((x) => String(x.id) === String(id) || x.slug === id)
    return p ? delay(p) : fail('Товар не найден', 404)
  },
  async createOrder(data) {
    const db = load()
    const existing = db.orders.find((o) => o.user_id === ME_ID && o.idempotency_key === data.idempotency_key)
    if (existing) return delay(asCustomer(existing))
    if (!db.settings.accepting_orders) return fail('Приём заявок временно приостановлен')
    if (data.fulfillment === 'delivery' && !db.settings.delivery_enabled) return fail('Доставка пока недоступна — выберите самовывоз')
    if (!catalog.time_slots.includes(data.time_slot)) return fail('Выберите интервал получения из списка')
    if (data.customer_name.trim().length < 2) return fail('Укажите имя')
    const digits = data.phone.replace(/\D/g, '')
    if (digits.length < 10 || digits.length > 15) return fail('Некорректный номер телефона')
    if (!data.items.length) return fail('Корзина пуста')
    let lead = 0
    const items: OrderItem[] = []
    for (const it of data.items) {
      if (it.custom) {
        let q
        try {
          q = quoteCustomCake(cfg, it.custom)
        } catch (e) {
          return fail((e as Error).message)
        }
        lead = Math.max(lead, cfg.lead_days)
        items.push({ id: ++db.seq.item, product_id: null, kind: 'custom', title: 'Торт по вашему дизайну', details: q.details, unit_price: q.price, quantity: it.quantity, weight_kg: q.weight, line_total: q.price * it.quantity, options: { ...it.custom } })
        continue
      }
      const p = db.products.find((x) => x.id === it.product_id)
      if (!p || p.is_deleted) return fail('Один из товаров больше не продаётся — обновите корзину')
      if (!p.is_available) return fail(`«${p.name}» сейчас нет в наличии`)
      if (p.unit === 'kg' && !(it.weight_kg && catalog.kg_options.includes(it.weight_kg))) return fail('Выберите вес торта из предложенных')
      const up = p.unit === 'kg' ? kgPrice(p.price, it.weight_kg!) : p.price
      lead = Math.max(lead, p.lead_days)
      items.push({ id: ++db.seq.item, product_id: p.id, kind: 'product', title: p.name, details: p.weight ?? '', unit_price: up, quantity: it.quantity, weight_kg: p.unit === 'kg' ? it.weight_kg! : null, line_total: up * it.quantity, options: {} })
    }
    const t = todayMsk()
    const earliest = addDays(t, lead)
    if (data.ready_date < earliest) return fail(`Ближайшая доступная дата для этого заказа — ${earliest.split('-').reverse().join('.')}`)
    if (data.ready_date > addDays(t, catalog.booking_window_days)) return fail('Заказ можно оформить не более чем на 30 дней вперёд')
    const id = ++db.seq.order
    const now = new Date().toISOString()
    const order = {
      id,
      number: `LD-${1000 + id}`,
      idempotency_key: data.idempotency_key,
      status: 'new' as OrderStatus,
      status_label: STATUSES.new,
      customer_name: data.customer_name.trim(),
      phone: data.phone.trim(),
      fulfillment: data.fulfillment,
      address: data.fulfillment === 'delivery' ? (data.address ?? null) : null,
      ready_date: data.ready_date,
      time_slot: data.time_slot,
      comment: data.comment.trim(),
      total: items.reduce((s, i) => s + i.line_total, 0),
      is_demo: true,
      created_at: now,
      items,
      events: [{ status: 'new' as OrderStatus, created_at: now }],
      user_id: ME_ID,
      username: null,
    }
    db.orders.push(order)
    save(db)
    return delay(asCustomer(order), 500)
  },
  myOrders: () => delay(load().orders.filter((o) => o.user_id === ME_ID).sort((a, b) => b.id - a.id).map(asCustomer)),
  async order(id) {
    const o = load().orders.find((x) => x.id === id && x.user_id === ME_ID)
    return o ? delay(asCustomer(o)) : fail('Заявка не найдена', 404)
  },
  async cancelOrder(id) {
    const db = load()
    const o = db.orders.find((x) => x.id === id && x.user_id === ME_ID)
    if (!o) return fail('Заявка не найдена', 404)
    if (o.status !== 'new') return fail('Заявку уже взяли в работу — для отмены свяжитесь с кондитерской', 409)
    changeStatus(o, 'cancelled')
    save(db)
    return delay(asCustomer(o))
  },
  admin: {
    async orders(p) {
      let list = [...load().orders].sort((a, b) => b.id - a.id)
      if (p?.status) list = list.filter((o) => o.status === p.status)
      if (p?.q) {
        const q = p.q.trim().toLocaleLowerCase('ru').replace('ld-', '')
        const d = q.replace(/\D/g, '')
        list = list.filter((o) => o.customer_name.toLocaleLowerCase('ru').includes(q) || o.number.toLowerCase().includes(q) || (d && o.phone.replace(/\D/g, '').includes(d)))
      }
      return delay(list.map(strip))
    },
    async order(id) {
      const o = load().orders.find((x) => x.id === id)
      return o ? delay(strip(o)) : fail('Заявка не найдена', 404)
    },
    async setStatus(id, status) {
      const db = load()
      const o = db.orders.find((x) => x.id === id)
      if (!o) return fail('Заявка не найдена', 404)
      const err = changeStatus(o, status)
      if (err) return fail(err, 409)
      save(db)
      return delay(strip(o))
    },
    products: () => delay(visible(load())),
    async createProduct(data) {
      const db = load()
      const cat = db.categories.find((c) => c.id === data.category_id)
      if (!cat) return fail('Категория не найдена')
      const id = ++db.seq.product
      const p: Product = {
        id,
        slug: `p-${id}`,
        category_id: cat.id,
        category_slug: cat.slug,
        name: data.name.trim(),
        description: data.description ?? '',
        composition: data.composition ?? '',
        unit: data.unit ?? 'pcs',
        price: data.price,
        weight: data.weight ?? null,
        lead_days: data.lead_days ?? 0,
        tags: data.tags ?? [],
        art: data.art && data.art.kind ? data.art : { kind: data.unit === 'kg' ? 'cake' : 'tart', bg: '#F1E4D3' },
        image_url: data.image_url ?? null,
        is_available: data.is_available ?? true,
        is_demo: true,
        sort: Math.max(0, ...db.products.map((x) => x.sort)) + 1,
      }
      db.products.push(p)
      save(db)
      return delay(p)
    },
    async updateProduct(id, data) {
      const db = load()
      const p = db.products.find((x) => x.id === id && !x.is_deleted)
      if (!p) return fail('Товар не найден', 404)
      if (data.price !== undefined && (!Number.isInteger(data.price) || data.price < 1)) return fail('Цена должна быть больше нуля')
      Object.assign(p, data)
      if (data.category_id) p.category_slug = db.categories.find((c) => c.id === data.category_id)?.slug ?? p.category_slug
      save(db)
      return delay(p)
    },
    async deleteProduct(id) {
      const db = load()
      const p = db.products.find((x) => x.id === id && !x.is_deleted)
      if (!p) return fail('Товар не найден', 404)
      p.is_deleted = true
      p.is_available = false
      save(db)
      return delay(undefined)
    },
    async upload(file) {
      if (file.size > 1024 * 1024) return fail('В демо-режиме без сервера — файлы до 1 МБ', 413)
      if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return fail('Поддерживаются только JPG, PNG и WebP', 415)
      const url = await new Promise<string>((res) => {
        const r = new FileReader()
        r.onload = () => res(String(r.result))
        r.readAsDataURL(file)
      })
      return { url }
    },
    async stats() {
      const db = load()
      const t = todayMsk()
      const paid = db.orders.filter((o) => o.status !== 'cancelled')
      const revenue = paid.reduce((s, o) => s + o.total, 0)
      const by = Object.fromEntries(Object.keys(STATUSES).map((s) => [s, db.orders.filter((o) => o.status === s).length])) as Record<OrderStatus, number>
      const top = new Map<string, number>()
      paid.forEach((o) => o.items.forEach((i) => top.set(i.title, (top.get(i.title) ?? 0) + i.quantity)))
      const prods = visible(db)
      return delay({
        orders_total: db.orders.length,
        orders_today: db.orders.filter((o) => o.created_at.slice(0, 10) === t).length,
        active: by.new + by.confirmed + by.baking + by.ready,
        new: by.new,
        revenue,
        avg_check: paid.length ? Math.round(revenue / paid.length) : 0,
        by_status: by,
        per_day: Array.from({ length: 14 }, (_, i) => {
          const d = addDays(t, i - 13)
          return { date: d, count: db.orders.filter((o) => o.created_at.slice(0, 10) === d).length }
        }),
        top_products: [...top.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([title, qty]) => ({ title, qty })),
        products_total: prods.length,
        products_unavailable: prods.filter((p) => !p.is_available).length,
        users_total: new Set(db.orders.map((o) => o.user_id)).size,
      })
    },
    settings: () => delay(load().settings),
    async patchSettings(data) {
      const db = load()
      db.settings = { ...db.settings, ...Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined)) }
      save(db)
      return delay(db.settings)
    },
  },
}

export function resetMockDb() {
  localStorage.removeItem(KEY)
}
