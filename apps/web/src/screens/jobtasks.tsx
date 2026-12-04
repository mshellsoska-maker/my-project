/**
 * Job-themed shift tasks. The payload comes from the server (same generator as the server's scorer); these
 * components only collect the answer. Client-side checks (van capacity, box overlap, part order) are for UX —
 * the server re-scores everything.
 */
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RotateCw, Undo2 } from 'lucide-react';
import {
  DENOMS,
  SKIP,
  deliverDistances,
  type AssemblePayload,
  type AssembleTheme,
  type DeliverPayload,
  type LoadPayload,
  type RegisterPayload,
  type SchedulePayload,
  type StockPayload,
} from '@parallel/game-engine';
import { haptic } from '../lib/telegram';
import { Btn, Card } from '../ui/kit';

type OnAnswer = (a: number[]) => void;

// ---------------------------------------------------------------- deliver
export function DeliverTask({ p, onAnswer }: { p: DeliverPayload; onAnswer: OnAnswer }) {
  const { t } = useTranslation();
  const n = p.stops.length;
  const dist = useMemo(() => deliverDistances(p)!, [p]);
  const [ans, setAns] = useState<number[]>([]);
  const [warn, setWarn] = useState(false);
  // replay the answer: position, load, distance, delivered set
  let at = n;
  let load = 0;
  let km = 0;
  const done = new Set<number>();
  for (const a of ans) {
    km += dist[at]![a]!;
    if (a === n) load = 0;
    else {
      load += p.stops[a]!.size;
      done.add(a);
    }
    at = a;
  }
  useEffect(() => {
    if (done.size === n) onAnswer(ans);
  }, [done.size, n, ans, onAnswer]);
  const tap = (i: number) => {
    if (done.size === n) return;
    if (i === n) {
      if (at !== n) setAns([...ans, n]);
      return;
    }
    if (done.has(i)) return;
    if (load + p.stops[i]!.size > p.capacity) {
      haptic.err();
      setWarn(true);
      setTimeout(() => setWarn(false), 1200);
      return;
    }
    setAns([...ans, i]);
  };
  const cell = 100 / p.grid;
  const pos = (i: number) => (i === n ? p.depot : p.stops[i]!.at);
  const pts = [n, ...ans].map((i) => pos(i));
  const blocked = new Set(p.blocked.map(([x, y]) => `${x},${y}`));
  return (
    <div>
      <div className="mb-2 flex items-center justify-between text-xs font-semibold">
        <span className={warn ? 'text-coral' : 'text-white/70'}>
          🚚 {t('task.load')}: {load}/{p.capacity}
        </span>
        <span className="text-white/70">
          {t('task.distance')}: {km}
        </span>
      </div>
      <div className="relative mx-auto aspect-square w-full max-w-xs overflow-hidden rounded-2xl bg-[#3a4152]">
        {Array.from({ length: p.grid * p.grid }, (_, k) => {
          const x = k % p.grid;
          const y = Math.floor(k / p.grid);
          return (
            <div key={k} className={`absolute ${blocked.has(`${x},${y}`) ? 'bg-[#f59e0b]/25' : (x + y) % 2 ? 'bg-white/[0.03]' : ''}`} style={{ left: `${x * cell}%`, top: `${y * cell}%`, width: `${cell}%`, height: `${cell}%` }}>
              {blocked.has(`${x},${y}`) && <span className="flex h-full items-center justify-center text-sm">🚧</span>}
            </div>
          );
        })}
        <svg className="pointer-events-none absolute inset-0 h-full w-full" viewBox="0 0 100 100">
          <polyline fill="none" stroke="#22d3ee" strokeWidth="1.6" strokeLinejoin="round" strokeDasharray="3 2" points={pts.map(([x, y]) => `${(x + 0.5) * cell},${(y + 0.5) * cell}`).join(' ')} />
        </svg>
        <button onClick={() => tap(n)} className={`absolute flex h-9 w-9 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-xl text-lg ${warn ? 'animate-pulse bg-reward' : 'bg-white'}`} style={{ left: `${(p.depot[0] + 0.5) * cell}%`, top: `${(p.depot[1] + 0.5) * cell}%` }} aria-label={t('task.depot')}>
          🏭
        </button>
        {p.stops.map((s, i) => (
          <button key={i} onClick={() => tap(i)} disabled={done.has(i)} className={`absolute flex h-9 w-9 -translate-x-1/2 -translate-y-1/2 flex-col items-center justify-center rounded-xl text-base leading-none ${done.has(i) ? 'bg-success/80' : 'bg-primary'}`} style={{ left: `${(s.at[0] + 0.5) * cell}%`, top: `${(s.at[1] + 0.5) * cell}%` }} aria-label={`stop ${i + 1}`}>
            {done.has(i) ? '✓' : '🏠'}
            <span className="text-[9px] font-bold">{'📦'.repeat(s.size)}</span>
          </button>
        ))}
        {at !== n && (
          <div className="pointer-events-none absolute -translate-x-1/2 -translate-y-[120%] text-xl" style={{ left: `${(pos(at)[0] + 0.5) * cell}%`, top: `${(pos(at)[1] + 0.5) * cell}%` }}>
            🚚
          </div>
        )}
      </div>
      <div className="mt-2 flex items-center justify-between gap-2">
        <span className="text-[11px] text-white/55">{warn ? t('task.vanFull') : t('task.deliverHint')}</span>
        <Btn small tone="ghost" disabled={!ans.length || done.size === n} onClick={() => setAns(ans.slice(0, -1))}>
          <Undo2 size={14} />
        </Btn>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- stock
const STOCK: Record<StockPayload['theme'], { icon: string; goods: string[] }[]> = {
  warehouse: [
    { icon: '⚙️', goods: ['🔩', '⚙️', '🔧'] },
    { icon: '🧵', goods: ['🧶', '🧵', '👕'] },
    { icon: '🥫', goods: ['🥫', '🍞', '🧃'] },
    { icon: '📄', goods: ['📄', '📚', '✉️'] },
  ],
  farm: [
    { icon: '🥕', goods: ['🥕', '🥔', '🥒'] },
    { icon: '🍎', goods: ['🍎', '🍐', '🍇'] },
    { icon: '🌾', goods: ['🌾', '🌽', '🥜'] },
    { icon: '🥛', goods: ['🥛', '🧀', '🥚'] },
  ],
  store: [
    { icon: '🍞', goods: ['🍞', '🧀', '🍎'] },
    { icon: '👕', goods: ['👕', '👟', '🧢'] },
    { icon: '🔧', goods: ['🔧', '🔨', '🪛'] },
    { icon: '📱', goods: ['📱', '💻', '🎧'] },
  ],
};

export function StockTask({ p, onAnswer }: { p: StockPayload; onAnswer: OnAnswer }) {
  const { t } = useTranslation();
  const [ans, setAns] = useState<number[]>([]);
  const i = ans.length;
  useEffect(() => {
    if (i === p.items.length) onAnswer(ans);
  }, [i, ans, p.items.length, onAnswer]);
  const it = p.items[i];
  const cats = STOCK[p.theme].slice(0, p.shelves);
  return (
    <div className="text-center">
      <div className="mb-2 text-sm text-white/60">
        {Math.min(i + 1, p.items.length)} / {p.items.length}
      </div>
      <div className="relative mx-auto mb-4 flex h-24 w-24 items-center justify-center rounded-2xl bg-[#8b5e34]/40 text-5xl shadow-[inset_0_-6px_0_#0003]">
        {it ? STOCK[p.theme][it.cat]!.goods[it.icon] : '✓'}
        {it?.expired && <span className="absolute -bottom-2 rounded-full bg-coral px-2 py-0.5 text-[10px] font-bold">⚠ {t('task.expired')}</span>}
      </div>
      <div className={`grid gap-2 ${p.bin ? 'grid-cols-3' : 'grid-cols-2'}`}>
        {cats.map((c, k) => (
          <button key={k} disabled={!it} onClick={() => setAns([...ans, k])} className="flex flex-col items-center rounded-2xl border-b-4 border-[#5b3a1e] bg-[#a0703c] py-2 active:translate-y-0.5">
            <span className="text-2xl">{c.icon}</span>
            <span className="text-[11px] font-bold text-[#1c1209]">{t(`task.stock.${p.theme}.${k}`)}</span>
          </button>
        ))}
        {p.bin && (
          <button disabled={!it} onClick={() => setAns([...ans, p.shelves])} className="flex flex-col items-center rounded-2xl border-b-4 border-[#7f1d1d] bg-coral/80 py-2 active:translate-y-0.5">
            <span className="text-2xl">🗑️</span>
            <span className="text-[11px] font-bold">{t('task.bin')}</span>
          </button>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- load
const BOX_COLORS = ['#c08a52', '#d9a066', '#a8743f', '#e0b47a', '#b5814a', '#cf9a5c'];

export function LoadTask({ p, onAnswer }: { p: LoadPayload; onAnswer: OnAnswer }) {
  const { t } = useTranslation();
  const [place, setPlace] = useState<({ cell: number; rot: number } | null)[]>(() => p.boxes.map(() => null));
  const [sel, setSel] = useState<number | null>(null);
  const [rot, setRot] = useState(0);
  const dims = (i: number, r: number) => (r ? { w: p.boxes[i]!.h, h: p.boxes[i]!.w } : p.boxes[i]!);
  const owner = new Map<number, number>();
  place.forEach((pl, i) => {
    if (!pl) return;
    const d = dims(i, pl.rot);
    const x0 = pl.cell % p.w;
    const y0 = Math.floor(pl.cell / p.w);
    for (let y = y0; y < y0 + d.h; y++) for (let x = x0; x < x0 + d.w; x++) owner.set(y * p.w + x, i);
  });
  const filled = owner.size;
  const tapCell = (cell: number) => {
    const o = owner.get(cell);
    if (o !== undefined) {
      // take a placed box back out
      setPlace(place.map((pl, i) => (i === o ? null : pl)));
      setSel(o);
      return;
    }
    if (sel === null) return;
    const d = dims(sel, rot);
    const x0 = cell % p.w;
    const y0 = Math.floor(cell / p.w);
    let ok = x0 + d.w <= p.w && y0 + d.h <= p.h;
    for (let y = y0; ok && y < y0 + d.h; y++) for (let x = x0; ok && x < x0 + d.w; x++) if (owner.has(y * p.w + x)) ok = false;
    if (!ok) return void haptic.err();
    setPlace(place.map((pl, i) => (i === sel ? { cell, rot } : pl)));
    setSel(place.findIndex((pl, i) => !pl && i !== sel) >= 0 ? place.findIndex((pl, i) => !pl && i !== sel) : null);
    setRot(0);
  };
  const submit = () => onAnswer(place.flatMap((pl) => (pl ? [pl.cell, pl.rot] : [SKIP, 0])));
  const sz = Math.min(44, Math.floor(300 / p.w));
  return (
    <div>
      <div className="mb-2 text-xs font-semibold text-white/70">
        {t('task.filled')}: {Math.round((filled / (p.w * p.h)) * 100)}%
      </div>
      <div className="mx-auto w-fit rounded-xl border-4 border-[#475569] bg-[#1e293b] p-1">
        <div className="grid gap-px" style={{ gridTemplateColumns: `repeat(${p.w}, ${sz}px)` }}>
          {Array.from({ length: p.w * p.h }, (_, c) => {
            const o = owner.get(c);
            return <button key={c} onClick={() => tapCell(c)} className="rounded-[3px]" style={{ height: sz, background: o === undefined ? '#334155' : BOX_COLORS[o % BOX_COLORS.length] }} aria-label={`cell ${c}`} />;
          })}
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-end justify-center gap-2">
        {p.boxes.map((b, i) =>
          place[i] ? null : (
            <button key={i} onClick={() => (sel === i ? setRot(1 - rot) : (setSel(i), setRot(0)))} className={`rounded-md p-1 ${sel === i ? 'ring-2 ring-cyan' : ''}`} aria-label={`box ${i + 1}`}>
              <div className="grid gap-px" style={{ gridTemplateColumns: `repeat(${dims(i, sel === i ? rot : 0).w}, 14px)` }}>
                {Array.from({ length: b.w * b.h }, (_, k) => (
                  <div key={k} className="h-[14px] rounded-[2px]" style={{ background: BOX_COLORS[i % BOX_COLORS.length] }} />
                ))}
              </div>
            </button>
          ),
        )}
      </div>
      <div className="mt-3 flex gap-2">
        <Btn small tone="ghost" disabled={sel === null} onClick={() => setRot(1 - rot)}>
          <RotateCw size={14} /> {t('task.rotate')}
        </Btn>
        <Btn small className="flex-1" onClick={submit}>
          {t('task.loaded')}
        </Btn>
      </div>
      <p className="mt-2 text-[11px] text-white/50">{t('task.loadHint')}</p>
    </div>
  );
}

// ---------------------------------------------------------------- assemble
const PART_ICONS: Record<AssembleTheme, string[]> = {
  house: ['🪨', '🧱', '🪵', '🚪', '🪟', '🏠', '🔌', '🎨'],
  bike: ['🚲', '🔱', '⭕', '⛓️', '🦶', '💺', '🛑', '🔔'],
  car: ['🛠️', '⚙️', '🛞', '💺', '🚗', '🚪', '💡', '🎨'],
  machine: ['🟫', '⚡', '⚙️', '➰', '🎛️', '🔌', '🛡️', '▶️'],
};

export function AssembleTask({ p, onAnswer }: { p: AssemblePayload; onAnswer: OnAnswer }) {
  const { t } = useTranslation();
  const [taps, setTaps] = useState<number[]>([]);
  const [bad, setBad] = useState<number | null>(null);
  const done = new Set<number>();
  for (const i of taps) {
    const v = p.tray[i]!;
    if (v < 100 && !done.has(v) && p.parts[v]!.needs.every((x) => done.has(x))) done.add(v);
  }
  useEffect(() => {
    if (done.size === p.parts.length) onAnswer(taps);
  }, [done.size, p.parts.length, taps, onAnswer]);
  const name = (theme: AssembleTheme, id: number) => t(`task.parts.${theme}.${id}`);
  let d = 0;
  const trayTheme = p.tray.map((v) => (v >= 100 ? p.distractorThemes[d++]! : p.theme));
  const tap = (i: number) => {
    const v = p.tray[i]!;
    const ok = v < 100 && !done.has(v) && p.parts[v]!.needs.every((x) => done.has(x));
    if (!ok) {
      haptic.err();
      setBad(i);
      setTimeout(() => setBad(null), 600);
    }
    setTaps([...taps, i]);
  };
  const mistakes = taps.length - done.size;
  return (
    <div>
      <Card className="mb-3 !p-2.5">
        <div className="mb-1 text-[11px] font-bold tracking-wider text-cyan uppercase">
          📐 {t('task.blueprint')}: {t(`task.product.${p.theme}`)}
        </div>
        {p.parts.map((pt) => (
          <div key={pt.id} className={`flex items-center gap-1.5 text-[12.5px] ${done.has(pt.id) ? 'text-success' : 'text-white/75'}`}>
            <span>{done.has(pt.id) ? '✓' : '○'}</span>
            <span>
              {PART_ICONS[p.theme][pt.id]} {name(p.theme, pt.id)}
            </span>
            {pt.needs.length > 0 && <span className="text-white/40">← {pt.needs.map((x) => name(p.theme, x)).join(', ')}</span>}
          </div>
        ))}
      </Card>
      <div className="grid grid-cols-3 gap-2">
        {p.tray.map((v, i) => {
          const id = v >= 100 ? v - 100 : v;
          const used = v < 100 && done.has(v);
          return (
            <button key={i} disabled={used} onClick={() => tap(i)} className={`flex flex-col items-center rounded-2xl py-2 text-2xl transition ${used ? 'bg-success/20 opacity-50' : bad === i ? 'bg-coral' : 'bg-white/10 active:bg-white/20'}`}>
              {PART_ICONS[trayTheme[i]!][id]}
              <span className="mt-0.5 text-[10.5px] leading-tight font-semibold">{name(trayTheme[i]!, id)}</span>
            </button>
          );
        })}
      </div>
      <p className="mt-2 text-[11px] text-white/50">
        {t('task.assembleHint')} {mistakes > 0 && <span className="text-coral">· {t('task.mistakes', { n: mistakes })}</span>}
      </p>
    </div>
  );
}

// ---------------------------------------------------------------- register
const GOODS: Record<RegisterPayload['theme'], string[]> = {
  shop: ['🍞', '🥛', '🧀', '🍎', '🥚', '☕', '🍫', '🧃', '🥫', '🍝', '🧴', '🧻'],
  office: ['📄', '✏️', '📎', '🖨️', '📁', '🖊️', '📒', '📌', '🗂️', '💼', '📐', '🧮'],
};

export function RegisterTask({ p, onAnswer }: { p: RegisterPayload; onAnswer: OnAnswer }) {
  const { t } = useTranslation();
  const [total, setTotal] = useState('');
  const [notes, setNotes] = useState<number[]>(() => DENOMS.map(() => 0));
  const change = notes.reduce((s, n, i) => s + n * DENOMS[i]!, 0);
  return (
    <div>
      <Card className="mb-3 font-mono text-[13px]">
        <div className="mb-1 text-center text-[11px] tracking-[0.3em] text-white/50">{t(`task.receipt.${p.theme}`)}</div>
        {p.lines.map((l, i) => (
          <div key={i} className="flex justify-between gap-2">
            <span>
              {GOODS[p.theme][l.product]} {l.price} × {l.qty}
              {l.discountPct > 0 && <span className="ml-1 rounded bg-success/20 px-1 text-success">−{l.discountPct}%</span>}
            </span>
          </div>
        ))}
        <div className="mt-2 flex justify-between border-t border-dashed border-white/20 pt-2 font-bold">
          <span>{t('task.paid')}</span>
          <span>{p.paid}</span>
        </div>
      </Card>
      <input inputMode="numeric" placeholder={t('task.total')} value={total} onChange={(e) => setTotal(e.target.value.replace(/\D/g, '').slice(0, 6))} className="mb-2 w-full rounded-xl bg-white/10 px-3 py-2" />
      <div className="mb-1 flex items-center justify-between text-xs text-white/60">
        <span>
          {t('task.change')}: <b className="text-white">{change}</b>
        </span>
        <button className="underline" onClick={() => setNotes(DENOMS.map(() => 0))}>
          {t('task.clear')}
        </button>
      </div>
      <div className="mb-3 grid grid-cols-6 gap-1">
        {DENOMS.map((d, i) => (
          <button key={d} onClick={() => setNotes(notes.map((n, k) => (k === i ? Math.min(99, n + 1) : n)))} className={`relative rounded-lg py-2 text-xs font-black ${d >= 50 ? 'bg-success/70 text-[#06281b]' : 'bg-reward/80 text-[#2a1d02]'}`}>
            {d}
            {notes[i]! > 0 && <span className="absolute -right-1 -top-1.5 rounded-full bg-primary px-1 text-[10px] text-white">{notes[i]}</span>}
          </button>
        ))}
      </div>
      <Btn className="w-full" disabled={!total} onClick={() => onAnswer([Number(total), ...notes])}>
        {t('common.done')}
      </Btn>
      <p className="mt-2 text-[11px] text-white/50">{t('task.registerHint')}</p>
    </div>
  );
}

// ---------------------------------------------------------------- schedule
export function ScheduleTask({ p, onAnswer }: { p: SchedulePayload; onAnswer: OnAnswer }) {
  const { t } = useTranslation();
  const [assign, setAssign] = useState<(number | null)[]>(() => p.jobs.map(() => null));
  const [sel, setSel] = useState<number | null>(0);
  const loads = Array.from({ length: p.workers }, (_, w) => assign.reduce<number>((s, a, j) => s + (a === w ? p.jobs[j]! : 0), 0));
  const all = assign.every((a) => a !== null);
  const mk = Math.max(...loads);
  const give = (w: number) => {
    if (sel === null) return;
    const next = assign.map((a, j) => (j === sel ? w : a));
    setAssign(next);
    const free = next.findIndex((a) => a === null);
    setSel(free >= 0 ? free : null);
  };
  return (
    <div>
      <div className="mb-2 flex flex-wrap gap-1.5">
        {p.jobs.map((h, j) => (
          <button key={j} onClick={() => setSel(j)} className={`rounded-xl px-2.5 py-1.5 text-xs font-bold ${sel === j ? 'bg-cyan text-[#06222b]' : assign[j] !== null ? 'bg-white/5 text-white/40' : 'bg-white/12'}`}>
            📋 {t('task.hours', { n: h })}
            {assign[j] !== null && ` → ${assign[j]! + 1}`}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-3 gap-2">
        {loads.map((l, w) => (
          <button key={w} onClick={() => give(w)} className="rounded-2xl bg-white/[0.06] p-2 text-center active:bg-white/10">
            <div className="text-2xl">👷</div>
            <div className="text-[11px] font-semibold">
              {t('task.worker')} {w + 1}
            </div>
            <div className="mt-1 flex h-16 flex-col justify-end overflow-hidden rounded-md bg-white/5">
              <div className="w-full bg-primary/70 transition-all" style={{ height: `${Math.min(100, (l / Math.max(12, mk)) * 100)}%` }} />
            </div>
            <div className="num mt-1 text-xs font-bold">{t('task.hours', { n: l })}</div>
          </button>
        ))}
      </div>
      <div className="mt-2 flex items-center justify-between gap-2">
        <span className="text-[11px] text-white/55">
          {t('task.finishIn')}: <b className="text-white">{t('task.hours', { n: mk })}</b>
        </span>
        <Btn small disabled={!all} onClick={() => onAnswer(assign as number[])}>
          {t('common.done')}
        </Btn>
      </div>
      <p className="mt-1 text-[11px] text-white/50">{t('task.scheduleHint')}</p>
    </div>
  );
}
