import { describe, expect, it } from 'vitest'
import catalog from '@shared/catalog.json'
import cases from '@shared/pricing_cases.json'
import type { ConstructorConfig, CustomCake } from '@/api/types'
import { kgPrice, quoteCustomCake, round10 } from '@/lib/pricing'

const cfg = catalog.constructor as unknown as ConstructorConfig

describe('pricing (общие кейсы с бэкендом)', () => {
  it.each(cases.custom)('конструктор: $price ₽', (c) => {
    expect(quoteCustomCake(cfg, c.input as CustomCake).price).toBe(c.price)
  })
  it.each(cases.kg)('торт на вес: $price × $weight', (c) => {
    expect(kgPrice(c.price, c.weight)).toBe(c.unit_price)
  })
  it('round10 = округление половины вверх, как в Python', () => {
    expect([4, 5, 14.9, 4625, 0].map(round10)).toEqual([0, 10, 10, 4630, 0])
  })
  it('ошибки на неизвестных опциях и длинной надписи', () => {
    const base = cases.custom[0].input as CustomCake
    expect(() => quoteCustomCake(cfg, { ...base, size: 'nope' })).toThrow()
    expect(() => quoteCustomCake(cfg, { ...base, inscription: 'x'.repeat(31) })).toThrow()
  })
})
