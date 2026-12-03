import { useEffect, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getItem, type Appearance } from '@parallel/shared';
import { drawCharacter } from '../game/textures';
import { nameOf } from '../lib/names';

export function Sheet({ title, onClose, children, tall }: { title: ReactNode; onClose: () => void; children: ReactNode; tall?: boolean }) {
  return (
    <div className="absolute inset-0 z-30 flex flex-col justify-end" onClick={onClose}>
      <div
        className={`glass sheet-in safe-bottom mx-auto w-full max-w-xl rounded-t-3xl px-4 pt-3 shadow-2xl ${tall ? 'h-[86%]' : 'max-h-[78%]'} flex flex-col`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mx-auto mb-2 h-1 w-10 rounded-full bg-white/20" />
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 className="truncate text-lg font-bold">{title}</h2>
          <button aria-label="close" className="rounded-full bg-white/10 p-1.5 active:scale-95" onClick={onClose}>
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
    primary: 'bg-accent text-white shadow-[0_4px_0_#5b45c9]',
    gold: 'bg-gold text-ink shadow-[0_4px_0_#c99b2c]',
    mint: 'bg-mint text-ink shadow-[0_4px_0_#2a8f77]',
    danger: 'bg-coral text-white shadow-[0_4px_0_#c44c4c]',
    ghost: 'bg-white/10 text-white',
  };
  return (
    <button
      disabled={disabled}
      onClick={onClick}
      className={`${tones[tone]} ${small ? 'px-3 py-1.5 text-sm' : 'px-4 py-2.5'} rounded-2xl font-semibold transition active:translate-y-[2px] active:shadow-none disabled:opacity-40 ${className}`}
    >
      {children}
    </button>
  );
}

export function Card({ children, className = '', onClick }: { children: ReactNode; className?: string; onClick?: () => void }) {
  return (
    <div onClick={onClick} className={`rounded-2xl bg-white/[0.06] p-3 ${onClick ? 'cursor-pointer active:bg-white/10' : ''} ${className}`}>
      {children}
    </div>
  );
}

export function Row({ label, value }: { label: ReactNode; value: ReactNode }) {
  return (
    <div className="flex items-center justify-between py-1 text-sm">
      <span className="text-white/60">{label}</span>
      <span className="font-semibold">{value}</span>
    </div>
  );
}

export function Bar({ value, max, color = '#8c6cff' }: { value: number; max: number; color?: string }) {
  const p = max > 0 ? Math.max(0, Math.min(1, value / max)) : 0;
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-white/10">
      <div className="h-full rounded-full transition-all" style={{ width: `${p * 100}%`, background: color }} />
    </div>
  );
}

export function Tabs<T extends string>({ value, options, onChange }: { value: T; options: { id: T; label: ReactNode }[]; onChange: (v: T) => void }) {
  return (
    <div className="scroll mb-3 flex gap-1.5 overflow-x-auto">
      {options.map((o) => (
        <button key={o.id} onClick={() => onChange(o.id)} className={`shrink-0 rounded-full px-3 py-1.5 text-sm font-semibold ${o.id === value ? 'bg-accent text-white' : 'bg-white/10 text-white/70'}`}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Empty({ children }: { children?: ReactNode }) {
  const { t } = useTranslation();
  return <div className="py-8 text-center text-sm text-white/50">{children ?? t('common.empty')}</div>;
}

export function Spinner() {
  return <div className="mx-auto my-6 h-8 w-8 animate-spin rounded-full border-4 border-white/15 border-t-accent" />;
}

export function ItemIcon({ id, size = 36 }: { id: string; size?: number }) {
  const def = getItem(id);
  const color = def?.color ?? '#8c6cff';
  const glyph: Record<string, string> = { material: '◆', food: '●', clothing: '▲', vehicle: '■', furniture: '▣', decoration: '✦', collectible: '★', seasonal: '❄', accessory: '◈', tool: '⚒' };
  return (
    <div className="flex shrink-0 items-center justify-center rounded-xl font-bold text-ink" style={{ width: size, height: size, background: color, fontSize: size * 0.45 }} title={nameOf(id)}>
      {glyph[def?.category ?? ''] ?? '◆'}
    </div>
  );
}

export function Avatar({ look, size = 48, className = '' }: { look: Appearance; size?: number; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const g = c.getContext('2d')!;
    g.clearRect(0, 0, c.width, c.height);
    drawCharacter(g, look, 4);
  }, [look]);
  return <canvas ref={ref} width={96} height={176} className={`pixel ${className}`} style={{ height: size, width: (size * 96) / 176 }} />;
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
      <button className="h-8 w-8 rounded-lg bg-white/10" onClick={() => onChange(Math.max(min, value - 1))}>
        −
      </button>
      <input
        inputMode="numeric"
        className="h-8 w-16 rounded-lg bg-white/10 text-center"
        value={value}
        onChange={(e) => {
          const n = Number(e.target.value.replace(/\D/g, ''));
          if (Number.isFinite(n)) onChange(Math.max(min, Math.min(max, n)));
        }}
      />
      <button className="h-8 w-8 rounded-lg bg-white/10" onClick={() => onChange(Math.min(max, value + 1))}>
        +
      </button>
    </div>
  );
}

export const Input = (p: React.InputHTMLAttributes<HTMLInputElement>) => <input {...p} className={`w-full rounded-xl bg-white/10 px-3 py-2 outline-none focus:ring-2 focus:ring-accent ${p.className ?? ''}`} />;
