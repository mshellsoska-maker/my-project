import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { CLOTH_COLORS, FREE_STYLES, HAIR_COLORS, ITEMS, SKIN_TONES, type Appearance, type WearSlot } from '@parallel/shared';
import { Avatar } from '../ui/kit';

/** All styles known per slot (free + unlockable items), with ownership flags. */
function stylesFor(slot: WearSlot, owned: Set<string>) {
  const all = new Map<string, boolean>();
  for (const s of FREE_STYLES[slot]) all.set(s, true);
  for (const it of ITEMS) if (it.wear?.slot === slot && !all.has(it.wear.style)) all.set(it.wear.style, owned.has(it.id));
  return [...all.entries()];
}

function Swatches({ colors, value, onChange }: { colors: readonly string[]; value: number; onChange: (i: number) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {colors.map((c, i) => (
        <button key={c} onClick={() => onChange(i)} className={`h-7 w-7 rounded-full border-2 ${i === value ? 'border-white' : 'border-transparent'}`} style={{ background: c }} aria-label={c} />
      ))}
    </div>
  );
}

export function Editor({ value, onChange, ownedItems = [] }: { value: Appearance; onChange: (a: Appearance) => void; ownedItems?: string[] }) {
  const { t } = useTranslation();
  const owned = useMemo(() => new Set(ownedItems), [ownedItems]);
  const set = (patch: Partial<Appearance>) => onChange({ ...value, ...patch });
  const slot = (s: WearSlot, colorKey?: keyof Appearance, colors: readonly string[] = CLOTH_COLORS) => (
    <div className="mb-3">
      <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-white/50">{t(`editor.${s}`)}</div>
      <div className="scroll mb-2 flex gap-1.5 overflow-x-auto">
        {stylesFor(s, owned).map(([style, ok]) => (
          <button
            key={style}
            disabled={!ok}
            title={ok ? style : t('editor.locked')}
            onClick={() => set({ [s]: style } as Partial<Appearance>)}
            className={`shrink-0 rounded-xl px-3 py-1.5 text-xs font-semibold ${value[s] === style ? 'bg-accent' : 'bg-white/10'} ${ok ? '' : 'opacity-35'}`}
          >
            {ok ? '' : '🔒 '}
            {style}
          </button>
        ))}
      </div>
      {colorKey && <Swatches colors={colors} value={value[colorKey] as number} onChange={(i) => set({ [colorKey]: i } as Partial<Appearance>)} />}
    </div>
  );
  return (
    <div className="flex flex-col gap-2">
      <div className="flex justify-center rounded-3xl bg-[radial-gradient(circle,#3730a3,transparent_70%)] py-2">
        <Avatar look={value} size={150} />
      </div>
      <div className="mb-3">
        <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-white/50">{t('editor.skin')}</div>
        <Swatches colors={SKIN_TONES} value={value.skin} onChange={(i) => set({ skin: i })} />
      </div>
      {slot('hair', 'hairColor', HAIR_COLORS)}
      {slot('top', 'topColor')}
      {slot('bottom', 'bottomColor')}
      {slot('shoes', 'shoesColor')}
      {slot('hat', 'hatColor')}
      {slot('glasses')}
      {slot('accessory', 'accessoryColor')}
    </div>
  );
}

export function randomLook(): Appearance {
  const r = (n: number) => Math.floor(Math.random() * n);
  const pick = <T,>(a: readonly T[]) => a[r(a.length)]!;
  return {
    skin: r(SKIN_TONES.length),
    hair: pick(FREE_STYLES.hair),
    hairColor: r(HAIR_COLORS.length),
    top: pick(FREE_STYLES.top),
    topColor: r(CLOTH_COLORS.length),
    bottom: pick(FREE_STYLES.bottom),
    bottomColor: r(CLOTH_COLORS.length),
    shoes: 'sneakers',
    shoesColor: r(CLOTH_COLORS.length),
    hat: 'none',
    hatColor: 0,
    glasses: 'none',
    accessory: 'none',
    accessoryColor: 0,
  };
}
