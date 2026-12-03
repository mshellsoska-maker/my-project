import { useTranslation } from 'react-i18next';
import { DoorOpen, Home } from 'lucide-react';
import { useApi } from '../lib/hooks';
import { nameOf } from '../lib/names';
import { useStore } from '../lib/store';
import { Btn, Card, Empty, Spinner, fmt } from '../ui/kit';

interface MyHome {
  buildingId: number;
  unit: number;
  type: string;
  name: string | null;
  level: number;
  renovation: number;
  regenPct: number;
}
interface ForSale {
  id: number;
  type: string;
  name: string | null;
  kind: 'house' | 'apartment';
  price: number;
  free: number;
  units: number;
}

/** My home(s) and homes for sale from the city. */
export function HomesScreen() {
  const { t } = useTranslation();
  const open = useStore((s) => s.open);
  const mine = useApi<{ homes: MyHome[] }>('/homes/mine');
  const market = useApi<{ items: ForSale[] }>('/homes/market');
  if (!mine.data || !market.data) return <Spinner />;
  return (
    <>
      <div className="mb-2 text-[11px] font-bold uppercase tracking-wider text-muted">{t('homes.mine')}</div>
      {mine.data.homes.length === 0 && <p className="mb-3 text-[13px] leading-snug text-white/65">{t('homes.none')}</p>}
      {mine.data.homes.map((h) => (
        <Card key={`${h.buildingId}:${h.unit}`} className="mb-2">
          <div className="flex items-center gap-3">
            <Home size={22} className="shrink-0 text-success" />
            <div className="min-w-0 flex-1">
              <div className="truncate font-bold">
                {h.name ?? nameOf(h.type)}
                {h.unit ? ` · ${t('interior.apt', { n: h.unit })}` : ''}
              </div>
              <div className="text-[11.5px] text-muted">
                {t('interior.level')} {h.level}/5 · {t(`interior.tier.${h.renovation}`)} · {t('interior.regen')} +{h.regenPct}%
              </div>
            </div>
            <Btn small onClick={() => open({ kind: 'interior', id: h.buildingId, unit: h.unit })}>
              <DoorOpen size={15} /> {t('homes.enter')}
            </Btn>
          </div>
        </Card>
      ))}
      <div className="mb-2 mt-4 text-[11px] font-bold uppercase tracking-wider text-muted">{t('homes.forSale')}</div>
      <p className="mb-2 text-[12.5px] leading-snug text-white/60">{t('homes.forSaleHint')}</p>
      {market.data.items.length === 0 && <Empty />}
      {market.data.items.map((r) => (
        <Card key={r.id} className="mb-2 flex items-center gap-3" onClick={() => open({ kind: 'interior', id: r.id })}>
          <Home size={20} className="shrink-0 text-accent" />
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-bold">{r.name ?? nameOf(r.type)}</div>
            <div className="text-[11.5px] text-muted">{r.kind === 'house' ? t('homes.house') : t('homes.apartments', { n: r.free })}</div>
          </div>
          <b className="text-gold">{fmt(r.price)} PC</b>
        </Card>
      ))}
    </>
  );
}
