export function money(v: number): string {
  return `${Math.round(v).toLocaleString('ru-RU').replace(/\u00a0/g, '\u202f')}\u00a0₽`
}

export function kg(v: number): string {
  return `${String(v).replace('.', ',')} кг`
}

const MONTHS_GEN = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря']
const MONTHS_SHORT = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек']
const WEEKDAYS = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб']
const WEEKDAYS_FULL = ['воскресенье', 'понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота']

/** ISO-дата (YYYY-MM-DD) → Date в полдень UTC, чтобы не зависеть от часового пояса устройства. */
export function parseDay(iso: string): Date {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d, 12))
}

export function toIso(d: Date): string {
  return d.toISOString().slice(0, 10)
}

export function addDays(iso: string, n: number): string {
  const d = parseDay(iso)
  d.setUTCDate(d.getUTCDate() + n)
  return toIso(d)
}

export function dayParts(iso: string) {
  const d = parseDay(iso)
  return {
    day: d.getUTCDate(),
    month: MONTHS_SHORT[d.getUTCMonth()],
    weekday: WEEKDAYS[d.getUTCDay()],
    weekend: d.getUTCDay() === 0 || d.getUTCDay() === 6,
  }
}

export function longDate(iso: string): string {
  const d = parseDay(iso)
  return `${d.getUTCDate()} ${MONTHS_GEN[d.getUTCMonth()]}, ${WEEKDAYS_FULL[d.getUTCDay()]}`
}

export function dateTime(isoDateTime: string): string {
  const d = new Date(isoDateTime)
  return d.toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
}

export function plural(n: number, forms: [string, string, string]): string {
  const a = Math.abs(n) % 100
  const b = a % 10
  if (a > 10 && a < 20) return forms[2]
  if (b > 1 && b < 5) return forms[1]
  if (b === 1) return forms[0]
  return forms[2]
}

export function relativeDay(iso: string, today: string): string {
  if (iso === today) return 'Сегодня'
  if (iso === addDays(today, 1)) return 'Завтра'
  return longDate(iso)
}
