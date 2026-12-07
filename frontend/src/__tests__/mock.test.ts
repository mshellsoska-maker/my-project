import { beforeEach, describe, expect, it } from 'vitest'
import { mockApi, resetMockDb } from '@/api/mock'
import { addDays } from '@/lib/format'

describe('mock API (автономная демо-сборка)', () => {
  beforeEach(() => resetMockDb())

  it('создаёт заявку с серверным пересчётом и не дублирует по ключу', async () => {
    const cfg = await mockApi.config()
    const products = await mockApi.products({ category: 'pastry' })
    const eclair = products.find((p) => p.slug === 'eclair-vanilla')!
    const payload = {
      idempotency_key: 'test-key-123', customer_name: 'Ира', phone: '+7 999 123-45-67', fulfillment: 'pickup' as const,
      ready_date: cfg.today, time_slot: cfg.time_slots[0], comment: '', items: [{ product_id: eclair.id, quantity: 2 }],
    }
    const o1 = await mockApi.createOrder(payload)
    const o2 = await mockApi.createOrder(payload)
    expect(o1.id).toBe(o2.id)
    expect(o1.total).toBe(380)
    const mine = await mockApi.myOrders()
    expect(mine.filter((o) => o.id === o1.id)).toHaveLength(1)
  })

  it('проверяет срок изготовления и доставку', async () => {
    const cfg = await mockApi.config()
    const cake = (await mockApi.products({ category: 'cakes' }))[0]
    const base = { customer_name: 'Ира', phone: '+7 999 123-45-67', time_slot: cfg.time_slots[0], comment: '' }
    await expect(mockApi.createOrder({ ...base, idempotency_key: 'k1-aaaaaa', fulfillment: 'pickup', ready_date: cfg.today, items: [{ product_id: cake.id, quantity: 1, weight_kg: 1.5 }] })).rejects.toThrow(/Ближайшая/)
    await expect(mockApi.createOrder({ ...base, idempotency_key: 'k2-aaaaaa', fulfillment: 'delivery', address: 'ул. Тест, 1', ready_date: addDays(cfg.today, 3), items: [{ product_id: cake.id, quantity: 1, weight_kg: 1.5 }] })).rejects.toThrow(/Доставка/)
  })

  it('админ: переходы статусов, цена, удаление', async () => {
    const orders = await mockApi.admin.orders({ status: 'new' })
    expect(orders.length).toBeGreaterThan(0)
    await expect(mockApi.admin.setStatus(orders[0].id, 'completed')).rejects.toThrow(/Нельзя/)
    expect((await mockApi.admin.setStatus(orders[0].id, 'confirmed')).status).toBe('confirmed')
    const p = (await mockApi.admin.products())[0]
    expect((await mockApi.admin.updateProduct(p.id, { price: 999 })).price).toBe(999)
    await mockApi.admin.deleteProduct(p.id)
    expect((await mockApi.products()).some((x) => x.id === p.id)).toBe(false)
    const stats = await mockApi.admin.stats()
    expect(stats.per_day).toHaveLength(14)
  })
})
