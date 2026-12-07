import { AnimatePresence, motion } from 'framer-motion'
import { CheckCircle2, AlertCircle } from 'lucide-react'
import { create } from 'zustand'

interface Toast {
  id: number
  text: string
  kind: 'ok' | 'error'
}

interface ToastState {
  toasts: Toast[]
  push(text: string, kind?: Toast['kind']): void
}

let seq = 0
export const useToast = create<ToastState>((set) => ({
  toasts: [],
  push: (text, kind = 'ok') => {
    const id = ++seq
    set((s) => ({ toasts: [...s.toasts.slice(-2), { id, text, kind }] }))
    setTimeout(() => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), 2600)
  },
}))

export const toast = (text: string, kind?: Toast['kind']) => useToast.getState().push(text, kind)

export function Toaster() {
  const toasts = useToast((s) => s.toasts)
  return (
    <div className="pointer-events-none fixed inset-x-0 top-[max(env(safe-area-inset-top),12px)] z-[100] flex flex-col items-center gap-2 px-4">
      <AnimatePresence>
        {toasts.map((t) => (
          <motion.div
            key={t.id}
            layout
            initial={{ opacity: 0, y: -16, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -10, scale: 0.96 }}
            role="status"
            className="flex max-w-md items-center gap-2.5 rounded-2xl bg-ink px-4 py-3 text-sm font-semibold text-bg shadow-lift"
          >
            {t.kind === 'ok' ? <CheckCircle2 size={18} className="shrink-0 text-ok" /> : <AlertCircle size={18} className="shrink-0 text-berry" />}
            {t.text}
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  )
}
