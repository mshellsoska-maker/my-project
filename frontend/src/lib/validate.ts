const PHONE_RE = /^\+?[0-9\s\-()]{10,20}$/

/** Та же проверка, что на сервере (backend/app/schemas.py). */
export function validatePhone(v: string): boolean {
  const digits = v.replace(/\D/g, '')
  return PHONE_RE.test(v.trim()) && digits.length >= 10 && digits.length <= 15
}
