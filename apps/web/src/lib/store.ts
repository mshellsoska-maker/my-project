import { create } from 'zustand';
import type { MeDTO } from '@parallel/shared';

export type Tab = 'world' | 'character' | 'work' | 'market' | 'more';
export type Sheet =
  | { kind: 'building'; id: number }
  | { kind: 'plot'; id: number }
  | { kind: 'player'; publicId: string }
  | { kind: 'screen'; screen: string; param?: string | number }
  | { kind: 'interior'; id: number; unit?: number }
  | null;

interface Toast {
  id: number;
  text: string;
  tone: 'ok' | 'err' | 'info';
}

interface State {
  me: MeDTO | null;
  tab: Tab;
  sheet: Sheet;
  toasts: Toast[];
  focus: { x: number; y: number } | null;
  setMe(me: MeDTO | null): void;
  setTab(t: Tab): void;
  open(s: Sheet): void;
  close(): void;
  toast(text: string, tone?: Toast['tone']): void;
  focusOn(x: number, y: number): void;
}

let tid = 0;
export const useStore = create<State>((set) => ({
  me: null,
  tab: 'world',
  sheet: null,
  toasts: [],
  focus: null,
  setMe: (me) => set({ me }),
  setTab: (tab) => set({ tab, sheet: null }),
  open: (sheet) => set({ sheet }),
  close: () => set({ sheet: null }),
  toast: (text, tone = 'info') => {
    const id = ++tid;
    set((s) => ({ toasts: [...s.toasts.slice(-2), { id, text, tone }] }));
    setTimeout(() => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), 3200);
  },
  focusOn: (x, y) => {
    set({ focus: { x, y } });
    bus.dispatchEvent(new CustomEvent('focus', { detail: { x, y } }));
  },
}));

/** Bridge for the 3D world (non-React) to talk to the UI. */
export const bus = new EventTarget();
