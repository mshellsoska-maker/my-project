import { useQuery } from '@tanstack/react-query'
import { api } from './index'

export const useConfig = () => useQuery({ queryKey: ['config'], queryFn: api.config, staleTime: 5 * 60_000 })
export const useMe = () => useQuery({ queryKey: ['me'], queryFn: api.me, staleTime: 10 * 60_000 })
export const useCategories = () => useQuery({ queryKey: ['categories'], queryFn: api.categories, staleTime: 10 * 60_000 })
export const useProducts = (p?: { category?: string; q?: string }) =>
  useQuery({ queryKey: ['products', p ?? {}], queryFn: () => api.products(p), staleTime: 60_000 })
export const useProduct = (id: string | undefined) =>
  useQuery({ queryKey: ['product', id], queryFn: () => api.product(id!), enabled: Boolean(id) })
export const useMyOrders = () => useQuery({ queryKey: ['orders'], queryFn: api.myOrders, refetchInterval: 30_000 })
export const useOrder = (id: number) =>
  useQuery({ queryKey: ['order', id], queryFn: () => api.order(id), refetchInterval: 20_000, enabled: id > 0 })
