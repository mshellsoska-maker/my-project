import { useMutation, useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import type { MeDTO } from '@parallel/shared';
import { ApiError, api, get } from './api';
import { useStore } from './store';
import { haptic } from './telegram';

export const useApi = <T,>(path: string | null, opts: { refetchInterval?: number; key?: QueryKey } = {}) =>
  useQuery({ queryKey: opts.key ?? [path], queryFn: () => get<T>(path!), enabled: !!path, refetchInterval: opts.refetchInterval, staleTime: 5_000, retry: 1 });

export async function refreshMe() {
  const me = await get<MeDTO>('/me');
  useStore.getState().setMe(me);
  return me;
}

/** Mutation with optimistic-free, server-confirmed result, error toast and cache refresh. */
export function useAction<T = unknown, V = unknown>(method: string, path: string | ((v: V) => string), opts: { invalidate?: QueryKey[]; ok?: string | ((r: T) => string); idempotent?: boolean; refreshMe?: boolean } = {}) {
  const qc = useQueryClient();
  const { t } = useTranslation();
  const toast = useStore((s) => s.toast);
  return useMutation({
    mutationFn: (vars: V) => api<T>(method, typeof path === 'function' ? path(vars) : path, method === 'GET' || method === 'DELETE' ? undefined : (vars ?? {}), { idempotent: opts.idempotent }),
    onSuccess: async (r) => {
      haptic.ok();
      if (opts.ok) toast(typeof opts.ok === 'function' ? opts.ok(r) : opts.ok, 'ok');
      for (const k of opts.invalidate ?? []) await qc.invalidateQueries({ queryKey: k });
      if (opts.refreshMe !== false) await refreshMe().catch(() => undefined);
    },
    onError: (e) => {
      haptic.err();
      const code = e instanceof ApiError ? e.code : 'generic';
      const known = t(`errors.${code}`, { defaultValue: '' });
      toast(known || (e as Error).message || t('errors.generic'), 'err');
    },
  });
}
