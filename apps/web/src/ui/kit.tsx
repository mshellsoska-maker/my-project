import { useEffect, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getItem, type Appearance } from '@parallel/shared';
import { AVATAR_H, AVATAR_W, drawAvatar } from '../game/avatar3d';
import { nameOf } from '../lib/names';

/**
 * Panels. `floating` = compact object card over the world (buildings, plots, players): the city stays visible
 * and tappable around it. Otherwise a full bottom sheet for menus and screens.
 */
export function Sheet({ title, onClose, children, tall, floating, icon }: { title: ReactNode; onClose: () => void; children: ReactNode; tall?: boolean; floating?: boolean; icon?: ReactNode }) {
  if (floating)
    return (
      <div className="!pointer-events-none absolute inset-x-0 bottom-0 z-30 flex justify-center px-2 pb-2">
        <div className="glass card-in pointer-events-auto flex max-h-[52vh] w-full max-w-xl flex-col rounded-[var(--radius-panel)] px-3.5 pb-1 pt-3" onClick={(e) => e.stopPropagation()}>
          <div className="mb-2 flex items-center gap-2.5">
            {icon}
            <h2 className="min-w-0 flex-1 truncate text-[17px] font-bold">{title}</h2>
            <button aria-label="close" className="rounded-full bg-white/8 p-1.5 text-white/70 active:scale-95" onClick={onClose}>
              <X size={16} />
            </button>
          </div>
          <div className="scroll -mx-1 flex-1 px-1 pb-2">{children}</div>
        </div>
      </div>
    );
  return (
    <div className="absolute inset-0 z-30 flex flex-col justify-end bg-[#10141e]/35" onClick={onClose}>
      <div
        className={`glass-strong sheet-in mx-auto flex w-full max-w-xl flex-col rounded-t-[26px] px-4 pt-2.5 ${tall ? 'h-[88%]' : 'max-h-[78%]'}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mx-auto mb-2.5 h-1 w-9 rounded-full bg-white/20" />
        <div className="mb-3 flex items-center justify-between gap-2">
          {icon}
          <h2 className="min-w-0 flex-1 truncate text-xl font-bold">{title}</h2>
          <button aria-label="close" className="rounded-full bg-white/8 p-1.5 text-white/70 active:scale-95" onClick={onClose}>
            <X size={18} />
          </button>
        </div>
        <div className="scroll -mx-1 flex-1 px-1 pb-4">{children}</div>
      </div>
    </div>
  );
}

export function Btn({ children, onClick, tone = 'primary', disabled, small, className = '' }: { children: ReactNode; onClick?: () => void; tone?: 'primary' | 'ghost' | 'gold' | 'danger' | 'mint'; disabled?: boolean; small?: boolean; className?: string }) {
  const tones = {
    primary: 'bg-gradient-to-b from-[#7577f5] to-primary-deep text-white shadow-[var(--shadow-glow)]',
    gold: 'bg-gradient-to-b from-[#fcd34d] to-[#f59e0b] text-[#1c1405] shadow-[0_6px_20px_-8px_rgba(251,191,36,0.8)]',
    mint: 'bg-gradient-to-b from-[#5eead4] to-[#10b981] text-[#04140e] shadow-[0_6px_20px_-8px_rgba(52,211,153,0.8)]',
    danger: 'bg-gradient-to-b from-[#fda4af] to-[#f43f5e] text-white',
    ghost: 'bg-white/8 text-text border border-white/8',
  };
  return (
    <button
      disabled={disabled}
      onClick={onClick}
      className={`${tones[tone]} ${small ? 'px-3 py-1.5 text-[13px]' : 'px-4 py-2.5 text-[15px]'} inline-flex items-center justify-center gap-1.5 rounded-[14px] font-bold tracking-[-0.01em] transition duration-150 active:scale-[0.97] disabled:opacity-40 disabled:shadow-none ${className}`}
    >
      {children}
    </button>
  );
}

export function Card({ children, className = '', onClick }: { children: ReactNode; className?: string; onClick?: () => void }) {
  return (
    <div onClick={onClick} className={`rounded-[16px] border border-white/[0.06] bg-surface/70 p-3 ${onClick ? 'cursor-pointer transition active:scale-[0.99] active:bg-surface2' : ''} ${className}`}>
      {children}
    </div>
  );
}

export function Row({ label, value }: { label: ReactNode; value: ReactNode }) {
  return (
    <div className="flex items-center justify-between py-1 text-sm">
      <span className="text-muted">{label}</span>
      <span className="num font-semibold">{value}</span>
    </div>
  );
}

export function Bar({ value, max, color = '#6366f1' }: { value: number; max: number; color?: string }) {
  const p = max > 0 ? Math.max(0, Math.min(1, value / max)) : 0;
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-white/8">
      <div className="h-full rounded-full transition-all duration-500" style={{ width: `${p * 100}%`, background: `linear-gradient(90deg, ${color}aa, ${color})`, boxShadow: `0 0 10px ${color}66` }} />
    </div>
  );
}

/** Segmented control. */
export function Tabs<T extends string>({ value, options, onChange }: { value: T; options: { id: T; label: ReactNode }[]; onChange: (v: T) => void }) {
  return (
    <div className="scroll mb-3 flex gap-1 overflow-x-auto rounded-[14px] bg-bg/60 p-1">
      {options.map((o) => (
        <button
          key={o.id}
          onClick={() => onChange(o.id)}
          className={`shrink-0 flex-1 rounded-[10px] px-3 py-1.5 text-[13px] font-bold whitespace-nowrap transition ${o.id === value ? 'bg-primary text-white shadow-[var(--shadow-glow)]' : 'text-muted'}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Empty({ children }: { children?: ReactNode }) {
  const { t } = useTranslation();
  return <div className="py-8 text-center text-sm text-muted">{children ?? t('common.empty')}</div>;
}

export function Spinner() {
  return <div className="mx-auto my-6 h-8 w-8 animate-spin rounded-full border-[3px] border-white/10 border-t-cyan" />;
}

export function ItemIcon({ id, size = 36 }: { id: string; size?: number }) {
  const def = getItem(id);
  const color = def?.color ?? '#6366f1';
  const glyph: Record<string, string> = { material: '◆', food: '●', clothing: '▲', vehicle: '■', furniture: '▣', decoration: '✦', collectible: '★', seasonal: '❄', accessory: '◈', tool: '⚒' };
  return (
    <div
      className="flex shrink-0 items-center justify-center rounded-[30%] font-bold text-ink"
      style={{ width: size, height: size, background: `radial-gradient(circle at 30% 25%, #ffffff55, transparent 55%), ${color}`, boxShadow: `inset 0 -3px 0 #0000002a, 0 4px 10px -4px ${color}`, fontSize: size * 0.45 }}
      title={nameOf(id)}
    >
      {glyph[def?.category ?? ''] ?? '◆'}
    </div>
  );
}

export function Avatar({ look, size = 48, className = '' }: { look: Appearance; size?: number; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (ref.current) drawAvatar(ref.current, look);
  }, [look]);
  return <canvas ref={ref} width={AVATAR_W} height={AVATAR_H} className={className} style={{ height: size, width: (size * AVATAR_W) / AVATAR_H }} />;
}

export const fmt = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 0 });

export function duration(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${s % 60}s`;
  const h = Math.floor(m / 60);
  if (h < 48) return `${h}h ${m % 60}m`;
  return `${Math.floor(h / 24)}d ${h % 24}h`;
}

export function Num({ value, onChange, min = 1, max = 9999 }: { value: number; onChange: (n: number) => void; min?: number; max?: number }) {
  return (
    <div className="flex items-center gap-1">
      <button className="h-8 w-8 rounded-[10px] bg-white/8 font-bold" onClick={() => onChange(Math.max(min, value - 1))}>
        −
      </button>
      <input
        inputMode="numeric"
        className="num h-8 w-16 rounded-[10px] bg-white/8 text-center font-semibold"
        value={value}
        onChange={(e) => {
          const n = Number(e.target.value.replace(/\D/g, ''));
          if (Number.isFinite(n)) onChange(Math.max(min, Math.min(max, n)));
        }}
      />
      <button className="h-8 w-8 rounded-[10px] bg-white/8 font-bold" onClick={() => onChange(Math.min(max, value + 1))}>
        +
      </button>
    </div>
  );
}

export const Input = (p: React.InputHTMLAttributes<HTMLInputElement>) => <input {...p} className={`w-full rounded-[12px] border border-white/8 bg-bg/60 px-3 py-2 outline-none focus:border-primary focus:ring-2 focus:ring-primary/40 ${p.className ?? ''}`} />;
