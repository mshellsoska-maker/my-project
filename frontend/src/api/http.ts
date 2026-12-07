import { initData } from '@/lib/telegram'
import { ApiError, type Api } from './types'

const BASE = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '') ?? ''

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers)
  const auth = initData()
  if (auth) headers.set('Authorization', `tma ${auth}`)
  if (init.body && !(init.body instanceof FormData)) headers.set('Content-Type', 'application/json')
  let res: Response
  try {
    res = await fetch(`${BASE}${path}`, { ...init, headers })
  } catch {
    throw new ApiError('Нет соединения с сервером. Проверьте интернет и попробуйте ещё раз.', 0)
  }
  if (res.status === 204) return undefined as T
  const body = await res.json().catch(() => ({}))
  if (!res.ok) {
    const msg = typeof body?.detail === 'string' ? body.detail : 'Что-то пошло не так. Попробуйте ещё раз.'
    throw new ApiError(msg, res.status)
  }
  return body as T
}

const qs = (p?: Record<string, string | undefined>) => {
  const e = Object.entries(p ?? {}).filter(([, v]) => v) as [string, string][]
  return e.length ? '?' + new URLSearchParams(e).toString() : ''
}

const json = (method: string, data: unknown): RequestInit => ({ method, body: JSON.stringify(data) })

export const httpApi: Api = {
  mode: 'http',
  config: () => request('/api/config'),
  me: () => request('/api/me'),
  categories: () => request('/api/categories'),
  products: (p) => request(`/api/products${qs(p)}`),
  product: (id) => request(`/api/products/${id}`),
  createOrder: (data) => request('/api/orders', json('POST', data)),
  myOrders: () => request('/api/orders'),
  order: (id) => request(`/api/orders/${id}`),
  cancelOrder: (id) => request(`/api/orders/${id}/cancel`, { method: 'POST' }),
  admin: {
    orders: (p) => request(`/api/admin/orders${qs(p)}`),
    order: (id) => request(`/api/admin/orders/${id}`),
    setStatus: (id, status) => request(`/api/admin/orders/${id}/status`, json('PATCH', { status })),
    products: () => request('/api/admin/products'),
    createProduct: (data) => request('/api/admin/products', json('POST', data)),
    updateProduct: (id, data) => request(`/api/admin/products/${id}`, json('PATCH', data)),
    deleteProduct: (id) => request(`/api/admin/products/${id}`, { method: 'DELETE' }),
    upload: (file) => {
      const fd = new FormData()
      fd.append('file', file)
      return request('/api/admin/upload', { method: 'POST', body: fd })
    },
    stats: () => request('/api/admin/stats'),
    settings: () => request('/api/admin/settings'),
    patchSettings: (data) => request('/api/admin/settings', json('PATCH', data)),
  },
}
