import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, Eye, Hammer, Home, MessageCircle, Paintbrush, Smile, Sofa, Users, X } from 'lucide-react';
import { EMOTES, PAIRED_EMOTES, QUICK_MESSAGES, fitsSlot, planInterior, type Appearance, type DecorSlot, type Emote, type InteriorPlan, type PublicProfileDTO, type RoomDef, type RtMember, type ServerMsg, type ShiftTaskDTO } from '@parallel/shared';
import { DISPLAYS, type MissionStep } from '@parallel/game-engine';
import { Interior3D, type InteriorPerson } from '../game/Interior3D';
import { ApiError, post } from '../lib/api';
import { haptic } from '../lib/telegram';
import { refreshMe, useAction, useApi } from '../lib/hooks';
import { nameOf } from '../lib/names';
import { RtClient, type RtState } from '../lib/rt';
import { useStore } from '../lib/store';
import { Avatar, Btn, ItemIcon, Spinner, fmt } from '../ui/kit';
import { ShopPanel } from './market';
import { BankScreen } from './more';
import { MissionHud, StepPanel, displaySigns, isMission } from './mission';

type Cost = { pc: number; items: Record<string, number> };
export interface InteriorDTO {
  buildingId: number;
  unit: number;
  type: string;
  name: string | null;
  home: boolean;
  level: number;
  renovation: number;
  decor: Record<string, string>;
  seed: number;
  visibility: 'private' | 'friends' | 'public';
  owner: { name: string; publicId: string } | null;
  editor: 'home' | 'business' | null;
  occupants: (InteriorPerson & { profession: string | null })[];
  offer: { kind: 'house' | 'apartment'; price: number; free: number; units: number } | null;
  costs?: { upgrade: Cost | null; renovate: Cost | null };
  regenPct?: number;
  sellBack?: number | null;
  role?: 'owner' | 'worker' | 'visitor';
  rooms?: string[];
}

const human = (s: string) => s.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());

export const EMOTE_ICON: Record<Emote, string> = { wave: '👋', clap: '👏', dance: '💃', nod: '👍', shake: '👎', point: '👉', think: '🤔', phone: '📱', cheer: '🎉', handshake: '🤝', highfive: '🙌' };
export const SOLO_EMOTES = EMOTES.filter((e) => !PAIRED_EMOTES.includes(e));

/** Fallback without a live connection: public rooms for all; staff rooms per the server's list. */
function canEnter(room: RoomDef, d: InteriorDTO): boolean {
  return d.rooms ? d.rooms.includes(room.id) : room.access === 'public' || room.access === 'private';
}

/** Next door to take from room `from` towards room `to` (rooms form a small graph). */
function routeDoor(plan: InteriorPlan, from: string, to: string): string | null {
  const prev = new Map<string, [string, string]>();
  const q = [from];
  const seen = new Set([from]);
  while (q.length) {
    const r = q.shift()!;
    if (r === to) break;
    for (const d of plan.rooms.find((x) => x.id === r)?.doors ?? [])
      if (d.kind !== 'exit' && !seen.has(d.to)) {
        seen.add(d.to);
        prev.set(d.to, [r, d.id]);
        q.push(d.to);
      }
  }
  let cur = to;
  let door: string | null = null;
  while (prev.has(cur)) {
    const [r, d] = prev.get(cur)!;
    door = d;
    if (r === from) return door;
    cur = r;
  }
  return null;
}

interface LiveState {
  room: string;
  you: string;
  members: RtMember[];
  presence: Record<string, number>;
}

export function InteriorScreen({ id, unit }: { id: number; unit?: number }) {
  const { t } = useTranslation();
  const close = useStore((s) => s.close);
  const open = useStore((s) => s.open);
  const toast = useStore((s) => s.toast);
  const me = useStore((s) => s.me);
  const path = `/buildings/${id}/interior${unit !== undefined ? `?unit=${unit}` : ''}`;
  const q = useApi<{ interior: InteriorDTO | null }>(path, { refetchInterval: 30_000 });
  const d = q.data?.interior ?? null;
  // rebuild the plan only when what shapes it changes (the poll returns a new object every time)
  const planKey = d ? JSON.stringify([d.type, d.seed, d.level, d.renovation, d.decor]) : '';
  const plan = useMemo<InteriorPlan | null>(() => {
    if (!planKey) return null;
    const [type, seed, level, renovation, decor] = JSON.parse(planKey) as [string, number, number, number, Record<string, string>];
    return planInterior({ type, seed, level, renovation, decor });
  }, [planKey]);
  const [room, setRoom] = useState<{ id: string; from: string | null } | null>(null);
  const [edit, setEdit] = useState(false);
  const [slot, setSlot] = useState<DecorSlot | null>(null);
  const [panel, setPanel] = useState(false);
  const [rtState, setRtState] = useState<RtState>('connecting');
  const [liveSt, setLiveSt] = useState<LiveState | null>(null);
  const [tray, setTray] = useState<'say' | 'emote' | null>(null);
  const [person, setPerson] = useState<string | null>(null);
  const [ask, setAsk] = useState<{ from: string; name: string; e: Emote } | null>(null);
  const [use, setUse] = useState<{ action: string } | null>(null);
  // the last few room messages as text too: easy to miss a bubble, and screen readers can't see one
  const [log, setLog] = useState<{ k: number; name: string; text: string }[]>([]);
  // work mission at this building (seller at a shop): HUD, station marker, step panels
  const jobs = useApi<{ activeShift: ShiftTaskDTO | null }>(me?.profile?.profession ? '/jobs' : null);
  const ms = isMission(jobs.data?.activeShift) && jobs.data.activeShift.buildingId === id ? jobs.data.activeShift : null;
  const mStep = ms ? ms.mission.steps[ms.progress.length] : undefined;
  const [stepOpen, setStepOpen] = useState(false);
  const [result, setResult] = useState<{ step: MissionStep; score: number; solution: number[] } | null>(null);
  const [findAns, setFindAns] = useState<number[]>([]);
  const [mBusy, setMBusy] = useState(false);
  const pendingObj = useRef<string | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const view = useRef<Interior3D | null>(null);
  const rt = useRef<RtClient | null>(null);
  const goal = useRef<string | null>(null);
  const live = useRef({ d, plan, edit, liveSt });
  live.current = { d, plan, edit, liveSt };
  const leave = () => (useStore.getState().sheet?.kind === 'interior' ? open({ kind: 'building', id }) : close());

  const submitStep = async (answer: number[]) => {
    if (!ms || !mStep || mBusy) return;
    setMBusy(true);
    try {
      const r = await post<{ score: number; solution: number[] }>('/jobs/shift/step', { shiftId: ms.shiftId, step: ms.progress.length, answer });
      if (r.score >= 0.6) haptic.ok();
      else haptic.tap();
      setResult({ step: mStep, score: r.score, solution: r.solution });
      setStepOpen(true);
      setFindAns([]);
      await jobs.refetch();
    } catch (e) {
      haptic.err();
      toast(t(`errors.${e instanceof ApiError ? e.code : 'generic'}`, { defaultValue: (e as Error).message }), 'err');
      await jobs.refetch();
    } finally {
      setMBusy(false);
    }
  };
  const finishMission = async () => {
    if (!ms) return;
    setMBusy(true);
    try {
      const r = await post<{ pay: number; score: number }>('/jobs/shift/complete', { shiftId: ms.shiftId, answer: [] });
      haptic.ok();
      toast(t('work.shiftDone', { pay: r.pay, score: Math.round(r.score * 100) }), 'ok');
      await Promise.all([jobs.refetch(), refreshMe().catch(() => undefined)]);
    } catch (e) {
      haptic.err();
      toast(t(`errors.${e instanceof ApiError ? e.code : 'generic'}`, { defaultValue: (e as Error).message }), 'err');
    } finally {
      setMBusy(false);
    }
  };
  /** Objects the mission takes over: the current station, or any display while helping customers find goods. */
  const missionWants = (obId: string) => !!mStep && ((mStep.kind === 'find' && (DISPLAYS as readonly string[]).includes(obId)) || obId === mStep.station);
  const missionTap = (obId: string) => {
    if (!mStep || !missionWants(obId)) return;
    if (mStep.kind === 'find') {
      const next = [...findAns, (DISPLAYS as readonly string[]).indexOf(obId)];
      haptic.tap();
      setFindAns(next);
      if (next.length >= (mStep.payload as { asks: number[] }).asks.length) void submitStep(next);
      return;
    }
    setResult(null);
    setStepOpen(true);
  };

  const handlers = useRef({ leave, toast, t, missionWants, missionTap });
  handlers.current = { leave, toast, t, missionWants, missionTap };
  useEffect(() => {
    if (!canvas.current) return;
    const v = new Interior3D(canvas.current, {
      onDoor: (to, door, doorId) => {
        const { d: dd, plan: pp, liveSt: ls } = live.current;
        if (ls && rt.current) return rt.current.send({ t: 'door', id: doorId });
        const target = pp?.rooms.find((r) => r.id === to);
        if (!target || !dd) return;
        if (!canEnter(target, dd)) return handlers.current.toast(handlers.current.t('interior.staffOnly'), 'info');
        setRoom({ id: to, from: door });
      },
      onExit: () => handlers.current.leave(),
      onSlot: (s) => setSlot(s),
      onWalk: (x, y) => rt.current?.send({ t: 'move', to: [x, y] }),
      onUse: (ob, action) => {
        if (handlers.current.missionWants(ob.id)) return;
        rt.current?.send({ t: 'interact', obj: ob.id, action });
      },
      onObject: (ob) => handlers.current.missionTap(ob.id),
      onPerson: (pid) => setPerson(pid),
    });
    view.current = v;
    return () => {
      v.dispose();
      view.current = null;
    };
  }, []);

  // the live room server: everyone inside sees everyone else move, talk and react
  useEffect(() => {
    const c = new RtClient({ buildingId: id, unit }, (m) => onServer(m), setRtState);
    rt.current = c;
    return () => {
      c.stop();
      rt.current = null;
    };
  }, [id, unit]);

  const onServer = (m: ServerMsg) => {
    const v = view.current;
    const { t: tt, toast: say } = handlers.current;
    switch (m.t) {
      case 'welcome':
        return setLiveSt({ room: m.room, you: m.you, members: m.members, presence: m.presence });
      case 'room_enter': {
        setLiveSt((s) => (s ? { ...s, room: m.room, members: m.members } : s));
        // walking somewhere through several rooms (room chips): keep going
        const pp = live.current.plan;
        if (goal.current && pp) {
          if (goal.current === m.room) goal.current = null;
          else setTimeout(() => {
            const next = goal.current && routeDoor(pp, m.room, goal.current);
            if (next) view.current?.useDoor(next);
          }, 350);
        }
        return;
      }
      case 'player_join':
        v?.join(m.m);
        return setLiveSt((s) => (s ? { ...s, members: [...s.members.filter((x) => x.id !== m.m.id), m.m] } : s));
      case 'player_leave':
        v?.leave(m.id);
        return setLiveSt((s) => (s ? { ...s, members: s.members.filter((x) => x.id !== m.id) } : s));
      case 'player_move':
        return v?.move(m.id, m.path);
      case 'player_update':
        return v?.update(m.id, m.pose, m.obj, m.path);
      case 'chat_message': {
        const text = tt(`rt.quick.${m.q}`);
        v?.say(m.id, text);
        const k = m.at + Math.random();
        setLog((l) => [...l.slice(-2), { k, name: m.name, text }]);
        setTimeout(() => setLog((l) => l.filter((x) => x.k !== k)), 9000);
        return;
      }
      case 'player_emote':
        return v?.emote(m.id, m.e, EMOTE_ICON[m.e]);
      case 'emote_request':
        return setAsk({ from: m.from, name: m.name, e: m.e });
      case 'emote_declined':
        return say(tt('rt.declined'), 'info');
      case 'presence_update':
        return setLiveSt((s) => (s ? { ...s, presence: m.rooms } : s));
      case 'open':
        return setUse({ action: m.action });
      case 'exit':
        return handlers.current.leave();
      case 'error':
        if (m.code === 'no_access') {
          goal.current = null;
          return say(tt('interior.staffOnly'), 'info');
        }
        if (m.code === 'busy') return say(tt('rt.busy'), 'info');
        return;
      case 'kick':
        if (m.reason === 'replaced') say(tt('rt.replaced'), 'info');
        return;
    }
  };

  const roomId = liveSt?.room ?? room?.id ?? plan?.entry.room ?? '';
  const from = room?.from ?? null;
  const look = (me?.profile?.appearance as Appearance | undefined) ?? null;
  // by value: /me refreshes (pay, XP) must not rebuild the room mid-walk and drop the pending door or use
  const lookKey = look ? JSON.stringify(look) : '';
  // offline view: redraw on a room change, a new plan or when people come and go — not on every poll
  const peopleKey = d ? d.occupants.map((o) => `${o.publicId}:${o.role}`).join(',') : '';
  useEffect(() => {
    const { d: dd, plan: pp, edit: ed, liveSt: ls } = live.current;
    if (!pp || !dd || !view.current) return;
    if (ls) view.current.live(pp, ls.room, ls.members, ls.you, ed);
    else view.current.show(pp, roomId, from ?? pp.entry.door, dd.occupants, look, ed);
    // members join/leave incrementally in live mode; a full redraw only on a new room or plan
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plan, roomId, from, liveSt ? 'live' : peopleKey, lookKey, !!liveSt]);
  useEffect(() => view.current?.setSlots(edit), [edit]);
  // mission overlay: category signs on displays, a marker over the next station, a box in hand while restocking
  const carry = !!mStep && mStep.kind === 'shelve' && ms?.mission.steps[ms.progress.length - 1]?.kind === 'pickup';
  const overlayKey = ms ? `${ms.shiftId}:${ms.progress.length}:${roomId}` : '';
  useEffect(() => {
    if (!view.current) return;
    if (!ms) return view.current.setMission({}, null, false);
    view.current.setMission(displaySigns(ms.mission, t), mStep && mStep.kind !== 'find' ? mStep.station : null, carry);
    // "Go" from another room: once there, walk on to the station
    if (pendingObj.current && mStep?.room === roomId) {
      const obj = pendingObj.current;
      pendingObj.current = null;
      setTimeout(() => view.current?.useObject(obj), 450);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [overlayKey, carry, plan]);
  const goStation = () => {
    if (!mStep) return;
    if (mStep.room === roomId) view.current?.useObject(mStep.station);
    else {
      pendingObj.current = mStep.station;
      goRoom(mStep.room);
    }
  };
  useEffect(() => {
    if (rtState === 'offline') setLiveSt(null);
  }, [rtState]);

  if (q.error) {
    return (
      <Overlay>
        <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
          <Eye size={32} className="text-muted" />
          <p className="text-sm text-white/70">{t('interior.private')}</p>
          <Btn tone="ghost" onClick={leave}>
            {t('interior.back')}
          </Btn>
        </div>
      </Overlay>
    );
  }
  const current = plan?.rooms.find((r) => r.id === roomId);
  const title = d ? (d.name ?? nameOf(d.type)) : '…';
  const inside = liveSt ? Object.values(liveSt.presence).reduce((a, b) => a + b, 0) : (d?.occupants.length ?? 0);
  const goRoom = (rid: string) => {
    if (!liveSt || !plan) return setRoom({ id: rid, from: null });
    if (rid === liveSt.room) return;
    const next = routeDoor(plan, liveSt.room, rid);
    if (!next) return;
    goal.current = rid;
    view.current?.useDoor(next);
  };
  const others = liveSt?.members.filter((m) => m.id !== liveSt.you) ?? [];
  const target = person ? liveSt?.members.find((m) => m.id === person) : undefined;
  return (
    <Overlay>
      <canvas ref={canvas} className="absolute inset-0 h-full w-full touch-none" aria-label={t('interior.view')} data-people={liveSt ? liveSt.members.length : undefined} />
      {!d && (
        <div className="absolute inset-0 flex items-center justify-center">
          <Spinner />
        </div>
      )}
      <div className="safe-top absolute inset-x-0 top-0 flex items-start gap-2 p-3">
        <button onClick={leave} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[13px] bg-surface/90 backdrop-blur" aria-label={t('interior.back')}>
          <ArrowLeft size={20} />
        </button>
        <div className="min-w-0 flex-1 rounded-[14px] bg-surface/85 px-3 py-1.5 backdrop-blur">
          <div className="flex items-center gap-1.5 truncate text-sm font-extrabold">
            <span className="truncate">
              {title}
              {d?.unit ? ` · ${t('interior.apt', { n: d.unit })}` : ''}
            </span>
            <span className={`ml-auto h-2 w-2 shrink-0 rounded-full ${liveSt ? 'bg-success' : rtState === 'connecting' ? 'bg-reward' : 'bg-white/25'}`} title={t(`rt.state.${liveSt ? 'live' : rtState}`)} aria-label={t(`rt.state.${liveSt ? 'live' : rtState}`)} />
          </div>
          <div className="flex items-center gap-2 truncate text-[11.5px] text-muted">
            <span>
              {current ? t(`interior.room.${current.name}`, { defaultValue: human(current.name) }) : ''}
              {current && plan?.rooms.some((r) => r.floor !== current.floor) ? ` · ${t('interior.floorN', { n: current.floor })}` : ''}
            </span>
            {d?.owner && <span>· {t('interior.ownerOf', { name: d.owner.name })}</span>}
            {inside > 0 && (
              <span className="flex items-center gap-0.5">
                · <Users size={11} /> {inside}
              </span>
            )}
          </div>
        </div>
      </div>
      {ms && (
        <div className="absolute inset-x-3 top-[calc(max(env(safe-area-inset-top),var(--tg-safe-top,0px))+66px)] z-30">
          <MissionHud s={ms} room={roomId} findDone={findAns.length} onGo={goStation} onFinish={() => void finishMission()} finishing={mBusy} canFinish={Date.now() >= ms.minCompleteAt - 2000} />
        </div>
      )}
      <div className={`pointer-events-none absolute ${ms ? 'top-[calc(max(env(safe-area-inset-top),var(--tg-safe-top,0px))+150px)]' : 'top-[calc(max(env(safe-area-inset-top),var(--tg-safe-top,0px))+68px)]'} left-3 flex max-w-[70%] flex-col gap-1`} aria-live="polite" aria-label={t('rt.sayTitle')}>
        {log.map((l) => (
          <div key={l.k} className="w-fit truncate rounded-[10px] bg-surface/75 px-2 py-1 text-[12px] backdrop-blur">
            <b className="text-cyan">{l.name}:</b> {l.text}
          </div>
        ))}
      </div>
      {ask && (
        <div className="absolute inset-x-3 top-[calc(max(env(safe-area-inset-top),var(--tg-safe-top,0px))+70px)] z-50 rounded-[16px] border border-white/10 bg-surface/95 p-3 backdrop-blur">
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
      {plan && d && (
        <div className="safe-bottom absolute inset-x-0 bottom-0 p-3">
          {tray && liveSt && (
            <div className="mb-2 grid grid-cols-3 gap-1.5 rounded-[16px] bg-surface/95 p-2 backdrop-blur">
              {tray === 'say'
                ? QUICK_MESSAGES.map((qm) => (
                    <button key={qm} className="rounded-[11px] bg-white/[0.07] px-2 py-2 text-[12px] font-semibold active:bg-white/15" onClick={() => (rt.current?.send({ t: 'say', q: qm }), setTray(null))}>
                      {t(`rt.quick.${qm}`)}
                    </button>
                  ))
                : SOLO_EMOTES.map((e) => (
                    <button key={e} className="flex items-center justify-center gap-1 rounded-[11px] bg-white/[0.07] px-2 py-2 text-[12px] font-semibold active:bg-white/15" onClick={() => (rt.current?.send({ t: 'emote', e }), setTray(null))}>
                      <span>{EMOTE_ICON[e]}</span> {t(`rt.emote.${e}`)}
                    </button>
                  ))}
            </div>
          )}
          <div className="mb-2 flex gap-1.5 overflow-x-auto pb-1">
            {plan.rooms.map((r) => {
              const ok = canEnter(r, d);
              const n = liveSt?.presence[r.id] ?? 0;
              return (
                <button
                  key={r.id}
                  disabled={!ok}
                  onClick={() => goRoom(r.id)}
                  className={`shrink-0 rounded-full px-3 py-1.5 text-[12px] font-bold ${r.id === roomId ? 'bg-cyan text-[#06222b]' : ok ? 'bg-surface/90 text-text' : 'bg-surface/60 text-white/30'}`}
                >
                  {t(`interior.room.${r.name}`, { defaultValue: human(r.name) })}
                  {!ok && ' 🔒'}
                  {n > 0 && <span className="ml-1 opacity-70">· {n}</span>}
                </button>
              );
            })}
          </div>
          <div className="flex gap-2">
            {liveSt && (
              <>
                <button className={`flex h-9 w-11 shrink-0 items-center justify-center rounded-[13px] ${tray === 'say' ? 'bg-cyan text-[#06222b]' : 'bg-surface/90'}`} onClick={() => setTray(tray === 'say' ? null : 'say')} aria-label={t('rt.sayTitle')}>
                  <MessageCircle size={18} />
                </button>
                <button className={`flex h-9 w-11 shrink-0 items-center justify-center rounded-[13px] ${tray === 'emote' ? 'bg-cyan text-[#06222b]' : 'bg-surface/90'}`} onClick={() => setTray(tray === 'emote' ? null : 'emote')} aria-label={t('rt.emoteTitle')}>
                  <Smile size={18} />
                </button>
              </>
            )}
            {d.editor === 'home' && (
              <Btn small tone={edit ? 'mint' : 'ghost'} className="flex-1 bg-surface/90" onClick={() => setEdit(!edit)}>
                <Sofa size={15} /> {edit ? t('interior.done') : t('interior.furnish')}
              </Btn>
            )}
            {(d.editor || d.offer) && (
              <Btn small className="flex-1" tone={d.offer && !d.editor ? 'gold' : 'primary'} onClick={() => setPanel(true)}>
                {d.editor ? (
                  <>
                    <Hammer size={15} /> {d.home ? t('interior.myHome') : t('interior.premises')}
                  </>
                ) : (
                  <>
                    <Home size={15} /> {t('interior.buyFor', { pc: fmt(d.offer!.price) })}
                  </>
                )}
              </Btn>
            )}
            {!d.editor && !d.offer && others.length > 0 && <div className="flex-1 self-center truncate text-right text-[11.5px] text-white/60">{t('rt.tapPerson')}</div>}
          </div>
          {edit && <p className="mt-1.5 rounded-lg bg-surface/85 px-2 py-1 text-center text-[11.5px] text-cyan">{t('interior.furnishHint')}</p>}
        </div>
      )}
      {slot && d && <SlotPicker d={d} slot={slot} onClose={() => setSlot(null)} />}
      {panel && d && <ManagePanel d={d} onClose={() => setPanel(false)} />}
      {target && <PersonMenu m={target} onClose={() => setPerson(null)} onEmote={(e) => (rt.current?.send({ t: 'emote', e, to: target.id }), setPerson(null))} />}
      {use && d && <UsePanel action={use.action} d={d} onClose={() => setUse(null)} />}
      {ms && stepOpen && (result || mStep) && (
        <StepPanel
          s={ms}
          step={result?.step ?? mStep!}
          result={result}
          onAnswer={(a) => void submitStep(a)}
          onClose={() => {
            setStepOpen(false);
            setResult(null);
          }}
        />
      )}
    </Overlay>
  );
}

/** Tapped another player: who they are and what you can do together. Every offer needs their consent. */
function PersonMenu({ m, onClose, onEmote }: { m: RtMember; onClose: () => void; onEmote: (e: Emote) => void }) {
  const { t } = useTranslation();
  const open = useStore((s) => s.open);
  const q = useApi<{ profile: PublicProfileDTO }>(`/players/${m.id}`);
  const p = q.data?.profile;
  const add = useAction('POST', '/friends/request', { invalidate: [[`/players/${m.id}`]], ok: t('rt.sent') });
  const block = useAction('POST', `/friends/${m.id}/block`, { invalidate: [[`/players/${m.id}`]], ok: t('rt.blocked') });
  return (
    <Drawer title={m.name} onClose={onClose}>
      <div className="mb-3 flex items-center gap-3">
        <div className="rounded-[16px] bg-gradient-to-b from-primary/35 to-transparent px-1.5 pt-1">
          <Avatar look={m.look} size={64} />
        </div>
        <div className="min-w-0 text-[13px]">
          {p ? (
            <>
              <div className="text-white/70">{t('common.lv', { n: p.level })}{p.profession ? ` · ${nameOf(p.profession)}` : ''}</div>
              {m.title && <div className="text-white/70">{m.title}</div>}
              {p.org && <div className="truncate text-white/60">🏢 {p.org.name}</div>}
            </>
          ) : (
            <Spinner />
          )}
        </div>
      </div>
      <div className="mb-2 text-[11px] font-bold tracking-wider text-muted uppercase">{t('rt.together')}</div>
      <div className="mb-3 grid grid-cols-3 gap-1.5">
        {(['wave', 'handshake', 'highfive'] as Emote[]).map((e) => (
          <button key={e} className="flex flex-col items-center gap-0.5 rounded-[12px] bg-white/[0.07] py-2 text-[12px] font-semibold active:bg-white/15" onClick={() => onEmote(e)}>
            <span className="text-lg">{EMOTE_ICON[e]}</span>
            {t(`rt.emote.${e}`)}
          </button>
        ))}
      </div>
      <p className="mb-3 text-[11.5px] leading-snug text-white/50">{t('rt.consent')}</p>
      <div className="grid grid-cols-2 gap-2">
        <Btn small tone="ghost" onClick={() => open({ kind: 'player', publicId: m.id })}>
          {t('rt.profile')}
        </Btn>
        {p && (p.friendship === 'none' || p.friendship === 'pending_in') ? (
          <Btn small onClick={() => add.mutate({ player: m.id } as never)}>
            {p.friendship === 'pending_in' ? t('friends.accept') : t('friends.add')}
          </Btn>
        ) : (
          <Btn small tone="ghost" disabled>
            {p?.friendship === 'friends' ? `✓ ${t('rt.friends')}` : '…'}
          </Btn>
        )}
        <Btn small tone="ghost" onClick={() => open({ kind: 'screen', screen: 'trades', param: m.id })}>
          {t('trade.offer')}
        </Btn>
        <Btn small tone="ghost" onClick={() => open({ kind: 'screen', screen: 'chat', param: m.id })}>
          💬 {t('chat.open')}
        </Btn>
        <Btn small tone="ghost" onClick={() => open({ kind: 'screen', screen: 'report', param: `player:${m.id}` })}>
          ⚑ {t('report.title')}
        </Btn>
        <Btn small tone="ghost" onClick={() => block.mutate({} as never, { onSuccess: onClose })}>
          {t('friends.block')}
        </Btn>
      </div>
    </Drawer>
  );
}

/** Using things inside: the ATM opens the bank, a till or a shelf the shop, a computer the job. */
function UsePanel({ action, d, onClose }: { action: string; d: InteriorDTO; onClose: () => void }) {
  const { t } = useTranslation();
  const setTab = useStore((s) => s.setTab);
  const close = useStore((s) => s.close);
  const title = t(`rt.use.${action}`, { defaultValue: t('rt.use.info') });
  let body: React.ReactNode;
  if (action === 'atm' || action === 'bank') body = <BankScreen />;
  else if (action === 'shop') body = <ShopPanel buildingId={d.buildingId} />;
  else if (action === 'work')
    body = (
      <>
        <p className="mb-3 text-sm text-white/70">{t('rt.workHint')}</p>
        <Btn className="w-full" onClick={() => (close(), setTab('work'))}>
          {t('rt.openWork')}
        </Btn>
      </>
    );
  else body = <p className="text-sm text-white/70">{t(`rt.useHint.${action}`, { defaultValue: t('rt.useHint.info') })}</p>;
  return (
    <Drawer title={title} onClose={onClose}>
      {body}
    </Drawer>
  );
}

function Overlay({ children }: { children: React.ReactNode }) {
  return <div className="absolute inset-0 z-40 bg-[#0d1119]">{children}</div>;
}

function Drawer({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="absolute inset-0 z-50 flex items-end bg-black/40" onClick={onClose}>
      <div className="safe-bottom max-h-[75%] w-full overflow-y-auto rounded-t-[24px] border-t border-white/10 bg-surface p-4" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-center justify-between">
          <span className="text-base font-extrabold">{title}</span>
          <button onClick={onClose} aria-label="close">
            <X size={20} className="text-muted" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function SlotPicker({ d, slot, onClose }: { d: InteriorDTO; slot: DecorSlot; onClose: () => void }) {
  const { t } = useTranslation();
  const inv = useApi<{ items: { itemId: string; qty: number }[] }>('/inventory');
  const path = `/buildings/${d.buildingId}/interior${d.unit ? `?unit=${d.unit}` : ''}`;
  const put = useAction<unknown, { itemId: string | null }>('PUT', `/buildings/${d.buildingId}/interior/decor`, { invalidate: [[path], ['/inventory']], ok: t('interior.placed') });
  const current = d.decor[slot.id] ?? null;
  const fit = (inv.data?.items ?? []).filter((i) => i.qty > 0 && fitsSlot(i.itemId, slot));
  const set = (itemId: string | null) => put.mutate({ unit: d.unit, slot: slot.id, itemId } as never, { onSuccess: onClose });
  return (
    <Drawer title={t('interior.slotTitle', { w: slot.w, d: slot.d })} onClose={onClose}>
      {current && (
        <div className="mb-3 flex items-center gap-3 rounded-[14px] bg-white/[0.05] p-2">
          <ItemIcon id={current} />
          <span className="flex-1 text-sm font-semibold">{nameOf(current)}</span>
          <Btn small tone="ghost" disabled={put.isPending} onClick={() => set(null)}>
            {t('interior.remove')}
          </Btn>
        </div>
      )}
      {!inv.data ? (
        <Spinner />
      ) : fit.length === 0 ? (
        <p className="text-[13px] leading-snug text-white/60">{t('interior.noFurniture')}</p>
      ) : (
        <div className="grid grid-cols-3 gap-2">
          {fit.map((i) => (
            <button key={i.itemId} data-furniture={i.itemId} disabled={put.isPending} onClick={() => set(i.itemId)} className="flex flex-col items-center gap-1 rounded-[14px] bg-white/[0.06] p-2 active:bg-white/10">
              <ItemIcon id={i.itemId} />
              <span className="text-center text-[11px] font-semibold leading-tight">{nameOf(i.itemId)}</span>
              <span className="text-[10px] text-muted">×{i.qty}</span>
            </button>
          ))}
        </div>
      )}
      <p className="mt-3 text-[11px] text-white/45">{t('interior.comfortHint')}</p>
    </Drawer>
  );
}

function CostLine({ c }: { c: Cost }) {
  return (
    <div className="my-1.5 flex flex-wrap items-center gap-1.5 text-[12px]">
      <span className="chip pl-2 text-gold">{fmt(c.pc)} PC</span>
      {Object.entries(c.items).map(([k, v]) => (
        <span key={k} className="chip gap-1 pl-1">
          <ItemIcon id={k} size={18} /> ×{v}
        </span>
      ))}
    </div>
  );
}

function ManagePanel({ d, onClose }: { d: InteriorDTO; onClose: () => void }) {
  const { t } = useTranslation();
  const path = `/buildings/${d.buildingId}/interior${d.unit ? `?unit=${d.unit}` : ''}`;
  const inv = [[path], [`/buildings/${d.buildingId}/interior`], ['/homes/mine'], [`/world/buildings/${d.buildingId}`], [`/buildings/${d.buildingId}/business`]];
  const buy = useAction('POST', `/buildings/${d.buildingId}/home/buy`, { invalidate: inv, idempotent: true, ok: t('interior.bought') });
  const upgrade = useAction('POST', `/buildings/${d.buildingId}/interior/upgrade`, { invalidate: inv, idempotent: true, ok: t('interior.upgraded') });
  const renovate = useAction('POST', `/buildings/${d.buildingId}/interior/renovate`, { invalidate: inv, idempotent: true, ok: t('interior.renovated') });
  const vis = useAction<unknown, { unit: number; visibility: string }>('PUT', `/buildings/${d.buildingId}/interior/visibility`, { invalidate: inv, ok: '✓' });
  const sell = useAction('POST', '/homes/mine/sell', { invalidate: inv, ok: t('interior.sold') });
  const [confirm, setConfirm] = useState(false);
  if (!d.editor && d.offer)
    return (
      <Drawer title={d.offer.kind === 'house' ? t('interior.houseForSale') : t('interior.aptForSale')} onClose={onClose}>
        <p className="mb-2 text-[13px] leading-snug text-white/70">{t('interior.buyHint')}</p>
        {d.offer.kind === 'apartment' && <p className="mb-2 text-[12.5px] text-muted">{t('interior.freeUnits', { n: d.offer.free, of: d.offer.units })}</p>}
        <Btn tone="gold" className="w-full" disabled={buy.isPending || d.offer.free < 1} onClick={() => buy.mutate({} as never, { onSuccess: onClose })}>
          {t('interior.buyFor', { pc: fmt(d.offer.price) })}
        </Btn>
      </Drawer>
    );
  return (
    <Drawer title={d.home ? t('interior.myHome') : t('interior.premises')} onClose={onClose}>
      {d.home && (
        <div className="mb-3 grid grid-cols-3 gap-2 text-center">
          <Stat label={t('interior.level')} value={`${d.level}/5`} />
          <Stat label={t('interior.finish')} value={t(`interior.tier.${d.renovation}`)} />
          <Stat label={t('interior.regen')} value={`+${d.regenPct ?? 0}%`} />
        </div>
      )}
      {!d.home && <p className="mb-3 text-[12.5px] leading-snug text-white/65">{t('interior.premisesHint')}</p>}
      {d.costs?.upgrade && (
        <div className="mb-3 rounded-[14px] border border-white/8 p-3">
          <div className="text-sm font-semibold">{t('interior.addRoom', { room: t(`interior.room.${['', 'study', 'guest_room', 'gym', 'home_cinema'][d.level] ?? ''}`, { defaultValue: '' }) })}</div>
          <CostLine c={d.costs.upgrade} />
          <Btn small className="w-full" disabled={upgrade.isPending} onClick={() => upgrade.mutate({ unit: d.unit } as never)}>
            <Hammer size={14} /> {t('interior.upgrade')}
          </Btn>
        </div>
      )}
      {d.costs?.renovate && (
        <div className="mb-3 rounded-[14px] border border-white/8 p-3">
          <div className="text-sm font-semibold">{t('interior.renovateTo', { tier: t(`interior.tier.${d.renovation + 1}`) })}</div>
          <p className="text-[11px] text-white/50">{d.home ? t('interior.renovateHomeHint') : t('interior.renovateBizHint')}</p>
          <CostLine c={d.costs.renovate} />
          <Btn small tone="gold" className="w-full" disabled={renovate.isPending} onClick={() => renovate.mutate({ unit: d.unit } as never)}>
            <Paintbrush size={14} /> {t('interior.renovate')}
          </Btn>
        </div>
      )}
      {d.home && (
        <div className="mb-3 rounded-[14px] border border-white/8 p-3">
          <div className="mb-1.5 text-sm font-semibold">{t('interior.whoCanSee')}</div>
          <div className="flex gap-1.5">
            {(['private', 'friends', 'public'] as const).map((v) => (
              <Btn key={v} small tone={d.visibility === v ? 'primary' : 'ghost'} className="flex-1" onClick={() => vis.mutate({ unit: d.unit, visibility: v })}>
                {t(`settings.${v}`)}
              </Btn>
            ))}
          </div>
        </div>
      )}
      {d.sellBack != null && (
        <div className="rounded-[14px] border border-coral/25 p-3">
          <div className="text-sm font-semibold">{t('interior.sell')}</div>
          <p className="text-[11px] text-white/50">{t('interior.sellHint', { pc: fmt(d.sellBack) })}</p>
          <Btn small tone="danger" className="mt-2 w-full" disabled={sell.isPending} onClick={() => (confirm ? sell.mutate({} as never, { onSuccess: onClose }) : setConfirm(true))}>
            {confirm ? t('interior.sellConfirm', { pc: fmt(d.sellBack) }) : t('interior.sell')}
          </Btn>
        </div>
      )}
    </Drawer>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-[12px] bg-white/[0.05] px-1 py-2">
      <div className="text-[15px] font-extrabold">{value}</div>
      <div className="text-[10.5px] text-muted">{label}</div>
    </div>
  );
}
