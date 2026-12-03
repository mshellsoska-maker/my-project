import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowDownToLine, ArrowUpFromLine, Briefcase, Store, TrendingUp } from 'lucide-react';
import { WAGE_PM } from '@parallel/shared';
import { useAction, useApi } from '../lib/hooks';
import { nameOf } from '../lib/names';
import { useStore } from '../lib/store';
import { Btn, Card, Empty, Input, ItemIcon, Row, Spinner, fmt } from '../ui/kit';

interface BusinessInfo {
  buildingId: number;
  type: string;
  level: number;
  ownerType: string;
  owner: { name: string; publicId?: string; orgId?: number } | null;
  price: number | null;
  wagePm: number | null;
  professions: string[];
  example: { revenue: number; tax: number; wage: number; profit: number };
  taxBp: number;
  mine: boolean;
  salePrice?: number | null;
  till?: number;
  minTill?: number;
  today?: { shifts: number; workers: number; revenue: number; tax: number; wages: number; profit: number };
  working?: number;
  held?: number;
}

const pct = (pm: number) => `${Math.round(pm / 10)}%`;

/** The business side of a building card: buy it, or run it (till, wages, sale, upgrade). */
export function BusinessPanel({ id }: { id: number }) {
  const { t } = useTranslation();
  const q = useApi<{ business: BusinessInfo | null }>(`/buildings/${id}/business`);
  const inv = [[`/buildings/${id}/business`], [`/world/buildings/${id}`], ['/business/market'], ['/properties']];
  const buy = useAction('POST', `/buildings/${id}/buy`, { invalidate: inv, idempotent: true, ok: t('biz.bought') });
  const b = q.data?.business;
  if (!b) return null;
  const forSale = b.price !== null && !b.mine;
  return (
    <Card className="mt-3">
      <div className="mb-2 flex items-center gap-2">
        <Briefcase size={16} className="text-reward" />
        <span className="flex-1 text-sm font-bold">{t('biz.title')}</span>
        {b.wagePm !== null && <span className="chip pl-2 text-[11px] text-success">{t('biz.wageChip', { pct: pct(b.wagePm) })}</span>}
      </div>
      <p className="mb-2 text-[12.5px] leading-snug text-white/65">{t('biz.about', { jobs: b.professions.map(nameOf).join(', ') })}</p>
      <ExampleSplit b={b} />
      {forSale && (
        <div className="mt-3 flex items-center gap-2">
          <div className="flex-1">
            <div className="text-[11px] uppercase tracking-wider text-muted">{b.owner ? t('biz.soldBy', { name: b.owner.name }) : t('biz.fromCity')}</div>
            <div className="text-lg font-extrabold text-gold">{fmt(b.price!)} PC</div>
          </div>
          <Btn tone="gold" disabled={buy.isPending} onClick={() => buy.mutate({} as never)}>
            {t('biz.buy')}
          </Btn>
        </div>
      )}
      {b.mine && <OwnerControls b={b} />}
    </Card>
  );
}

function ExampleSplit({ b }: { b: BusinessInfo }) {
  const { t } = useTranslation();
  const e = b.example;
  return (
    <div className="rounded-[12px] bg-white/[0.04] px-3 py-2 text-[12px]">
      <div className="mb-1 text-[10.5px] font-bold uppercase tracking-wider text-muted">{t('biz.perShift')}</div>
      <Row label={t('biz.revenue')} value={<span className="text-success">+{e.revenue}</span>} />
      <Row label={t('biz.tax', { pct: `${b.taxBp / 100}%` })} value={<span className="text-coral">−{e.tax}</span>} />
      <Row label={t('biz.wage')} value={<span className="text-coral">−{e.wage}</span>} />
      <Row label={t('biz.profit')} value={<b className={e.profit >= 0 ? 'text-gold' : 'text-coral'}>{e.profit >= 0 ? '+' : ''}{e.profit}</b>} />
    </div>
  );
}

function OwnerControls({ b }: { b: BusinessInfo }) {
  const { t } = useTranslation();
  const id = b.buildingId;
  const inv = [[`/buildings/${id}/business`], ['/business/market']];
  const [amount, setAmount] = useState('1000');
  const [wage, setWage] = useState(b.wagePm ?? WAGE_PM.default);
  const [sale, setSale] = useState(String(b.salePrice ?? ''));
  useEffect(() => setWage(b.wagePm ?? WAGE_PM.default), [b.wagePm]);
  const till = useAction<unknown, { action: 'deposit' | 'withdraw'; amount: number }>('POST', `/buildings/${id}/till`, { invalidate: inv, idempotent: true, ok: '✓' });
  const terms = useAction<unknown, { wagePm?: number; salePrice?: number | null }>('PUT', `/buildings/${id}/business`, { invalidate: inv, ok: t('biz.saved') });
  const cost = useApi<{ level: number; max: number; pc: number; items: Record<string, number> }>(`/buildings/${id}/upgrade-cost`);
  const upgrade = useAction('POST', `/buildings/${id}/upgrade`, { invalidate: [...inv, [`/buildings/${id}/upgrade-cost`], [`/world/buildings/${id}`]], idempotent: true, ok: t('biz.upgraded') });
  const n = Number(amount);
  const low = (b.till ?? 0) < (b.minTill ?? 0);
  return (
    <div className="mt-3 space-y-3">
      <div className="rounded-[14px] border border-white/8 p-3">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-bold uppercase tracking-wider text-muted">{t('biz.till')}</span>
          <b className="text-lg text-gold">{fmt(b.till ?? 0)} PC</b>
        </div>
        {!!b.held && <div className="text-[11px] text-white/50">{t('biz.held', { n: b.working, pc: fmt(b.held) })}</div>}
        {low && <div className="mt-1 rounded-lg bg-coral/15 px-2 py-1 text-[11.5px] text-coral">{t('biz.lowTill', { pc: fmt(b.minTill ?? 0) })}</div>}
        <div className="mt-2 flex gap-2">
          <Input inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, '').slice(0, 9))} aria-label={t('biz.amount')} />
          <Btn small tone="mint" disabled={!n || till.isPending} onClick={() => till.mutate({ action: 'deposit', amount: n })}>
            <ArrowDownToLine size={14} /> {t('biz.deposit')}
          </Btn>
          <Btn small tone="ghost" disabled={!n || till.isPending} onClick={() => till.mutate({ action: 'withdraw', amount: n })}>
            <ArrowUpFromLine size={14} /> {t('biz.withdraw')}
          </Btn>
        </div>
      </div>
      {b.today && (
        <div className="rounded-[14px] border border-white/8 p-3 text-[12.5px]">
          <div className="mb-1 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-muted">
            <TrendingUp size={13} /> {t('biz.today')}
          </div>
          <Row label={t('biz.shifts')} value={`${b.today.shifts} · ${t('biz.workers', { n: b.today.workers })}`} />
          <Row label={t('biz.revenue')} value={`+${fmt(b.today.revenue)}`} />
          <Row label={t('biz.taxShort')} value={`−${fmt(b.today.tax)}`} />
          <Row label={t('biz.wages')} value={`−${fmt(b.today.wages)}`} />
          <Row label={t('biz.profit')} value={<b className={b.today.profit >= 0 ? 'text-gold' : 'text-coral'}>{fmt(b.today.profit)}</b>} />
        </div>
      )}
      <div className="rounded-[14px] border border-white/8 p-3">
        <div className="flex items-center justify-between text-sm">
          <span>{t('biz.wageRate')}</span>
          <b>{pct(wage)}</b>
        </div>
        <input type="range" className="w-full accent-[#22d3ee]" min={WAGE_PM.min} max={WAGE_PM.max} step={50} value={wage} onChange={(e) => setWage(Number(e.target.value))} aria-label={t('biz.wageRate')} />
        <p className="text-[11px] text-white/50">{t('biz.wageHint')}</p>
        <Btn small className="mt-2 w-full" disabled={wage === b.wagePm || terms.isPending} onClick={() => terms.mutate({ wagePm: wage })}>
          {t('biz.saveWage')}
        </Btn>
      </div>
      {cost.data && cost.data.level < cost.data.max && (
        <div className="rounded-[14px] border border-white/8 p-3">
          <div className="text-sm font-semibold">{t('biz.upgradeTo', { n: cost.data.level + 1 })}</div>
          <p className="text-[11px] text-white/50">{t('biz.upgradeHint')}</p>
          <div className="my-2 flex flex-wrap items-center gap-2 text-[12px]">
            <span className="chip pl-2 text-gold">{fmt(cost.data.pc)} PC</span>
            {Object.entries(cost.data.items).map(([k, v]) => (
              <span key={k} className="chip gap-1 pl-1">
                <ItemIcon id={k} size={18} /> ×{v}
              </span>
            ))}
          </div>
          <Btn small tone="gold" className="w-full" disabled={upgrade.isPending} onClick={() => upgrade.mutate({} as never)}>
            {t('biz.upgrade')}
          </Btn>
        </div>
      )}
      <div className="rounded-[14px] border border-white/8 p-3">
        <div className="text-sm font-semibold">{b.salePrice ? t('biz.onSale', { pc: fmt(b.salePrice) }) : t('biz.sell')}</div>
        <p className="text-[11px] text-white/50">{t('biz.sellHint')}</p>
        <div className="mt-2 flex gap-2">
          <Input inputMode="numeric" placeholder="PC" value={sale} onChange={(e) => setSale(e.target.value.replace(/\D/g, '').slice(0, 9))} aria-label={t('biz.salePrice')} />
          <Btn small disabled={!Number(sale) || terms.isPending} onClick={() => terms.mutate({ salePrice: Number(sale) })}>
            {t('biz.list')}
          </Btn>
          {!!b.salePrice && (
            <Btn small tone="ghost" disabled={terms.isPending} onClick={() => terms.mutate({ salePrice: null })}>
              {t('biz.unlist')}
            </Btn>
          )}
        </div>
      </div>
    </div>
  );
}

/** Businesses for sale: from the city and from other players. */
export function BusinessMarketScreen() {
  const { t } = useTranslation();
  const open = useStore((s) => s.open);
  const q = useApi<{ items: { id: number; type: string; name: string | null; level: number; price: number; fromPlayer: boolean }[]; maxOwned: number }>('/business/market');
  if (!q.data) return <Spinner />;
  return (
    <>
      <p className="mb-3 text-[13px] leading-snug text-white/65">{t('biz.marketHint', { n: q.data.maxOwned })}</p>
      {q.data.items.length === 0 && <Empty />}
      {q.data.items.map((r) => (
        <Card key={r.id} className="mb-2 flex items-center gap-3" onClick={() => open({ kind: 'building', id: r.id })}>
          <Store size={20} className="shrink-0 text-accent" />
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-bold">{r.name ?? nameOf(r.type)}</div>
            <div className="text-[11.5px] text-muted">
              {t('common.lv', { n: r.level })} · {r.fromPlayer ? t('biz.fromPlayer') : t('biz.fromCity')}
            </div>
          </div>
          <b className="text-gold">{fmt(r.price)} PC</b>
        </Card>
      ))}
    </>
  );
}
