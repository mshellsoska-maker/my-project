import { describe, expect, it } from 'vitest'
import { addDays, dayParts, kg, money, plural, relativeDay } from '@/lib/format'
import { validatePhone } from '@/lib/validate'

describe('format', () => {
  it('money', () => {
    expect(money(12500)).toBe('12 500 ₽')
    expect(money(190)).toBe('190 ₽')
  })
  it('kg', () => expect(kg(1.5)).toBe('1,5 кг'))
  it('addDays через границу месяца и года', () => {
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02')
    expect(addDays('2027-03-01', -1)).toBe('2027-02-28')
  })
  it('dayParts', () => expect(dayParts('2026-12-07')).toEqual({ day: 7, month: 'дек', weekday: 'пн', weekend: false }))
  it('relativeDay', () => {
    expect(relativeDay('2026-12-07', '2026-12-07')).toBe('Сегодня')
    expect(relativeDay('2026-12-08', '2026-12-07')).toBe('Завтра')
    expect(relativeDay('2026-12-12', '2026-12-07')).toBe('12 декабря, суббота')
  })
  it('plural', () => {
    expect([1, 2, 5, 11, 21, 22].map((n) => plural(n, ['позиция', 'позиции', 'позиций']))).toEqual(['позиция', 'позиции', 'позиций', 'позиций', 'позиция', 'позиции'])
  })
  it('validatePhone', () => {
    expect(validatePhone('+7 999 123-45-67')).toBe(true)
    expect(validatePhone('89991234567')).toBe(true)
    expect(validatePhone('12345')).toBe(false)
    expect(validatePhone('+7 abc')).toBe(false)
  })
})
