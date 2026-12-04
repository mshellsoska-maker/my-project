/**
 * Work missions inside a building (Update 3.0, Mission Engine). The mission comes from the server; each step is a
 * work action at a station of the room (till, display, rack, desk). The player walks there, plays the step and the
 * server scores it (the components here only collect the answer). Touch-first: no phone keyboard, a till keypad.
 */
import { useMemo, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { Check, Delete, MapPin, X } from 'lucide-react';
import {
  DISPLAYS,
  EXTRA,
  OK,
  RETAIL_PRODUCTS,
  RETURN_DAYS,
  SHORT,
  TILL_DENOMS,
  type CountPayload,
  type FindPayload,
  type Mission,
  type MissionStep,
  type PackPayload,
  type PickupPayload,
  type PricetagsPayload,
  type ProductCat,
  type ReceivePayload,
  type RefundPayload,
  type ScanPayload,
  type ShelvePayload,
  type TillPayload,
} from '@parallel/game-engine';
import type { ShiftTaskDTO } from '@parallel/shared';
import { haptic } from '../lib/telegram';
import { Btn } from '../ui/kit';

type OnAnswer = (a: number[]) => void;
export interface MissionShift extends ShiftTaskDTO {
  template: string;
  mission: Mission;
  progress: number[];
}
export const isMission = (s: ShiftTaskDTO | null | undefined): s is MissionShift => !!s?.template && !!s.mission;

export const CAT_ICON: Record<ProductCat, string> = { bakery: '🥖', dairy: '🥛', produce: '🍎', drinks: '🧃', household: '🧴' };
const icon = (id: number) => RETAIL_PRODUCTS[id]?.icon ?? '?';

/** Signs over the displays: the category each one holds in this shop. */
export function displaySigns(m: Mission, t: TFunction): Record<string, string> {
  return Object.fromEntries(DISPLAYS.map((d, i) => [d, `${CAT_ICON[m.layout[i]!]} ${t(`mission.cat.${m.layout[i]}`)}`]));
}

/** Where the step happens, for the HUD ("at the till", "Dairy display", …). */
export function stationLabel(step: MissionStep, m: Mission, t: TFunction): string {
  const di = DISPLAYS.indexOf(step.station as (typeof DISPLAYS)[number]);
  if (di >= 0) return t('mission.at.display', { cat: `${CAT_ICON[m.layout[di]!]} ${t(`mission.cat.${m.layout[di]}`)}` });
  if (step.station.startsWith('r')) return t('mission.at.rack', { n: step.station.slice(1) });
  return t(`mission.at.${step.station}`);
}

// ---------------------------------------------------------------- HUD

export function MissionHud({ s, room, findDone, onGo, onFinish, finishing, canFinish }: { s: MissionShift; room: string; findDone: number; onGo: () => void; onFinish: () => void; finishing: boolean; canFinish: boolean }) {
  const { t } = useTranslation();
  const m = s.mission;
  const i = s.progress.length;
  const step = m.steps[i];
  const ask = step?.kind === 'find' ? (step.payload as FindPayload).asks[findDone] : undefined;
  return (
    <div className="pointer-events-auto rounded-[16px] border border-reward/30 bg-surface/92 p-2.5 shadow-lg backdrop-blur" data-testid="mission-hud">
      <div className="mb-1.5 flex items-center gap-2">
        <span className="rounded-full bg-reward/20 px-2 py-0.5 text-[10.5px] font-extrabold tracking-wider text-reward uppercase">{t('mission.label')}</span>
        <span className="truncate text-[13px] font-extrabold">{t(`mission.t.${s.template}`)}</span>
        <div className="ml-auto flex gap-1">
          {m.steps.map((_, k) => (
            <span key={k} className={`h-2 w-5 rounded-full ${k < i ? ((s.progress[k] ?? 0) >= 600 ? 'bg-success' : 'bg-reward') : k === i ? 'bg-cyan' : 'bg-white/15'}`} />
          ))}
        </div>
      </div>
      {step ? (
        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1 text-[12.5px] leading-snug">
            <div className="font-bold">{t(`mission.goal.${step.kind}`, { n: findDone + 1, of: (step.payload as FindPayload).asks?.length ?? 0, icon: ask !== undefined ? icon(ask) : '' })}</div>
            <div className="text-muted">
              <MapPin size={11} className="mr-0.5 inline" />
              {step.kind === 'find' ? t('mission.tapDisplays') : stationLabel(step, m, t)}
              {step.room !== room && step.kind !== 'find' ? ` · ${t(`interior.room.${step.room === 'storage' ? 'storage' : 'sales_floor'}`)}` : ''}
            </div>
          </div>
          {step.kind !== 'find' && (
            <Btn small tone="gold" onClick={onGo}>
              {t('mission.go')}
            </Btn>
          )}
        </div>
      ) : (
        <div className="flex items-center gap-2">
          <div className="flex-1 text-[12.5px] font-bold text-success">{t('mission.allDone')}</div>
          <Btn small tone="gold" disabled={finishing || !canFinish} onClick={onFinish}>
            {t('mission.finish')}
          </Btn>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- step panel

export function StepPanel({ s, step, onAnswer, onClose, result }: { s: MissionShift; step: MissionStep; onAnswer: OnAnswer; onClose: () => void; result: { score: number; solution: number[] } | null }) {
  const { t } = useTranslation();
  return (
    <div className="absolute inset-x-0 bottom-0 z-50" data-testid="mission-step">
      <div className="safe-bottom max-h-[64vh] overflow-y-auto rounded-t-[24px] border-t border-white/10 bg-surface/97 p-4 backdrop-blur">
        <div className="mb-2 flex items-center justify-between">
          <span className="text-[15px] font-extrabold">{t(`mission.step.${step.kind}`)}</span>
          <button onClick={onClose} aria-label={t('common.close')}>
            <X size={20} className="text-muted" />
          </button>
        </div>
        {result ? <Result step={step} score={result.score} solution={result.solution} onClose={onClose} /> : <StepGame key={`${s.shiftId}:${s.progress.length}`} step={step} onAnswer={onAnswer} />}
      </div>
    </div>
  );
}

function StepGame({ step, onAnswer }: { step: MissionStep; onAnswer: OnAnswer }) {
  switch (step.kind) {
    case 'scan':
      return <ScanStep p={step.payload as ScanPayload} onAnswer={onAnswer} />;
    case 'till':
      return <TillStep p={step.payload as TillPayload} onAnswer={onAnswer} />;
    case 'pickup':
      return <PickupStep p={step.payload as PickupPayload} onAnswer={onAnswer} />;
    case 'shelve':
      return <ShelveStep p={step.payload as ShelvePayload} onAnswer={onAnswer} />;
    case 'pricetags':
      return <PricetagsStep p={step.payload as PricetagsPayload} onAnswer={onAnswer} />;
    case 'receive':
      return <ReceiveStep p={step.payload as ReceivePayload} onAnswer={onAnswer} />;
    case 'refund':
      return <RefundStep p={step.payload as RefundPayload} onAnswer={onAnswer} />;
    case 'count':
      return <CountStep p={step.payload as CountPayload} onAnswer={onAnswer} />;
    case 'pack':
      return <PackStep p={step.payload as PackPayload} onAnswer={onAnswer} />;
    default:
      return null;
  }
}

/** Kind feedback after scoring; mistakes come with the right answer, never a scolding. */
function Result({ step, score, solution, onClose }: { step: MissionStep; score: number; solution: number[]; onClose: () => void }) {
  const { t } = useTranslation();
  const pct = Math.round(score * 100);
  return (
    <div className="text-center">
      <div className={`mb-1 text-4xl font-black ${score >= 0.9 ? 'text-success' : score >= 0.6 ? 'text-reward' : 'text-cyan'}`}>{pct}%</div>
      <div className="mb-3 text-sm font-bold">{t(score >= 0.9 ? 'mission.great' : score >= 0.6 ? 'mission.good' : 'mission.learn')}</div>
      {score < 1 && <div className="mb-3 rounded-[12px] bg-white/[0.06] p-2 text-left text-[12.5px]">{solutionText(step, solution, t)}</div>}
      <Btn className="w-full" onClick={onClose}>
        {t('mission.next')}
      </Btn>
    </div>
  );
}

function solutionText(step: MissionStep, sol: number[], t: TFunction): ReactNode {
  switch (step.kind) {
    case 'scan':
      return t('mission.sol.scan', { codes: sol.join(', ') });
    case 'till': {
      const p = step.payload as TillPayload;
      return p.card ? t('mission.sol.card', { total: sol[0] }) : t('mission.sol.cash', { total: sol[0], change: p.paid - sol[0]! });
    }
    case 'pickup':
      return t('mission.sol.pickup', { boxes: sol.map((i) => `#${i + 1}`).join(', ') });
    case 'shelve': {
      const p = step.payload as ShelvePayload;
      return t('mission.sol.shelve', { order: sol.map((i) => p.items[i]!.expires).join(' → ') });
    }
    case 'pricetags': {
      const p = step.payload as PricetagsPayload;
      return t('mission.sol.pricetags', { list: sol.map((i) => `${icon(p.tags[i]!.product)} ${RETAIL_PRODUCTS[p.tags[i]!.product]!.price}`).join(', ') });
    }
    case 'receive':
    case 'refund':
    case 'count':
      return sol.map((v, i) => <div key={i}>{lineSolution(step, i, v, t)}</div>);
    case 'pack': {
      const p = step.payload as PackPayload;
      return t('mission.sol.pack', { order: sol.map((i) => icon(p.items[i]!)).join(' ') });
    }
    default:
      return null;
  }
}

function lineSolution(step: MissionStep, i: number, v: number, t: TFunction): string {
  if (step.kind === 'receive') return `${icon((step.payload as ReceivePayload).lines[i]!.product)} → ${t(`mission.recv.${v}`)}`;
  if (step.kind === 'refund') return `${icon((step.payload as RefundPayload).cases[i]!.product)} → ${t(`mission.ref.${v}`)}`;
  return `${icon((step.payload as CountPayload).asks[i]!)} × ${v}`;
}

// ---------------------------------------------------------------- shared bits

function Keypad({ value, onChange, max = 6 }: { value: string; onChange: (v: string) => void; max?: number }) {
  const press = (k: string) => {
    haptic.tap();
    if (k === 'C') onChange('');
    else if (k === '⌫') onChange(value.slice(0, -1));
    else if (value.length < max) onChange((value + k).replace(/^0+(?=\d)/, ''));
  };
  return (
    <div className="grid grid-cols-3 gap-1.5">
      {['1', '2', '3', '4', '5', '6', '7', '8', '9', 'C', '0', '⌫'].map((k) => (
        <button key={k} onClick={() => press(k)} className="flex h-11 items-center justify-center rounded-[12px] bg-white/[0.08] text-lg font-extrabold active:bg-white/20" aria-label={k === '⌫' ? 'backspace' : k}>
          {k === '⌫' ? <Delete size={18} /> : k}
        </button>
      ))}
    </div>
  );
}

const Tile = ({ children, on, bad, onClick, label }: { children: ReactNode; on?: boolean; bad?: boolean; onClick?: () => void; label?: string }) => (
  <button
    onClick={onClick}
    aria-label={label}
    aria-pressed={on}
    className={`relative flex min-h-[52px] flex-col items-center justify-center rounded-[14px] border-b-4 px-1 py-1.5 text-2xl active:translate-y-0.5 ${bad ? 'border-[#7f1d1d] bg-coral/70' : on ? 'border-[#0e5a43] bg-success/70' : 'border-black/30 bg-white/[0.09]'}`}
  >
    {children}
  </button>
);

// ---------------------------------------------------------------- scan

function ScanStep({ p, onAnswer }: { p: ScanPayload; onAnswer: OnAnswer }) {
  const { t } = useTranslation();
  const [codes, setCodes] = useState<(number | null)[]>(() => p.items.map(() => null));
  const [manual, setManual] = useState<number | null>(null);
  const [typed, setTyped] = useState('');
  const left = codes.filter((c) => c === null).length;
  const scan = (i: number) => {
    if (codes[i] !== null) return;
    if (p.items[i]!.damaged) return (setManual(i), setTyped(''));
    haptic.tap();
    setCodes(codes.map((c, k) => (k === i ? RETAIL_PRODUCTS[p.items[i]!.product]!.code : c)));
  };
  return (
    <div>
      <p className="mb-2 text-[12.5px] text-white/70">{t('mission.hint.scan')}</p>
      <div className="mb-3 grid grid-cols-4 gap-1.5">
        {p.items.map((it, i) => (
          <Tile key={i} on={codes[i] !== null} onClick={() => scan(i)} label={`item ${i + 1}`}>
            {icon(it.product)}
            {it.damaged && codes[i] === null && <span className="absolute -top-1.5 right-0 rounded bg-coral px-1 text-[9px] font-bold">{t('mission.noBarcode')}</span>}
          </Tile>
        ))}
      </div>
      {manual !== null && (
        <div className="mb-3 rounded-[14px] bg-white/[0.05] p-2">
          <div className="mb-1 text-[12px] font-bold">{t('mission.priceBook')}</div>
          <div className="mb-2 grid grid-cols-5 gap-1 text-center text-[11px]">
            {RETAIL_PRODUCTS.map((pr) => (
              <div key={pr.id} className="rounded bg-white/[0.06] py-0.5">
                {pr.icon} <b>{pr.code}</b>
              </div>
            ))}
          </div>
          <div className="mb-2 flex items-center gap-2">
            <span className="text-3xl">{icon(p.items[manual]!.product)}</span>
            <div className="flex-1 rounded-[10px] bg-bg/60 px-3 py-2 font-mono text-lg">{typed || '—'}</div>
            <Btn small disabled={!typed} onClick={() => (setCodes(codes.map((c, k) => (k === manual ? Number(typed) : c))), setManual(null))}>
              <Check size={16} />
            </Btn>
          </div>
          <Keypad value={typed} onChange={setTyped} max={3} />
        </div>
      )}
      <Btn className="w-full" disabled={left > 0} onClick={() => onAnswer(codes.map((c) => c ?? 0))}>
        {left > 0 ? t('mission.left', { n: left }) : t('common.done')}
      </Btn>
    </div>
  );
}

// ---------------------------------------------------------------- till

function TillStep({ p, onAnswer }: { p: TillPayload; onAnswer: OnAnswer }) {
  const { t } = useTranslation();
  const [total, setTotal] = useState('');
  const [coins, setCoins] = useState<number[]>(() => TILL_DENOMS.map(() => 0));
  const change = coins.reduce((s, n, i) => s + n * TILL_DENOMS[i]!, 0);
  const [phase, setPhase] = useState<'total' | 'change'>('total');
  return (
    <div>
      <div className="mb-2 rounded-[14px] bg-white/[0.05] p-2 font-mono text-[13px]">
        {p.lines.map((l, i) => (
          <div key={i} className="flex justify-between">
            <span>
              {icon(l.product)} {l.price} × {l.qty}
              {l.discountPct > 0 && <span className="ml-1 rounded bg-success/20 px-1 text-success">−{l.discountPct}%</span>}
            </span>
          </div>
        ))}
        <div className="mt-1 flex justify-between border-t border-dashed border-white/20 pt-1 font-bold">
          <span>{p.card ? `💳 ${t('mission.card')}` : `💵 ${t('mission.cashPaid')}`}</span>
          <span>{p.card ? '' : p.paid}</span>
        </div>
      </div>
      {phase === 'total' ? (
        <>
          <div className="mb-2 flex items-center gap-2">
            <span className="text-[12px] text-muted">{t('mission.total')}</span>
            <div className="flex-1 rounded-[10px] bg-bg/60 px-3 py-2 text-right font-mono text-xl" data-testid="till-display">
              {total || '0'}
            </div>
          </div>
          <Keypad value={total} onChange={setTotal} />
          <Btn className="mt-2 w-full" disabled={!total} onClick={() => (p.card ? onAnswer([Number(total)]) : setPhase('change'))}>
            {p.card ? t('mission.chargeCard') : t('mission.toChange')}
          </Btn>
        </>
      ) : (
        <>
          <div className="mb-1 flex items-center justify-between text-xs text-white/60">
            <span>
              {t('mission.change')}: <b className="text-white">{change}</b>
            </span>
            <button className="underline" onClick={() => setCoins(TILL_DENOMS.map(() => 0))}>
              {t('task.clear')}
            </button>
          </div>
          <div className="mb-3 grid grid-cols-6 gap-1">
            {TILL_DENOMS.map((d, i) => (
              <button key={d} onClick={() => (haptic.tap(), setCoins(coins.map((n, k) => (k === i ? Math.min(99, n + 1) : n))))} className={`relative rounded-lg py-2 text-xs font-black ${d >= 50 ? 'bg-success/70 text-[#06281b]' : 'bg-reward/80 text-[#2a1d02]'}`}>
                {d}
                {coins[i]! > 0 && <span className="absolute -right-1 -top-1.5 rounded-full bg-primary px-1 text-[10px] text-white">{coins[i]}</span>}
              </button>
            ))}
          </div>
          <div className="flex gap-2">
            <Btn tone="ghost" onClick={() => setPhase('total')}>
              {t('common.back')}
            </Btn>
            <Btn className="flex-1" onClick={() => onAnswer([Number(total), ...coins])}>
              {t('mission.giveChange')}
            </Btn>
          </div>
          <p className="mt-2 text-[11px] text-white/50">{t('task.registerHint')}</p>
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- pickup

function PickupStep({ p, onAnswer }: { p: PickupPayload; onAnswer: OnAnswer }) {
  const { t } = useTranslation();
  const [sel, setSel] = useState<number[]>([]);
  const toggle = (i: number) => (haptic.tap(), setSel(sel.includes(i) ? sel.filter((x) => x !== i) : [...sel, i]));
  return (
    <div>
      <p className="mb-2 text-[13px] font-bold">{t('mission.hint.pickup', { qty: p.qty, icon: icon(p.product) })}</p>
      <div className="mb-3 grid grid-cols-3 gap-1.5">
        {p.boxes.map((b, i) => (
          <Tile key={i} on={sel.includes(i)} onClick={() => toggle(i)} label={`box ${i + 1}`}>
            <span className="text-[11px] font-bold text-white/60">📦 #{i + 1}</span>
            <span>
              {icon(b.product)}
              <span className="ml-0.5 text-sm font-black">×{b.qty}</span>
            </span>
          </Tile>
        ))}
      </div>
      <Btn className="w-full" disabled={!sel.length} onClick={() => onAnswer(sel)}>
        {t('mission.take', { n: sel.length })}
      </Btn>
    </div>
  );
}

// ---------------------------------------------------------------- shelve (FIFO)

function ShelveStep({ p, onAnswer }: { p: ShelvePayload; onAnswer: OnAnswer }) {
  const { t } = useTranslation();
  const [order, setOrder] = useState<number[]>([]);
  const [bin, setBin] = useState<number[]>([]);
  const left = p.items.map((_, i) => i).filter((i) => !order.includes(i) && !bin.includes(i));
  const undo = () => setOrder(order.slice(0, -1));
  return (
    <div>
      <p className="mb-2 text-[12.5px] text-white/70">{t('mission.hint.shelve', { today: p.today, icon: icon(p.product) })}</p>
      <div className="mb-2 min-h-[48px] rounded-[12px] bg-[#8b5e34]/35 p-1.5" aria-label={t('mission.shelf')}>
        <div className="mb-1 text-[10px] font-bold tracking-wider text-white/50 uppercase">{t('mission.front')} →</div>
        <div className="flex flex-wrap gap-1">
          {order.map((i) => (
            <span key={i} className="rounded-[8px] bg-white/10 px-1.5 py-0.5 text-[13px]">
              {icon(p.product)} <b>{p.items[i]!.expires}</b>
            </span>
          ))}
        </div>
      </div>
      <div className="mb-3 grid grid-cols-3 gap-1.5">
        {left.map((i) => (
          <div key={i} className="flex flex-col gap-1 rounded-[12px] bg-white/[0.06] p-1.5 text-center">
            <span className="text-xl">{icon(p.product)}</span>
            <span className="text-[11px]">
              {t('mission.bestBefore')} <b>{p.items[i]!.expires}</b>
            </span>
            <div className="flex gap-1">
              <button className="flex-1 rounded-[8px] bg-success/60 py-1 text-[11px] font-bold" onClick={() => (haptic.tap(), setOrder([...order, i]))}>
                {t('mission.place')}
              </button>
              <button className="rounded-[8px] bg-coral/60 px-1.5 py-1 text-[11px]" aria-label={t('task.bin')} onClick={() => (haptic.tap(), setBin([...bin, i]))}>
                🗑
              </button>
            </div>
          </div>
        ))}
      </div>
      <div className="flex gap-2">
        <Btn tone="ghost" disabled={!order.length && !bin.length} onClick={() => (order.length ? undo() : setBin(bin.slice(0, -1)))}>
          ↶
        </Btn>
        <Btn className="flex-1" disabled={left.length > 0} onClick={() => onAnswer(order)}>
          {left.length ? t('mission.left', { n: left.length }) : t('common.done')}
        </Btn>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- price tags

function PricetagsStep({ p, onAnswer }: { p: PricetagsPayload; onAnswer: OnAnswer }) {
  const { t } = useTranslation();
  const [flag, setFlag] = useState<number[]>([]);
  return (
    <div>
      <p className="mb-2 text-[12.5px] text-white/70">{t('mission.hint.pricetags')}</p>
      <div className="mb-2 rounded-[12px] bg-white/[0.05] p-2 text-[12px]">
        <div className="mb-1 font-bold">{t('mission.priceList')}</div>
        <div className="grid grid-cols-3 gap-1">
          {p.tags.map((tg, i) => (
            <span key={i}>
              {icon(tg.product)} {RETAIL_PRODUCTS[tg.product]!.price}
            </span>
          ))}
        </div>
      </div>
      <div className="mb-3 grid grid-cols-3 gap-1.5">
        {p.tags.map((tg, i) => (
          <Tile key={i} bad={flag.includes(i)} onClick={() => (haptic.tap(), setFlag(flag.includes(i) ? flag.filter((x) => x !== i) : [...flag, i]))} label={`tag ${i + 1}`}>
            {icon(tg.product)}
            <span className="rounded bg-reward px-1.5 text-[13px] font-black text-[#2a1d02]">{tg.shown}</span>
          </Tile>
        ))}
      </div>
      <Btn className="w-full" onClick={() => onAnswer(flag)}>
        {t('mission.fixTags', { n: flag.length })}
      </Btn>
    </div>
  );
}

// ---------------------------------------------------------------- receive

function ReceiveStep({ p, onAnswer }: { p: ReceivePayload; onAnswer: OnAnswer }) {
  const { t } = useTranslation();
  const [ans, setAns] = useState<(number | null)[]>(() => p.lines.map(() => null));
  return (
    <div>
      <p className="mb-2 text-[12.5px] text-white/70">{t('mission.hint.receive')}</p>
      {p.lines.map((l, i) => (
        <div key={i} className="mb-2 rounded-[12px] bg-white/[0.05] p-2">
          <div className="mb-1 flex items-center justify-between text-[12px]">
            <span>
              {t('mission.ordered')}: <b>{icon(l.product)} × {l.ordered}</b>
            </span>
          </div>
          <div className="mb-1.5 flex flex-wrap gap-0.5 text-lg leading-none" aria-label={t('mission.arrived')}>
            {Array.from({ length: l.arrived }, (_, k) => (
              <span key={k}>{icon(l.product)}</span>
            ))}
          </div>
          <div className="grid grid-cols-3 gap-1">
            {[OK, SHORT, EXTRA].map((v) => (
              <button key={v} onClick={() => (haptic.tap(), setAns(ans.map((a, k) => (k === i ? v : a))))} className={`rounded-[9px] py-1 text-[11.5px] font-bold ${ans[i] === v ? 'bg-cyan text-[#06222b]' : 'bg-white/[0.08]'}`}>
                {t(`mission.recv.${v}`)}
              </button>
            ))}
          </div>
        </div>
      ))}
      <Btn className="w-full" disabled={ans.includes(null)} onClick={() => onAnswer(ans.map((a) => a ?? 0))}>
        {t('mission.sign')}
      </Btn>
    </div>
  );
}

// ---------------------------------------------------------------- refund

function RefundStep({ p, onAnswer }: { p: RefundPayload; onAnswer: OnAnswer }) {
  const { t } = useTranslation();
  const [ans, setAns] = useState<(number | null)[]>(() => p.cases.map(() => null));
  return (
    <div>
      <div className="mb-2 rounded-[12px] border border-cyan/30 bg-cyan/10 p-2 text-[12px]">
        <div className="mb-0.5 font-bold">📋 {t('mission.policy')}</div>
        <div>{t('mission.policyText', { days: RETURN_DAYS })}</div>
      </div>
      {p.cases.map((c, i) => (
        <div key={i} className="mb-2 rounded-[12px] bg-white/[0.05] p-2">
          <div className="mb-1.5 flex items-center gap-2 text-[12px]">
            <span className="text-2xl">{icon(c.product)}</span>
            <span>{t('mission.daysAgo', { n: c.days })}</span>
            <span>{c.receipt ? `🧾 ${t('mission.receipt')}` : `🚫 ${t('mission.noReceipt')}`}</span>
            <span>{c.opened ? `📭 ${t('mission.opened')}` : `📦 ${t('mission.sealed')}`}</span>
          </div>
          <div className="grid grid-cols-3 gap-1">
            {[0, 1, 2].map((v) => (
              <button key={v} onClick={() => (haptic.tap(), setAns(ans.map((a, k) => (k === i ? v : a))))} className={`rounded-[9px] py-1 text-[11.5px] font-bold ${ans[i] === v ? 'bg-cyan text-[#06222b]' : 'bg-white/[0.08]'}`}>
                {t(`mission.ref.${v}`)}
              </button>
            ))}
          </div>
        </div>
      ))}
      <Btn className="w-full" disabled={ans.includes(null)} onClick={() => onAnswer(ans.map((a) => a ?? 0))}>
        {t('common.done')}
      </Btn>
    </div>
  );
}

// ---------------------------------------------------------------- count

function CountStep({ p, onAnswer }: { p: CountPayload; onAnswer: OnAnswer }) {
  const { t } = useTranslation();
  const [n, setN] = useState<number[]>(() => p.asks.map(() => 0));
  // goods stand in rows like on a real shelf (positions fixed per payload)
  const rows = useMemo(() => {
    const out: number[][] = [];
    for (let i = 0; i < p.shelf.length; i += 6) out.push(p.shelf.slice(i, i + 6));
    return out;
  }, [p.shelf]);
  return (
    <div>
      <p className="mb-2 text-[12.5px] text-white/70">{t('mission.hint.count')}</p>
      <div className="mb-3 rounded-[12px] bg-[#8b5e34]/35 p-2">
        {rows.map((r, k) => (
          <div key={k} className="mb-1 flex justify-around border-b-4 border-[#5b3a1e] pb-0.5 text-2xl last:mb-0">
            {r.map((id, j) => (
              <span key={j}>{icon(id)}</span>
            ))}
          </div>
        ))}
      </div>
      {p.asks.map((a, i) => (
        <div key={i} className="mb-2 flex items-center gap-3">
          <span className="text-2xl">{icon(a)}</span>
          <button className="h-9 w-9 rounded-[10px] bg-white/10 text-lg font-bold" onClick={() => setN(n.map((v, k) => (k === i ? Math.max(0, v - 1) : v)))} aria-label="minus">
            −
          </button>
          <span className="w-8 text-center text-xl font-black">{n[i]}</span>
          <button className="h-9 w-9 rounded-[10px] bg-white/10 text-lg font-bold" onClick={() => (haptic.tap(), setN(n.map((v, k) => (k === i ? v + 1 : v))))} aria-label="plus">
            +
          </button>
        </div>
      ))}
      <Btn className="w-full" onClick={() => onAnswer(n)}>
        {t('mission.report')}
      </Btn>
    </div>
  );
}

// ---------------------------------------------------------------- pack

function PackStep({ p, onAnswer }: { p: PackPayload; onAnswer: OnAnswer }) {
  const { t } = useTranslation();
  const [order, setOrder] = useState<number[]>([]);
  const tag = (id: number) => (RETAIL_PRODUCTS[id]!.heavy ? '⚖️' : RETAIL_PRODUCTS[id]!.fragile ? '⚠️' : '');
  return (
    <div>
      <p className="mb-2 text-[12.5px] text-white/70">{t('mission.hint.pack')}</p>
      <div className="mb-2 flex min-h-[56px] flex-col-reverse items-center justify-start gap-0.5 rounded-b-[20px] border-2 border-t-0 border-white/25 p-1.5" aria-label={t('mission.bag')}>
        {order.map((i) => (
          <span key={i} className="text-xl leading-none">
            {icon(p.items[i]!)}
          </span>
        ))}
      </div>
      <div className="mb-3 grid grid-cols-4 gap-1.5">
        {p.items.map((id, i) => (
          <Tile key={i} on={order.includes(i)} onClick={() => !order.includes(i) && (haptic.tap(), setOrder([...order, i]))} label={`item ${i + 1}`}>
            {icon(id)}
            {tag(id) && <span className="absolute -top-1 right-0 text-[11px]">{tag(id)}</span>}
          </Tile>
        ))}
      </div>
      <div className="flex gap-2">
        <Btn tone="ghost" disabled={!order.length} onClick={() => setOrder(order.slice(0, -1))}>
          ↶
        </Btn>
        <Btn className="flex-1" disabled={order.length < p.items.length} onClick={() => onAnswer(order)}>
          {t('common.done')}
        </Btn>
      </div>
      <p className="mt-2 text-[11px] text-white/50">⚖️ {t('mission.heavy')} · ⚠️ {t('mission.fragile')}</p>
    </div>
  );
}
