import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Briefcase, Coins, Hammer, MapPin, Sparkles, Trophy } from 'lucide-react';
import { bus } from '../lib/store';
import { Btn } from './kit';

const KEY = 'parallel.tutorial.v1';
const STEPS = [
  { id: 'welcome', icon: Sparkles, color: 'text-cyan' },
  { id: 'move', icon: MapPin, color: 'text-primary' },
  { id: 'work', icon: Briefcase, color: 'text-success' },
  { id: 'money', icon: Coins, color: 'text-reward' },
  { id: 'build', icon: Hammer, color: 'text-coral' },
  { id: 'grow', icon: Trophy, color: 'text-reward' },
] as const;

/** Opens the short how-to-play guide from anywhere (Help screen). */
export const showTutorial = () => bus.dispatchEvent(new CustomEvent('tutorial'));

/** Short how-to-play guide shown once before the first game; can be skipped and reopened from Help. */
export function Tutorial() {
  const { t } = useTranslation();
  const [open, setOpen] = useState(() => {
    try {
      return localStorage.getItem(KEY) !== '1';
    } catch {
      return false;
    }
  });
  const [i, setI] = useState(0);
  useEffect(() => {
    const on = () => {
      setI(0);
      setOpen(true);
    };
    bus.addEventListener('tutorial', on);
    return () => bus.removeEventListener('tutorial', on);
  }, []);
  if (!open) return null;
  const done = () => {
    try {
      localStorage.setItem(KEY, '1');
    } catch {
      /* private mode: show again next time */
    }
    setOpen(false);
  };
  const s = STEPS[i]!;
  const last = i === STEPS.length - 1;
  return (
    <div className="absolute inset-0 z-50 flex items-end justify-center bg-[#0a0d14]/80 p-3 backdrop-blur-sm sm:items-center" role="dialog" aria-modal="true" aria-label={t('tutorial.title')}>
      <div className="safe-bottom w-full max-w-md rounded-[24px] border border-white/10 bg-surface p-5 shadow-2xl">
        <div className="mb-4 flex items-center justify-between">
          <span className="text-xs font-bold tracking-[0.2em] text-muted uppercase">{t('tutorial.title')}</span>
          {!last && (
            <button className="text-xs font-semibold text-muted" onClick={done}>
              {t('tutorial.skip')}
            </button>
          )}
        </div>
        <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-[18px] bg-white/[0.06]">
          <s.icon size={28} className={s.color} />
        </div>
        <h2 className="mb-2 text-xl font-extrabold">{t(`tutorial.${s.id}.title`)}</h2>
        <p className="min-h-[96px] text-[14.5px] leading-relaxed text-white/75">{t(`tutorial.${s.id}.text`)}</p>
        <div className="my-4 flex justify-center gap-1.5">
          {STEPS.map((x, k) => (
            <span key={x.id} className={`h-1.5 rounded-full transition-all ${k === i ? 'w-5 bg-cyan' : 'w-1.5 bg-white/20'}`} />
          ))}
        </div>
        <div className="flex gap-2">
          {i > 0 && (
            <Btn tone="ghost" className="flex-1" onClick={() => setI(i - 1)}>
              {t('tutorial.back')}
            </Btn>
          )}
          <Btn className="flex-[2]" onClick={() => (last ? done() : setI(i + 1))}>
            {last ? t('tutorial.start') : t('tutorial.next')}
          </Btn>
        </div>
      </div>
    </div>
  );
}
