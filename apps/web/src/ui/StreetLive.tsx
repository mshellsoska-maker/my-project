/**
 * Live streets: while the world is on screen, the player is connected to the street server and sees everyone
 * around them walk, talk and react in real time. World3D draws the people (it listens to the `street` events this
 * component relays); this component owns the connection, the quick-message / emote tray, paired-emote requests
 * and "teleport here" for places too far to walk.
 */
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { MessageCircle, Smile } from 'lucide-react';
import { QUICK_MESSAGES, type Emote, type ServerMsg } from '@parallel/shared';
import { post } from '../lib/api';
import { refreshMe } from '../lib/hooks';
import { RtClient, type RtState } from '../lib/rt';
import { bus, useStore } from '../lib/store';
import { EMOTE_ICON, SOLO_EMOTES } from '../screens/interior';
import { Btn } from './kit';

export interface GroundTap {
  x: number;
  y: number;
  /** Can be stood on (not water, not inside a building). */
  open: boolean;
}

export function StreetLive() {
  const { t } = useTranslation();
  const tab = useStore((s) => s.tab);
  const sheet = useStore((s) => s.sheet);
  const me = useStore((s) => s.me);
  const toast = useStore((s) => s.toast);
  const [state, setState] = useState<RtState>('offline');
  const [live, setLive] = useState(false);
  const [tray, setTray] = useState<'say' | 'emote' | null>(null);
  const [ask, setAsk] = useState<{ from: string; name: string; e: Emote } | null>(null);
  const [far, setFar] = useState<GroundTap | null>(null);
  const [log, setLog] = useState<{ k: number; name: string; text: string }[]>([]);
  const rt = useRef<RtClient | null>(null);
  // where I am on the street (my walks move me without a server round-trip to the database) and the last tap
  const mine = useRef<{ id: string; at: [number, number] } | null>(null);
  const lastTap = useRef<GroundTap | null>(null);
  const tr = useRef(t);
  tr.current = t;
  const loc = me?.profile?.location;
  // reconnect when the server moved us (teleport): the ticket carries where we stand
  const posKey = loc ? `${loc.x},${loc.y}` : '';
  const inside = sheet?.kind === 'interior';
  const on = !!me?.profile && tab === 'world' && !inside;

  useEffect(() => {
    if (!on) return;
    const relay = (m: ServerMsg) => {
      bus.dispatchEvent(new CustomEvent('street', { detail: m }));
      switch (m.t) {
        case 'welcome': {
          const m0 = m.members.find((x) => x.id === m.you);
          mine.current = { id: m.you, at: m0?.path[m0.path.length - 1] ?? [0, 0] };
          return setLive(true);
        }
        case 'player_move':
          if (mine.current && m.id === mine.current.id) mine.current.at = m.path[m.path.length - 1] ?? mine.current.at;
          return;
        case 'chat_message': {
          const k = m.at + Math.random();
          setLog((l) => [...l.slice(-2), { k, name: m.name, text: tr.current(`rt.quick.${m.q}`) }]);
          setTimeout(() => setLog((l) => l.filter((x) => x.k !== k)), 9000);
          return;
        }
        case 'emote_request':
          return setAsk({ from: m.from, name: m.name, e: m.e });
        case 'emote_declined':
          return toast(tr.current('rt.declined'), 'info');
        case 'error':
          if (m.code === 'too_far' && lastTap.current) setFar(lastTap.current);
          return;
      }
    };
    const c = new RtClient('street', relay, (s) => {
      setState(s);
      if (s !== 'live') setLive(false);
    });
    rt.current = c;
    return () => {
      c.stop();
      rt.current = null;
      setLive(false);
      bus.dispatchEvent(new CustomEvent('street', { detail: { t: 'kick', reason: 'replaced' } satisfies ServerMsg }));
    };
  }, [on, posKey, toast]);

  // taps on the ground (from World3D): walk there if live and close, otherwise offer a teleport
  useEffect(() => {
    const onGround = (e: Event) => {
      const g = (e as CustomEvent<GroundTap>).detail;
      if (!g.open) return;
      lastTap.current = g;
      const at = mine.current?.at;
      const dist = at ? Math.abs(at[0] - g.x) + Math.abs(at[1] - g.y) : Infinity;
      if (rt.current && live && dist <= 48) {
        setFar(null);
        rt.current.send({ t: 'move', to: [g.x, g.y] });
      } else setFar(g);
    };
    const onPerson = (e: Event) => {
      const d = (e as CustomEvent<{ id: string; e: Emote }>).detail;
      rt.current?.send({ t: 'emote', e: d.e, to: d.id });
    };
    bus.addEventListener('ground', onGround);
    bus.addEventListener('street-emote', onPerson);
    return () => {
      bus.removeEventListener('ground', onGround);
      bus.removeEventListener('street-emote', onPerson);
    };
  }, [live]);

  const teleport = async (g: GroundTap) => {
    setFar(null);
    try {
      await post('/travel', { x: g.x, y: g.y });
      await refreshMe();
    } catch (e) {
      toast(e instanceof Error ? e.message : t('errors.generic'), 'err');
    }
  };

  if (!on) return null;
  return (
    <>
      <div className="pointer-events-none absolute top-[calc(max(env(safe-area-inset-top),var(--tg-safe-top,0px))+86px)] left-3 z-20 flex max-w-[60%] flex-col gap-1" aria-live="polite">
        {log.map((l) => (
          <div key={l.k} className="w-fit truncate rounded-[10px] bg-surface/80 px-2 py-1 text-[12px] backdrop-blur">
            <b className="text-cyan">{l.name}:</b> {l.text}
          </div>
        ))}
      </div>
      {ask && (
        <div className="absolute inset-x-3 top-[calc(max(env(safe-area-inset-top),var(--tg-safe-top,0px))+86px)] z-40 rounded-[16px] border border-white/10 bg-surface/95 p-3 backdrop-blur">
          <div className="mb-2 text-sm font-bold">
            {EMOTE_ICON[ask.e]} {t('rt.ask', { name: ask.name, what: t(`rt.emote.${ask.e}`) })}
          </div>
          <div className="flex gap-2">
            <Btn small tone="mint" className="flex-1" onClick={() => (rt.current?.send({ t: 'emote_reply', from: ask.from, e: ask.e, accept: true }), setAsk(null))}>
              {t('rt.accept')}
            </Btn>
            <Btn small tone="ghost" className="flex-1" onClick={() => (rt.current?.send({ t: 'emote_reply', from: ask.from, e: ask.e, accept: false }), setAsk(null))}>
              {t('rt.decline')}
            </Btn>
          </div>
        </div>
      )}
      <div className="absolute right-3 bottom-[calc(max(env(safe-area-inset-bottom),var(--tg-safe-bottom,0px))+92px)] z-20 flex flex-col items-end gap-2">
        {far && (
          <div className="flex items-center gap-2 rounded-[14px] bg-surface/95 p-2 pl-3 text-[12.5px] backdrop-blur">
            <span>
              📍 {far.x}, {far.y}
            </span>
            <Btn small onClick={() => void teleport(far)}>
              {t('street.teleport')}
            </Btn>
            <button className="px-1 text-white/50" onClick={() => setFar(null)} aria-label={t('common.close')}>
              ✕
            </button>
          </div>
        )}
        {tray && live && (
          <div className="grid w-[min(92vw,360px)] grid-cols-3 gap-1.5 rounded-[16px] bg-surface/95 p-2 backdrop-blur">
            {tray === 'say'
              ? QUICK_MESSAGES.map((q) => (
                  <button key={q} className="rounded-[11px] bg-white/[0.07] px-2 py-2 text-[12px] font-semibold active:bg-white/15" onClick={() => (rt.current?.send({ t: 'say', q }), setTray(null))}>
                    {t(`rt.quick.${q}`)}
                  </button>
                ))
              : SOLO_EMOTES.map((e) => (
                  <button key={e} className="flex items-center justify-center gap-1 rounded-[11px] bg-white/[0.07] px-2 py-2 text-[12px] font-semibold active:bg-white/15" onClick={() => (rt.current?.send({ t: 'emote', e }), setTray(null))}>
                    <span>{EMOTE_ICON[e]}</span> {t(`rt.emote.${e}`)}
                  </button>
                ))}
          </div>
        )}
        <div className="flex gap-2">
          <span className={`self-center rounded-full px-2 py-0.5 text-[10.5px] font-bold ${live ? 'bg-success/15 text-success' : 'bg-white/10 text-white/50'}`} aria-label={t(`rt.state.${live ? 'live' : state}`)}>
            ● {live ? t('street.live') : t('street.offline')}
          </span>
          {live && (
            <>
              <button className={`flex h-10 w-10 items-center justify-center rounded-[13px] ${tray === 'say' ? 'bg-cyan text-[#06222b]' : 'bg-surface/90'}`} onClick={() => setTray(tray === 'say' ? null : 'say')} aria-label={t('rt.sayTitle')}>
                <MessageCircle size={18} />
              </button>
              <button className={`flex h-10 w-10 items-center justify-center rounded-[13px] ${tray === 'emote' ? 'bg-cyan text-[#06222b]' : 'bg-surface/90'}`} onClick={() => setTray(tray === 'emote' ? null : 'emote')} aria-label={t('rt.emoteTitle')}>
                <Smile size={18} />
              </button>
            </>
          )}
        </div>
      </div>
    </>
  );
}
