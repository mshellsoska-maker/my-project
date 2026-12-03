import { useStore } from '../lib/store';

export function Toasts() {
  const toasts = useStore((s) => s.toasts);
  return (
    <div className="pointer-events-none absolute inset-x-0 top-24 z-50 flex flex-col items-center gap-2 px-4">
      {toasts.map((t) => (
        <div key={t.id} className={`glass sheet-in rounded-2xl px-4 py-2 text-sm font-semibold ${t.tone === 'err' ? 'text-coral' : t.tone === 'ok' ? 'text-mint' : ''}`}>
          {t.text}
        </div>
      ))}
    </div>
  );
}
