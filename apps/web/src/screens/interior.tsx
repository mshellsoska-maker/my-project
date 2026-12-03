import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, Eye, Hammer, Home, Paintbrush, Sofa, Users, X } from 'lucide-react';
import { fitsSlot, planInterior, type Appearance, type DecorSlot, type InteriorPlan, type RoomDef } from '@parallel/shared';
import { Interior3D, type InteriorPerson } from '../game/Interior3D';
import { useAction, useApi } from '../lib/hooks';
import { nameOf } from '../lib/names';
import { useStore } from '../lib/store';
import { Btn, ItemIcon, Spinner, fmt } from '../ui/kit';

type Cost = { pc: number; items: Record<string, number> };
export interface InteriorDTO {
  buildingId: number;
  unit: number;
  type: string;
  name: string | null;
  home: boolean;
  level: number;
  renovation: number;
  decor: Record<string, string>;
  seed: number;
  visibility: 'private' | 'friends' | 'public';
  owner: { name: string; publicId: string } | null;
  editor: 'home' | 'business' | null;
  occupants: (InteriorPerson & { profession: string | null })[];
  offer: { kind: 'house' | 'apartment'; price: number; free: number; units: number } | null;
  costs?: { upgrade: Cost | null; renovate: Cost | null };
  regenPct?: number;
  sellBack?: number | null;
}

const human = (s: string) => s.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());

/** Who may walk into a room: public rooms for all; staff rooms for people working here and the owner. */
function canEnter(room: RoomDef, d: InteriorDTO): boolean {
  if (room.access === 'public' || room.access === 'private') return true;
  if (d.editor) return true;
  if (room.access === 'staff') return d.occupants.some((o) => o.me && o.role === 'worker');
  return false;
}

export function InteriorScreen({ id, unit }: { id: number; unit?: number }) {
  const { t } = useTranslation();
  const close = useStore((s) => s.close);
  const open = useStore((s) => s.open);
  const toast = useStore((s) => s.toast);
  const me = useStore((s) => s.me);
  const path = `/buildings/${id}/interior${unit !== undefined ? `?unit=${unit}` : ''}`;
  const q = useApi<{ interior: InteriorDTO | null }>(path, { refetchInterval: 15_000 });
  const d = q.data?.interior ?? null;
  // rebuild the plan only when what shapes it changes (the poll returns a new object every time)
  const planKey = d ? JSON.stringify([d.type, d.seed, d.level, d.renovation, d.decor]) : '';
  const plan = useMemo<InteriorPlan | null>(() => {
    if (!planKey) return null;
    const [type, seed, level, renovation, decor] = JSON.parse(planKey) as [string, number, number, number, Record<string, string>];
    return planInterior({ type, seed, level, renovation, decor });
  }, [planKey]);
  const [room, setRoom] = useState<{ id: string; from: string | null } | null>(null);
  const [edit, setEdit] = useState(false);
  const [slot, setSlot] = useState<DecorSlot | null>(null);
  const [panel, setPanel] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const view = useRef<Interior3D | null>(null);
  const live = useRef({ d, plan, edit });
  live.current = { d, plan, edit };
  const leave = () => (useStore.getState().sheet?.kind === 'interior' ? open({ kind: 'building', id }) : close());

  const handlers = useRef({ leave, toast, t });
  handlers.current = { leave, toast, t };
  useEffect(() => {
    if (!canvas.current) return;
    const v = new Interior3D(canvas.current, {
      onDoor: (to, door) => {
        const { d: dd, plan: pp } = live.current;
        const target = pp?.rooms.find((r) => r.id === to);
        if (!target || !dd) return;
        if (!canEnter(target, dd)) return handlers.current.toast(handlers.current.t('interior.staffOnly'), 'info');
        setRoom({ id: to, from: door });
      },
      onExit: () => handlers.current.leave(),
      onSlot: (s) => setSlot(s),
    });
    view.current = v;
    return () => {
      v.dispose();
      view.current = null;
    };
  }, []);

  const roomId = room?.id ?? plan?.entry.room ?? '';
  const from = room?.from ?? null;
  const look = (me?.profile?.appearance as Appearance | undefined) ?? null;
  // redraw on a room change, a new plan or when people come and go — not on every poll
  const peopleKey = d ? d.occupants.map((o) => `${o.publicId}:${o.role}`).join(',') : '';
  useEffect(() => {
    const { d: dd, plan: pp, edit: ed } = live.current;
    if (!pp || !dd || !view.current) return;
    view.current.show(pp, roomId, from ?? pp.entry.door, dd.occupants, look, ed);
  }, [plan, roomId, from, peopleKey, look]);
  useEffect(() => view.current?.setSlots(edit), [edit]);

  if (q.error) {
    return (
      <Overlay>
        <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
          <Eye size={32} className="text-muted" />
          <p className="text-sm text-white/70">{t('interior.private')}</p>
          <Btn tone="ghost" onClick={leave}>
            {t('interior.back')}
          </Btn>
        </div>
      </Overlay>
    );
  }
  const current = plan?.rooms.find((r) => r.id === roomId);
  const title = d ? (d.name ?? nameOf(d.type)) : '…';
  return (
    <Overlay>
      <canvas ref={canvas} className="absolute inset-0 h-full w-full touch-none" aria-label={t('interior.view')} />
      {!d && (
        <div className="absolute inset-0 flex items-center justify-center">
          <Spinner />
        </div>
      )}
      <div className="safe-top absolute inset-x-0 top-0 flex items-start gap-2 p-3">
        <button onClick={leave} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[13px] bg-surface/90 backdrop-blur" aria-label={t('interior.back')}>
          <ArrowLeft size={20} />
        </button>
        <div className="min-w-0 flex-1 rounded-[14px] bg-surface/85 px-3 py-1.5 backdrop-blur">
          <div className="truncate text-sm font-extrabold">
            {title}
            {d?.unit ? ` · ${t('interior.apt', { n: d.unit })}` : ''}
          </div>
          <div className="flex items-center gap-2 truncate text-[11.5px] text-muted">
            <span>
              {current ? t(`interior.room.${current.name}`, { defaultValue: human(current.name) }) : ''}
              {current && plan?.rooms.some((r) => r.floor !== current.floor) ? ` · ${t('interior.floorN', { n: current.floor })}` : ''}
            </span>
            {d?.owner && <span>· {t('interior.ownerOf', { name: d.owner.name })}</span>}
            {!!d?.occupants.length && (
              <span className="flex items-center gap-0.5">
                · <Users size={11} /> {d.occupants.length}
              </span>
            )}
          </div>
        </div>
      </div>
      {plan && d && (
        <div className="safe-bottom absolute inset-x-0 bottom-0 p-3">
          <div className="mb-2 flex gap-1.5 overflow-x-auto pb-1">
            {plan.rooms.map((r) => {
              const ok = canEnter(r, d);
              return (
                <button
                  key={r.id}
                  disabled={!ok}
                  onClick={() => setRoom({ id: r.id, from: null })}
                  className={`shrink-0 rounded-full px-3 py-1.5 text-[12px] font-bold ${r.id === roomId ? 'bg-cyan text-[#06222b]' : ok ? 'bg-surface/90 text-text' : 'bg-surface/60 text-white/30'}`}
                >
                  {t(`interior.room.${r.name}`, { defaultValue: human(r.name) })}
                  {!ok && ' 🔒'}
                </button>
              );
            })}
          </div>
          <div className="flex gap-2">
            {d.editor === 'home' && (
              <Btn small tone={edit ? 'mint' : 'ghost'} className="flex-1 bg-surface/90" onClick={() => setEdit(!edit)}>
                <Sofa size={15} /> {edit ? t('interior.done') : t('interior.furnish')}
              </Btn>
            )}
            {(d.editor || d.offer) && (
              <Btn small className="flex-1" tone={d.offer && !d.editor ? 'gold' : 'primary'} onClick={() => setPanel(true)}>
                {d.editor ? (
                  <>
                    <Hammer size={15} /> {d.home ? t('interior.myHome') : t('interior.premises')}
                  </>
                ) : (
                  <>
                    <Home size={15} /> {t('interior.buyFor', { pc: fmt(d.offer!.price) })}
                  </>
                )}
              </Btn>
            )}
          </div>
          {edit && <p className="mt-1.5 rounded-lg bg-surface/85 px-2 py-1 text-center text-[11.5px] text-cyan">{t('interior.furnishHint')}</p>}
        </div>
      )}
      {slot && d && <SlotPicker d={d} slot={slot} onClose={() => setSlot(null)} />}
      {panel && d && <ManagePanel d={d} onClose={() => setPanel(false)} />}
    </Overlay>
  );
}

function Overlay({ children }: { children: React.ReactNode }) {
  return <div className="absolute inset-0 z-40 bg-[#0d1119]">{children}</div>;
}

function Drawer({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="absolute inset-0 z-50 flex items-end bg-black/40" onClick={onClose}>
      <div className="safe-bottom max-h-[75%] w-full overflow-y-auto rounded-t-[24px] border-t border-white/10 bg-surface p-4" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-center justify-between">
          <span className="text-base font-extrabold">{title}</span>
          <button onClick={onClose} aria-label="close">
            <X size={20} className="text-muted" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function SlotPicker({ d, slot, onClose }: { d: InteriorDTO; slot: DecorSlot; onClose: () => void }) {
  const { t } = useTranslation();
  const inv = useApi<{ items: { itemId: string; qty: number }[] }>('/inventory');
  const path = `/buildings/${d.buildingId}/interior${d.unit ? `?unit=${d.unit}` : ''}`;
  const put = useAction<unknown, { itemId: string | null }>('PUT', `/buildings/${d.buildingId}/interior/decor`, { invalidate: [[path], ['/inventory']], ok: t('interior.placed') });
  const current = d.decor[slot.id] ?? null;
  const fit = (inv.data?.items ?? []).filter((i) => i.qty > 0 && fitsSlot(i.itemId, slot));
  const set = (itemId: string | null) => put.mutate({ unit: d.unit, slot: slot.id, itemId } as never, { onSuccess: onClose });
  return (
    <Drawer title={t('interior.slotTitle', { w: slot.w, d: slot.d })} onClose={onClose}>
      {current && (
        <div className="mb-3 flex items-center gap-3 rounded-[14px] bg-white/[0.05] p-2">
          <ItemIcon id={current} />
          <span className="flex-1 text-sm font-semibold">{nameOf(current)}</span>
          <Btn small tone="ghost" disabled={put.isPending} onClick={() => set(null)}>
            {t('interior.remove')}
          </Btn>
        </div>
      )}
      {!inv.data ? (
        <Spinner />
      ) : fit.length === 0 ? (
        <p className="text-[13px] leading-snug text-white/60">{t('interior.noFurniture')}</p>
      ) : (
        <div className="grid grid-cols-3 gap-2">
          {fit.map((i) => (
            <button key={i.itemId} data-furniture={i.itemId} disabled={put.isPending} onClick={() => set(i.itemId)} className="flex flex-col items-center gap-1 rounded-[14px] bg-white/[0.06] p-2 active:bg-white/10">
              <ItemIcon id={i.itemId} />
              <span className="text-center text-[11px] font-semibold leading-tight">{nameOf(i.itemId)}</span>
              <span className="text-[10px] text-muted">×{i.qty}</span>
            </button>
          ))}
        </div>
      )}
      <p className="mt-3 text-[11px] text-white/45">{t('interior.comfortHint')}</p>
    </Drawer>
  );
}

function CostLine({ c }: { c: Cost }) {
  return (
    <div className="my-1.5 flex flex-wrap items-center gap-1.5 text-[12px]">
      <span className="chip pl-2 text-gold">{fmt(c.pc)} PC</span>
      {Object.entries(c.items).map(([k, v]) => (
        <span key={k} className="chip gap-1 pl-1">
          <ItemIcon id={k} size={18} /> ×{v}
        </span>
      ))}
    </div>
  );
}

function ManagePanel({ d, onClose }: { d: InteriorDTO; onClose: () => void }) {
  const { t } = useTranslation();
  const path = `/buildings/${d.buildingId}/interior${d.unit ? `?unit=${d.unit}` : ''}`;
  const inv = [[path], [`/buildings/${d.buildingId}/interior`], ['/homes/mine'], [`/world/buildings/${d.buildingId}`], [`/buildings/${d.buildingId}/business`]];
  const buy = useAction('POST', `/buildings/${d.buildingId}/home/buy`, { invalidate: inv, idempotent: true, ok: t('interior.bought') });
  const upgrade = useAction('POST', `/buildings/${d.buildingId}/interior/upgrade`, { invalidate: inv, idempotent: true, ok: t('interior.upgraded') });
  const renovate = useAction('POST', `/buildings/${d.buildingId}/interior/renovate`, { invalidate: inv, idempotent: true, ok: t('interior.renovated') });
  const vis = useAction<unknown, { unit: number; visibility: string }>('PUT', `/buildings/${d.buildingId}/interior/visibility`, { invalidate: inv, ok: '✓' });
  const sell = useAction('POST', '/homes/mine/sell', { invalidate: inv, ok: t('interior.sold') });
  const [confirm, setConfirm] = useState(false);
  if (!d.editor && d.offer)
    return (
      <Drawer title={d.offer.kind === 'house' ? t('interior.houseForSale') : t('interior.aptForSale')} onClose={onClose}>
        <p className="mb-2 text-[13px] leading-snug text-white/70">{t('interior.buyHint')}</p>
        {d.offer.kind === 'apartment' && <p className="mb-2 text-[12.5px] text-muted">{t('interior.freeUnits', { n: d.offer.free, of: d.offer.units })}</p>}
        <Btn tone="gold" className="w-full" disabled={buy.isPending || d.offer.free < 1} onClick={() => buy.mutate({} as never, { onSuccess: onClose })}>
          {t('interior.buyFor', { pc: fmt(d.offer.price) })}
        </Btn>
      </Drawer>
    );
  return (
    <Drawer title={d.home ? t('interior.myHome') : t('interior.premises')} onClose={onClose}>
      {d.home && (
        <div className="mb-3 grid grid-cols-3 gap-2 text-center">
          <Stat label={t('interior.level')} value={`${d.level}/5`} />
          <Stat label={t('interior.finish')} value={t(`interior.tier.${d.renovation}`)} />
          <Stat label={t('interior.regen')} value={`+${d.regenPct ?? 0}%`} />
        </div>
      )}
      {!d.home && <p className="mb-3 text-[12.5px] leading-snug text-white/65">{t('interior.premisesHint')}</p>}
      {d.costs?.upgrade && (
        <div className="mb-3 rounded-[14px] border border-white/8 p-3">
          <div className="text-sm font-semibold">{t('interior.addRoom', { room: t(`interior.room.${['', 'study', 'guest_room', 'gym', 'home_cinema'][d.level] ?? ''}`, { defaultValue: '' }) })}</div>
          <CostLine c={d.costs.upgrade} />
          <Btn small className="w-full" disabled={upgrade.isPending} onClick={() => upgrade.mutate({ unit: d.unit } as never)}>
            <Hammer size={14} /> {t('interior.upgrade')}
          </Btn>
        </div>
      )}
      {d.costs?.renovate && (
        <div className="mb-3 rounded-[14px] border border-white/8 p-3">
          <div className="text-sm font-semibold">{t('interior.renovateTo', { tier: t(`interior.tier.${d.renovation + 1}`) })}</div>
          <p className="text-[11px] text-white/50">{d.home ? t('interior.renovateHomeHint') : t('interior.renovateBizHint')}</p>
          <CostLine c={d.costs.renovate} />
          <Btn small tone="gold" className="w-full" disabled={renovate.isPending} onClick={() => renovate.mutate({ unit: d.unit } as never)}>
            <Paintbrush size={14} /> {t('interior.renovate')}
          </Btn>
        </div>
      )}
      {d.home && (
        <div className="mb-3 rounded-[14px] border border-white/8 p-3">
          <div className="mb-1.5 text-sm font-semibold">{t('interior.whoCanSee')}</div>
          <div className="flex gap-1.5">
            {(['private', 'friends', 'public'] as const).map((v) => (
              <Btn key={v} small tone={d.visibility === v ? 'primary' : 'ghost'} className="flex-1" onClick={() => vis.mutate({ unit: d.unit, visibility: v })}>
                {t(`settings.${v}`)}
              </Btn>
            ))}
          </div>
        </div>
      )}
      {d.sellBack != null && (
        <div className="rounded-[14px] border border-coral/25 p-3">
          <div className="text-sm font-semibold">{t('interior.sell')}</div>
          <p className="text-[11px] text-white/50">{t('interior.sellHint', { pc: fmt(d.sellBack) })}</p>
          <Btn small tone="danger" className="mt-2 w-full" disabled={sell.isPending} onClick={() => (confirm ? sell.mutate({} as never, { onSuccess: onClose }) : setConfirm(true))}>
            {confirm ? t('interior.sellConfirm', { pc: fmt(d.sellBack) }) : t('interior.sell')}
          </Btn>
        </div>
      )}
    </Drawer>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-[12px] bg-white/[0.05] px-1 py-2">
      <div className="text-[15px] font-extrabold">{value}</div>
      <div className="text-[10.5px] text-muted">{label}</div>
    </div>
  );
}
