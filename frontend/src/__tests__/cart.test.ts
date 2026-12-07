import { beforeEach, describe, expect, it } from 'vitest'
import catalog from '@shared/catalog.json'
import type { AppConfig, Product } from '@/api/types'
import { cartLines, linesTotal, maxLead } from '@/lib/cartLines'
import { cartCount, useCart } from '@/store/cart'

const product = (over: Partial<Product>): Product => ({
  id: 1, slug: 'x', category_id: 1, category_slug: 'cakes', name: 'Медовик', description: '', composition: '', unit: 'kg', price: 2100,
  weight: null, lead_days: 2, tags: [], art: { kind: 'cake' }, image_url: null, is_available: true, is_demo: true, sort: 0, ...over,
})
const cfg = { constructor: catalog.constructor } as unknown as AppConfig

describe('cart store', () => {
  beforeEach(() => useCart.getState().clear())

  it('объединяет одинаковые позиции и ограничивает количество', () => {
    const p = product({ id: 7, unit: 'pcs', price: 190, lead_days: 0 })
    useCart.getState().addProduct(p, 2, null)
    useCart.getState().addProduct(p, 30, null)
    expect(useCart.getState().items).toHaveLength(1)
    expect(useCart.getState().items[0].qty).toBe(20)
  })

  it('разный вес торта — разные позиции; qty=0 удаляет', () => {
    const p = product({})
    useCart.getState().addProduct(p, 1, 1.5)
    useCart.getState().addProduct(p, 1, 2)
    expect(useCart.getState().items).toHaveLength(2)
    useCart.getState().setQty(useCart.getState().items[0].key, 0)
    expect(cartCount(useCart.getState().items)).toBe(1)
  })

  it('cartLines: актуальная цена из каталога, недоступные не считаются, срок по максимуму', () => {
    useCart.getState().addProduct(product({}), 1, 1.5)
    useCart.getState().addProduct(product({ id: 2, unit: 'pcs', price: 100, lead_days: 0 }), 3, null)
    useCart.getState().addCustom({ size: 's1', sponge: 'vanilla', filling: 'strawberry', coating: 'cream', decor: [], inscription: '' }, 2200, '')
    const fresh = [product({ price: 2000 }), product({ id: 2, unit: 'pcs', price: 100, is_available: false })]
    const lines = cartLines(useCart.getState().items, fresh, cfg)
    expect(lines.map((l) => l.total)).toEqual([3000, 300, 2200])
    expect(linesTotal(lines)).toBe(5200)
    expect(maxLead(lines)).toBe(3)
  })
})
