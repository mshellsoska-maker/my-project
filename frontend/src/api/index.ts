import { httpApi } from './http'
import { mockApi } from './mock'
import type { Api } from './types'

export const api: Api = import.meta.env.VITE_API_MODE === 'mock' ? mockApi : httpApi
export * from './types'
