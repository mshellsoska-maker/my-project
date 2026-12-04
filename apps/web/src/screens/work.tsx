import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { type AssemblePayload, type CashierPayload, type DeliverPayload, type LoadPayload, type RegisterPayload, type RoutePayload, type SchedulePayload, type SequencePayload, type SortPayload, type StockPayload } from '@parallel/game-engine';
import { AssembleTask, DeliverTask, LoadTask, RegisterTask, ScheduleTask, StockTask } from './jobtasks';
import { getProfession, type ShiftTaskDTO, type TaskKind } from '@parallel/shared';
import { serverNow } from '../lib/api';
import { refreshMe, useAction, useApi } from '../lib/hooks';
import { useQueryClient } from '@tanstack/react-query';
import { ApiError, post } from '../lib/api';
import { haptic } from '../lib/telegram';
import { nameOf } from '../lib/names';
import { bus, useStore } from '../lib/store';
import { Bar, Btn, Card, Empty, ItemIcon, Sheet, Spinner, duration, fmt } from '../ui/kit';

const BIN_COLORS = ['#fb7185', '#34d399', '#fbbf24', '#6366f1'];
const SHAPES = ['●', '■', '▲', '◆', '★', '⬟'];

function SortTask({ p, onAnswer }: { p: SortPayload; onAnswer: (a: number[]) => void }) {
  const [ans, setAns] = useState<number[]>([]);
  const i = ans.length;
  useEffect(() => {
    if (i === p.items.length) onAnswer(ans);
  }, [i, ans, p.items.length, onAnswer]);
  const it = p.items[i];
  return (
    <div className="text-center">
      <div className="mb-3 text-sm text-white/60">
        {Math.min(i + 1, p.items.length)} / {p.items.length}
      </div>
      {it ? (
        <div className="mx-auto mb-4 flex h-20 w-20 items-center justify-center rounded-2xl bg-white/10 text-5xl" style={{ color: BIN_COLORS[it.cat] }}>
          {SHAPES[it.shape]}
        </div>
      ) : (
        <div className="mb-4 text-4xl">✓</div>
      )}
      <div className="grid grid-cols-4 gap-2">
        {Array.from({ length: p.bins }, (_, b) => (
          <button key={b} disabled={!it} onClick={() => setAns([...ans, b])} className="h-16 rounded-2xl text-2xl font-black text-ink active:scale-95" style={{ background: BIN_COLORS[b] }}>
            ▣
          </button>
        ))}
      </div>
    </div>
  );
}

function RouteTask({ p, onAnswer }: { p: RoutePayload; onAnswer: (a: number[]) => void }) {
  const [order, setOrder] = useState<number[]>([]);
  useEffect(() => {
    if (order.length === p.stops.length) onAnswer(order);
  }, [order, p.stops.length, onAnswer]);
  const cell = 100 / p.grid;
  const pts = [p.depot, ...order.map((i) => p.stops[i]!)];
  return (
    <div className="relative mx-auto aspect-square w-full max-w-xs rounded-2xl bg-[#2f6b3a]" style={{ backgroundImage: 'linear-gradient(#ffffff14 1px, transparent 1px), linear-gradient(90deg, #ffffff14 1px, transparent 1px)', backgroundSize: `${cell}% ${cell}%` }}>
      <svg className="absolute inset-0 h-full w-full" viewBox="0 0 100 100">
        <polyline fill="none" stroke="#fbbf24" strokeWidth="1.5" points={pts.map(([x, y]) => `${(x + 0.5) * cell},${(y + 0.5) * cell}`).join(' ')} />
      </svg>
      <div className="absolute flex h-7 w-7 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-lg bg-white text-sm" style={{ left: `${(p.depot[0] + 0.5) * cell}%`, top: `${(p.depot[1] + 0.5) * cell}%` }}>
        🏭
      </div>
      {p.stops.map(([x, y], i) => {
        const k = order.indexOf(i);
        return (
          <button key={i} disabled={k >= 0} onClick={() => setOrder([...order, i])} className={`absolute flex h-8 w-8 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full text-sm font-bold ${k >= 0 ? 'bg-gold text-ink' : 'bg-coral text-white'}`} style={{ left: `${(x + 0.5) * cell}%`, top: `${(y + 0.5) * cell}%` }}>
            {k >= 0 ? k + 1 : '📦'}
          </button>
        );
      })}
    </div>
  );
}

function CashierTask({ p, onAnswer }: { p: CashierPayload; onAnswer: (a: number[]) => void }) {
  const { t } = useTranslation();
  const [total, setTotal] = useState('');
  const [change, setChange] = useState('');
  return (
    <div>
      <Card className="mb-3 font-mono text-sm">
        {p.lines.map((l, i) => (
          <div key={i} className="flex justify-between">
            <span>
              #{l.product + 1} × {l.qty}
            </span>
            <span>{l.price}</span>
          </div>
        ))}
        <div className="mt-2 flex justify-between border-t border-white/10 pt-2 font-bold">
          <span>Paid</span>
          <span>{p.paid}</span>
        </div>
      </Card>
      <div className="mb-2 grid grid-cols-2 gap-2">
        <input inputMode="numeric" placeholder={t('common.total')} value={total} onChange={(e) => setTotal(e.target.value.replace(/\D/g, ''))} className="rounded-xl bg-white/10 px-3 py-2" />
        <input inputMode="numeric" placeholder="Change" value={change} onChange={(e) => setChange(e.target.value.replace(/\D/g, ''))} className="rounded-xl bg-white/10 px-3 py-2" />
      </div>
      <Btn className="w-full" disabled={!total || !change} onClick={() => onAnswer([Number(total), Number(change)])}>
        {t('common.done')}
      </Btn>
    </div>
  );
}

function SequenceTask({ p, onAnswer }: { p: SequencePayload; onAnswer: (a: number[]) => void }) {
  const [show, setShow] = useState(-1);
  const [ans, setAns] = useState<number[]>([]);
  useEffect(() => {
    let i = 0;
    const id = setInterval(() => {
      setShow(i < p.sequence.length ? p.sequence[i]! : -2);
      i++;
      if (i > p.sequence.length) clearInterval(id);
    }, 650);
    return () => clearInterval(id);
  }, [p.sequence]);
  useEffect(() => {
    if (ans.length === p.sequence.length) onAnswer(ans);
  }, [ans, p.sequence.length, onAnswer]);
  const ready = show === -2;
  return (
    <div className="mx-auto grid max-w-[15rem] grid-cols-3 gap-2">
      {Array.from({ length: p.size * p.size }, (_, i) => (
        <button key={i} disabled={!ready} onClick={() => setAns([...ans, i])} className={`aspect-square rounded-2xl transition ${show === i ? 'scale-95 bg-gold' : 'bg-white/10'} active:bg-accent`} />
      ))}
    </div>
  );
}

export function TaskGame({ kind, payload, onAnswer }: { kind: TaskKind; payload: unknown; onAnswer: (a: number[]) => void }) {
  if (kind === 'sort') return <SortTask p={payload as SortPayload} onAnswer={onAnswer} />;
  if (kind === 'route') return <RouteTask p={payload as RoutePayload} onAnswer={onAnswer} />;
  if (kind === 'cashier') return <CashierTask p={payload as CashierPayload} onAnswer={onAnswer} />;
  if (kind === 'deliver') return <DeliverTask p={payload as DeliverPayload} onAnswer={onAnswer} />;
  if (kind === 'stock') return <StockTask p={payload as StockPayload} onAnswer={onAnswer} />;
  if (kind === 'load') return <LoadTask p={payload as LoadPayload} onAnswer={onAnswer} />;
  if (kind === 'assemble') return <AssembleTask p={payload as AssemblePayload} onAnswer={onAnswer} />;
  if (kind === 'register') return <RegisterTask p={payload as RegisterPayload} onAnswer={onAnswer} />;
  if (kind === 'schedule') return <ScheduleTask p={payload as SchedulePayload} onAnswer={onAnswer} />;
  return <SequenceTask p={payload as SequencePayload} onAnswer={onAnswer} />;
}

interface JobsDTO {
  current: string | null;
  energy: number;
  energyCost: number;
  professions: { id: string; task: TaskKind; basePay: number; minLevel: number; unlocked: boolean; workplaces: string[]; level: number; shifts: number }[];
  activeShift: ShiftTaskDTO | null;
  jobCenterId: number | null;
  workplaces: { id: number; type: string; name: string | null; owner: string | null; wagePm: number | null }[];
  location: number | null;
}

/** Shift flow inside a building sheet: start → solve the mini-task → submit (server re-generates and scores). */
export function ShiftPanel({ buildingId, buildingType }: { buildingId: number; buildingType: string }) {
  const { t } = useTranslation();
  const me = useStore((s) => s.me);
  const jobs = useApi<JobsDTO>('/jobs');
  const prof = me?.profile?.profession ? getProfession(me.profile.profession) : undefined;
  const open = useStore((s) => s.open);
  // missions are played inside the building: starting one walks the player in
  const start = useAction<{ shift: ShiftTaskDTO }>('POST', '/jobs/shift/start', { invalidate: [['/jobs']] });
  const finish = useAction<{ pay: number; score: number }>('POST', '/jobs/shift/complete', { invalidate: [['/jobs']], ok: (r) => t('work.shiftDone', { pay: r.pay, score: Math.round((r.score ?? 0) * 100) }) });
  const [answer, setAnswer] = useState<number[] | null>(null);
  const [, tick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => tick((x) => x + 1), 1000);
    return () => clearInterval(id);
  }, []);
  if (!prof || !prof.workplaces.includes(buildingType)) return null;
  const shift = jobs.data?.activeShift?.buildingId === buildingId ? jobs.data.activeShift : null;
  const now = serverNow();
  return (
    <Card className="mt-3">
      <div className="mb-2 flex items-center justify-between">
        <span className="font-semibold">
          {t('building.work')} · {nameOf(prof.id)}
        </span>
        <span className="text-xs text-white/60">{t('work.energyCost', { n: jobs.data?.energyCost ?? 10 })}</span>
      </div>
      {!shift ? (
        <Btn className="w-full" disabled={start.isPending} onClick={() => start.mutate({ buildingId } as never, { onSuccess: (r) => (setAnswer(null), r.shift.template && open({ kind: 'interior', id: buildingId })) })}>
          {t('work.startShift')}
        </Btn>
      ) : shift.template ? (
        <>
          <p className="mb-2 text-sm text-white/70">
            {t('mission.label')}: <b>{t(`mission.t.${shift.template}`)}</b> · {t('mission.stepsDone', { n: shift.progress?.length ?? 0, of: (shift.mission as { steps: unknown[] } | undefined)?.steps.length ?? 0 })}
          </p>
          <Btn tone="gold" className="w-full" onClick={() => open({ kind: 'interior', id: buildingId })}>
            {t('mission.continue')}
          </Btn>
        </>
      ) : (
        <>
          <p className="mb-2 text-sm text-white/70">{t(`work.task${shift.kind[0]!.toUpperCase()}${shift.kind.slice(1)}`)}</p>
          {!answer ? <TaskGame kind={shift.kind} payload={shift.payload} onAnswer={setAnswer} /> : <div className="py-4 text-center text-3xl">✓</div>}
          {answer && (
            <Btn tone="gold" className="mt-3 w-full" disabled={now < shift.minCompleteAt || finish.isPending} onClick={() => finish.mutate({ shiftId: shift.shiftId, answer } as never, { onSuccess: () => setAnswer(null) })}>
              {now < shift.minCompleteAt ? t('work.minTime', { t: duration(shift.minCompleteAt - now) }) : t('work.submit')}
            </Btn>
          )}
        </>
      )}
    </Card>
  );
}

export function WorkScreen() {
  const { t } = useTranslation();
  const close = useStore((s) => s.setTab);
  const me = useStore((s) => s.me);
  const toast = useStore((s) => s.toast);
  const open = useStore((s) => s.open);
  const qc = useQueryClient();
  const jobs = useApi<JobsDTO>('/jobs');
  const contracts = useApi<{ items: { id: number; item_id: string; qty_required: number; qty_delivered: number; reward_per_unit: number; expires_at: number }[] }>('/jobs/contracts');
  const deliver = useAction<unknown, { id: number; qty: number }>('POST', (v) => `/jobs/contracts/${v.id}/deliver`, { invalidate: [['/jobs/contracts'], ['/inventory']], ok: '✓' });
  const inv = useApi<{ items: { itemId: string; qty: number }[] }>('/inventory');
  const [busy, setBusy] = useState<string | null>(null);
  const j = jobs.data;
  const teleport = me?.teleport ?? true;

  /** Runs a step that may need the player at a building first: teleports there, then performs the action. */
  const at = async (key: string, buildingId: number, action: () => Promise<unknown>, done: string) => {
    setBusy(key);
    try {
      if (j?.location !== buildingId) {
        const r = await post<{ trip: unknown }>('/travel', { buildingId, mode: 'walk' });
        if (r.trip || !teleport) {
          toast(t('work.onTheWay'), 'info');
          return;
        }
        bus.dispatchEvent(new CustomEvent('follow'));
      }
      await action();
      haptic.ok();
      if (done) toast(done, 'ok');
    } catch (e) {
      haptic.err();
      const code = e instanceof ApiError ? e.code : 'generic';
      toast(t(`errors.${code}`, { defaultValue: '' }) || (e as Error).message, 'err');
    } finally {
      await qc.invalidateQueries({ queryKey: ['/jobs'] });
      await refreshMe().catch(() => undefined);
      setBusy(null);
    }
  };
  /** Teleport only: the player arrives and the building's card opens (shift, shop, etc. are there too). */
  const move = (buildingId: number) =>
    void at(`m:${buildingId}`, buildingId, async () => {
      open({ kind: 'building', id: buildingId });
    }, '');
  const choose = (profession: string) => {
    if (!j?.jobCenterId) return;
    void at(`p:${profession}`, j.jobCenterId, () => post('/jobs/profession', { profession }), t('work.chosen', { name: nameOf(profession) }));
  };
  const work = (b: { id: number }) =>
    void at(`w:${b.id}`, b.id, async () => {
      const r = await post<{ shift: ShiftTaskDTO }>('/jobs/shift/start', { buildingId: b.id });
      if (r.shift.template) open({ kind: 'interior', id: b.id });
    }, '');
  const shift = j?.activeShift ?? null;
  return (
    <Sheet title={t('nav.work')} onClose={() => close('world')} tall>
      {!j ? (
        <Spinner />
      ) : (
        <>
          <Card className="mb-3">
            <div className="text-xs uppercase text-white/50">{t('work.profession')}</div>
            <div className="text-lg font-bold">{j.current ? nameOf(j.current) : '—'}</div>
            {!j.current && <div className="text-sm text-white/60">{t('work.pickFirst')}</div>}
          </Card>
          {j.current && (
            <div className="mb-4">
              <h3 className="mb-2 font-bold">{t('work.shift')}</h3>
              {shift ? (
                <ShiftPanel buildingId={shift.buildingId} buildingType={j.workplaces.find((w) => w.id === shift.buildingId)?.type ?? getProfession(j.current)?.workplaces[0] ?? ''} />
              ) : j.workplaces.length === 0 ? (
                <Empty>{t('work.noWorkplace')}</Empty>
              ) : (
                <>
                  {j.workplaces.map((w) => (
                    <Card key={w.id} className="mb-2 flex items-center gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-semibold">{w.name ?? nameOf(w.type)}</div>
                        <div className="text-xs text-white/50">
                          {[j.location === w.id ? t('building.youAreHere') : w.name ? nameOf(w.type) : null, t('work.energyCost', { n: j.energyCost })].filter(Boolean).join(' · ')}
                        </div>
                        {w.owner && (
                          <div className="text-[11px] text-white/45">
                            {t('work.owner', { name: w.owner })} ·{' '}
                            <span className={w.wagePm! > 1000 ? 'text-success' : w.wagePm! < 1000 ? 'text-coral' : ''}>{t('work.wageOf', { pct: `${Math.round(w.wagePm! / 10)}%` })}</span>
                          </div>
                        )}
                      </div>
                      {j.location !== w.id && (
                        <Btn small tone="ghost" disabled={!!busy} onClick={() => move(w.id)}>
                          {busy === `m:${w.id}` ? '…' : t('work.move')}
                        </Btn>
                      )}
                      <Btn small disabled={!!busy || j.energy < j.energyCost} onClick={() => work(w)}>
                        {busy === `w:${w.id}` ? '…' : t('work.workHere')}
                      </Btn>
                    </Card>
                  ))}
                  {j.energy < j.energyCost && <div className="text-xs text-coral">{t('errors.insufficient_energy')}</div>}
                </>
              )}
            </div>
          )}
          <h3 className="mb-2 font-bold">{j.current ? t('work.change') : t('work.pick')}</h3>
          <div className="mb-2 grid grid-cols-2 gap-2">
            {j.professions.map((p) => (
              <Card key={p.id} className={`${p.unlocked ? '' : 'opacity-40'} ${p.id === j.current ? 'ring-2 ring-accent' : ''} ${busy === `p:${p.id}` ? 'animate-pulse' : ''}`} onClick={p.unlocked && p.id !== j.current && !busy ? () => choose(p.id) : undefined}>
                <div className="font-semibold">{nameOf(p.id)}</div>
                <div className="text-xs text-white/60">
                  {fmt(p.basePay)} PC · {t('common.lv', { n: p.level })}
                  {!p.unlocked && ` · 🔒 ${p.minLevel}`}
                </div>
                {p.id === j.current && <Bar value={1} max={1} />}
              </Card>
            ))}
          </div>
          <p className="mb-2 text-xs text-white/50">{t('work.choose')}</p>
          {j.jobCenterId && j.location !== j.jobCenterId && (
            <Btn tone="ghost" small className="mb-4" disabled={!!busy} onClick={() => move(j.jobCenterId!)}>
              {busy === `m:${j.jobCenterId}` ? '…' : t('work.moveJobCenter')}
            </Btn>
          )}
          <h3 className="mb-2 font-bold">{t('work.contracts')}</h3>
          {(contracts.data?.items ?? []).length === 0 && <Empty />}
          {contracts.data?.items.map((c) => {
            const have = inv.data?.items.find((i) => i.itemId === c.item_id)?.qty ?? 0;
            const left = c.qty_required - c.qty_delivered;
            return (
              <Card key={c.id} className="mb-2 flex items-center gap-3">
                <ItemIcon id={c.item_id} />
                <div className="flex-1 text-sm">
                  <div className="font-semibold">
                    {nameOf(c.item_id)} · {c.qty_delivered}/{c.qty_required}
                  </div>
                  <div className="text-xs text-gold">{fmt(c.reward_per_unit)} PC / 1</div>
                </div>
                <Btn small disabled={have <= 0 || left <= 0} onClick={() => deliver.mutate({ id: c.id, qty: Math.min(have, left) })}>
                  {t('work.deliver')}
                </Btn>
              </Card>
            );
          })}
          <div className="h-16" />
        </>
      )}
    </Sheet>
  );
}

