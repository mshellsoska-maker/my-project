import { useTranslation } from 'react-i18next';
import { Briefcase, Globe2, Menu, ShoppingBag, User } from 'lucide-react';
import { useStore, type Tab } from '../lib/store';
import { haptic } from '../lib/telegram';

const ITEMS: { id: Tab; icon: typeof Globe2 }[] = [
  { id: 'world', icon: Globe2 },
  { id: 'character', icon: User },
  { id: 'work', icon: Briefcase },
  { id: 'market', icon: ShoppingBag },
  { id: 'more', icon: Menu },
];

export function Nav() {
  const { t } = useTranslation();
  const tab = useStore((s) => s.tab);
  const setTab = useStore((s) => s.setTab);
  return (
    <nav className="safe-bottom absolute inset-x-0 bottom-0 z-40 px-2">
      <div className="glass mx-auto flex max-w-xl justify-around rounded-2xl px-1 py-1">
        {ITEMS.map(({ id, icon: I }) => (
          <button
            key={id}
            onClick={() => {
              haptic.tap();
              setTab(id);
            }}
            className={`flex flex-1 flex-col items-center gap-0.5 rounded-xl py-1.5 text-[11px] font-semibold transition ${tab === id ? 'bg-accent/90 text-white' : 'text-white/60'}`}
          >
            <I size={20} />
            {t(`nav.${id}`)}
          </button>
        ))}
      </div>
    </nav>
  );
}
