import { useStore } from '../lib/store';

export function Toasts() {
  const toasts = useStore((s) => s.toasts);
  return (
    <div className="pointer-events-none absolute inset-x-0 top-20 z-50 flex flex-col items-center gap-2 px-4">
      {toasts.map((t) => (
        <div key={t.id} className={`glass toast-in rounded-full px-4 py-2 text-[13px] font-bold ${t.tone === 'err' ? 'text-danger' : t.tone === 'ok' ? 'text-success' : ''}`}>
          {t.text}
        </div>
      ))}
    </div>
  );
}
