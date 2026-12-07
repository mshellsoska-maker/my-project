import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, ApiError, type ShopSettings } from '@/api'
import { useConfig } from '@/api/hooks'
import { toast } from '@/components/toast'
import { DemoNotice, Skeleton } from '@/components/ui'
import { Toggle } from './shared'

export default function AdminSettings() {
  const qc = useQueryClient()
  const { data: cfg } = useConfig()
  const { data, isLoading } = useQuery({ queryKey: ['admin', 'settings'], queryFn: api.admin.settings })
  const patch = useMutation({
    mutationFn: (d: Partial<ShopSettings>) => api.admin.patchSettings(d),
    onSuccess: (s) => {
      qc.setQueryData(['admin', 'settings'], s)
      qc.invalidateQueries({ queryKey: ['config'] })
      toast('Настройки сохранены')
    },
    onError: (e) => toast(e instanceof ApiError ? e.message : 'Ошибка', 'error'),
  })
  if (isLoading || !data) return <Skeleton className="h-40" />
  const rows: { key: keyof ShopSettings; title: string; text: string }[] = [
    { key: 'accepting_orders', title: 'Приём заявок', text: 'Выключите, если временно не принимаете заказы.' },
    { key: 'delivery_enabled', title: 'Доставка', text: 'Включайте после согласования условий доставки. Пока выключено — доступен только самовывоз.' },
  ]
  return (
    <div className="space-y-4">
      <ul className="card divide-y divide-line">
        {rows.map((r) => (
          <li key={r.key} className="flex items-center gap-4 p-4">
            <div className="flex-1">
              <div className="font-semibold">{r.title}</div>
              <div className="text-[13px] leading-snug text-sub">{r.text}</div>
            </div>
            <Toggle on={data[r.key]} label={r.title} disabled={patch.isPending} onChange={(v) => patch.mutate({ [r.key]: v })} />
          </li>
        ))}
      </ul>
      <div className="card p-4 text-[14px]">
        <div className="mb-1 font-semibold">Режим работы</div>
        <p className="text-sub">
          {cfg?.mode === 'demo' ? 'DEMO — заявки помечаются как демонстрационные, реальные платежи отключены.' : 'PRODUCTION'}
          {api.mode === 'mock' && ' Данные хранятся только в этом браузере (автономная демо-сборка).'}
        </p>
      </div>
      <DemoNotice />
    </div>
  )
}
