import { useTranslation } from 'react-i18next';
import { Briefcase, Globe2, LayoutGrid, ShoppingBag, User } from 'lucide-react';
import { useStore, type Tab } from '../lib/store';
import { haptic } from '../lib/telegram';

const ITEMS: { id: Tab; icon: typeof Globe2 }[] = [
  { id: 'world', icon: Globe2 },
  { id: 'character', icon: User },
  { id: 'work', icon: Briefcase },
  { id: 'market', icon: ShoppingBag },
  { id: 'more', icon: LayoutGrid },
];

/** Floating glass dock. Compact (≈58 px) so the city keeps most of the screen. */
export function Nav() {
  const { t } = useTranslation();
  const tab = useStore((s) => s.tab);
  const setTab = useStore((s) => s.setTab);
  // an interior is a full-screen place of its own with its own controls at the bottom
  const inside = useStore((s) => s.sheet?.kind === 'interior');
  if (inside) return null;
  return (
    <nav className="safe-bottom pointer-events-none absolute inset-x-0 bottom-0 z-40 px-2.5">
      <div className="glass pointer-events-auto mx-auto flex max-w-xl justify-around rounded-[var(--radius-panel)] p-1">
        {ITEMS.map(({ id, icon: I }) => {
          const on = tab === id;
          return (
            <button
              key={id}
              onClick={() => {
                haptic.tap();
                setTab(id);
              }}
              className={`flex flex-1 flex-col items-center gap-0.5 rounded-[16px] py-1 text-[10.5px] font-bold tracking-[0.01em] transition duration-200 ${on ? 'text-white' : 'text-muted active:text-white'}`}
            >
              <span className={`flex h-7 w-11 items-center justify-center rounded-[11px] transition duration-200 ${on ? 'bg-gradient-to-b from-[#7577f5] to-primary-deep shadow-[var(--shadow-glow)]' : ''}`}>
                <I size={18} strokeWidth={on ? 2.4 : 2} />
              </span>
              {t(`nav.${id}`)}
            </button>
          );
        })}
      </div>
    </nav>
  );
}
