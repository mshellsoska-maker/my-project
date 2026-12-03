/**
 * StreetCore — the authority for the streets: who walks where, what they say and which emotes they play.
 * Platform-agnostic like RoomCore (rooms are in core.ts): the Durable Object and the local hub wrap it.
 *
 * Area of interest: a player only hears about players within RT_STREET_RADIUS cells, so traffic stays local
 * however many people are online. Paths are planned on the server (around buildings and water) and
 * interpolated by clients; there is no tick loop. Nothing is written per step: when a player leaves the
 * streets, their last tile is saved once, unless they teleported since (a newer position wins).
 */
import {
  PAIRED_EMOTES,
  RT_BURST,
  RT_PROTO,
  RT_RATE,
  RT_STREET_CAPACITY,
  RT_STREET_MAX_WALK,
  RT_STREET_RADIUS,
  RT_STREET_SPEED,
  STREET_ROOM,
  StreetClientMsgSchema,
  pathPos,
  type Emote,
  type PresenceStatus,
  type RtMember,
  type ServerMsg,
  type StreetClientMsg,
} from '@parallel/shared';
import type { Conn } from './core';
import type { StreetTicket } from './ticket';

export interface StreetMember {
  id: string;
  name: string;
  look: StreetTicket['look'];
  mute: string[];
  title: string | null;
  org: string | null;
  path: [number, number][];
  t0: number;
  status: PresenceStatus;
  tokens: number;
  at: number;
  ask: { from: string; e: Emote; at: number } | null;
  /** Ticket issue time (guards the position save) and whether the player walked at all. */
  iss: number;
  moved: boolean;
  /** Players this one currently sees (kept symmetric). */
  known: string[];
}

export interface StreetDeps {
  /** Walking path between two tiles (corner points), or null when there is no way. */
  plan(from: [number, number], to: [number, number]): Promise<[number, number][] | null>;
  /** Save the last tile once, when the player leaves the streets. */
  persist(id: string, x: number, y: number, iss: number): Promise<void> | void;
  /** After a member's state changes (Durable Objects keep it on the socket). */
  onChange?(c: Conn, m: StreetMember): void;
}

const ASK_TTL_MS = 20_000;

export class StreetCore {
  readonly members = new Map<Conn, StreetMember>();
  constructor(private deps: StreetDeps) {}

  join(conn: Conn, t: StreetTicket, now: number): boolean {
    for (const [c, m] of this.members)
      if (m.id === t.u) {
        this.send(c, { t: 'kick', reason: 'replaced' });
        this.drop(c, now, false);
        c.close(4001, 'replaced');
      }
    if (this.members.size >= RT_STREET_CAPACITY) {
      this.send(conn, { t: 'kick', reason: 'capacity' });
      conn.close(4003, 'capacity');
      return false;
    }
    const m: StreetMember = {
      id: t.u,
      name: t.n,
      look: t.look,
      mute: t.mute,
      title: t.title,
      org: t.org,
      path: [t.pos],
      t0: now,
      status: 'online',
      tokens: RT_BURST,
      at: now,
      ask: null,
      iss: t.iss,
      moved: false,
      known: [],
    };
    this.members.set(conn, m);
    const around: StreetMember[] = [];
    for (const [c, o] of this.members) {
      if (o === m || this.muted(m, o) || !this.near(m, o, now)) continue;
      m.known.push(o.id);
      o.known.push(m.id);
      around.push(o);
      this.changed(c, o);
      this.send(c, { t: 'player_join', m: view(m) });
    }
    this.changed(conn, m);
    this.send(conn, {
      t: 'welcome',
      proto: RT_PROTO,
      now,
      you: m.id,
      space: 'street',
      building: 0,
      room: STREET_ROOM,
      members: [m, ...around].map(view),
      objects: {},
      presence: { [STREET_ROOM]: around.length + 1 },
      online: this.members.size,
      access: [],
    });
    return true;
  }

  restore(conn: Conn, m: StreetMember) {
    this.members.set(conn, m);
  }

  /** The socket closed: tell those who saw the player, save where they stopped. */
  leave(conn: Conn, now: number) {
    this.drop(conn, now, true);
  }

  private drop(conn: Conn, now: number, save: boolean) {
    const m = this.members.get(conn);
    if (!m) return;
    this.members.delete(conn);
    for (const [c, o] of this.members)
      if (o.known.includes(m.id)) {
        o.known = o.known.filter((x) => x !== m.id);
        this.changed(c, o);
        this.send(c, { t: 'player_leave', id: m.id });
      }
    if (save && m.moved) {
      const [x, y] = this.cellOf(m, now);
      void Promise.resolve(this.deps.persist(m.id, x, y, m.iss)).catch(() => undefined);
    }
  }

  async message(conn: Conn, raw: string, now: number) {
    const m = this.members.get(conn);
    if (!m) return;
    m.tokens = Math.min(RT_BURST, m.tokens + ((now - m.at) / 1000) * RT_RATE);
    m.at = now;
    m.tokens -= 1;
    if (m.tokens < -RT_BURST) {
      this.send(conn, { t: 'kick', reason: 'rate_limit' });
      this.leave(conn, now);
      conn.close(4008, 'rate_limit');
      return;
    }
    if (m.tokens < 0) return this.error(conn, 'rate_limit', 'Too many messages');
    let msg: StreetClientMsg;
    try {
      const parsed = StreetClientMsgSchema.safeParse(JSON.parse(raw));
      if (!parsed.success) return this.error(conn, 'bad_message', 'Bad message');
      msg = parsed.data;
    } catch {
      return this.error(conn, 'bad_message', 'Bad message');
    }
    switch (msg.t) {
      case 'ping':
        return this.send(conn, { t: 'pong', c: msg.c, now });
      case 'move':
        return this.move(conn, m, msg.to, now);
      case 'say':
        for (const [c, o] of this.audience(m)) this.send(c, { t: 'chat_message', id: m.id, name: m.name, q: msg.q, at: now });
        return;
      case 'emote':
        return this.emote(conn, m, msg.e, msg.to, now);
      case 'emote_reply':
        return this.emoteReply(conn, m, msg.from, msg.e, msg.accept, now);
      case 'status':
        m.status = msg.s;
        this.changed(conn, m);
        for (const [c] of this.audience(m)) this.send(c, { t: 'player_update', id: m.id, pose: 'stand', obj: null, status: m.status, path: m.path, t0: m.t0 });
        return;
    }
  }

  private async move(conn: Conn, m: StreetMember, to: [number, number], now: number) {
    const from = this.cellOf(m, now);
    if (Math.abs(to[0] - from[0]) + Math.abs(to[1] - from[1]) > RT_STREET_MAX_WALK) return this.error(conn, 'too_far', 'Too far to walk — teleport there');
    const path = await this.deps.plan(from, to);
    // the member may have left while the path was planned
    if (!path || this.members.get(conn) !== m) return path ? undefined : this.error(conn, 'too_far', 'No way there');
    const at = now;
    m.path = path.length ? path : [from];
    m.t0 = at;
    m.moved = true;
    this.changed(conn, m);
    this.send(conn, { t: 'player_move', id: m.id, path: m.path, t0: at });
    for (const [c, o] of this.audience(m)) this.send(c, { t: 'player_move', id: m.id, path: m.path, t0: at });
    this.refresh(conn, m, at);
  }

  /** Players coming into or out of view after `m` started a new walk. */
  private refresh(conn: Conn, m: StreetMember, now: number) {
    for (const [c, o] of this.members) {
      if (o === m) continue;
      const should = !this.muted(m, o) && this.near(m, o, now);
      const knows = m.known.includes(o.id);
      if (should && !knows) {
        m.known.push(o.id);
        o.known.push(m.id);
        this.send(conn, { t: 'player_join', m: view(o) });
        this.send(c, { t: 'player_join', m: view(m) });
        this.changed(c, o);
      } else if (!should && knows) {
        m.known = m.known.filter((x) => x !== o.id);
        o.known = o.known.filter((x) => x !== m.id);
        this.send(conn, { t: 'player_leave', id: o.id });
        this.send(c, { t: 'player_leave', id: m.id });
        this.changed(c, o);
      }
    }
    this.changed(conn, m);
  }

  /** Within view now or at either end of their walks. */
  private near(a: StreetMember, b: StreetMember, now: number): boolean {
    const pa = [this.cellOf(a, now), a.path[a.path.length - 1]!];
    const pb = [this.cellOf(b, now), b.path[b.path.length - 1]!];
    return pa.some(([ax, ay]) => pb.some(([bx, by]) => Math.max(Math.abs(ax - bx), Math.abs(ay - by)) <= RT_STREET_RADIUS));
  }

  private audience(m: StreetMember): [Conn, StreetMember][] {
    return [...this.members].filter(([, o]) => o !== m && m.known.includes(o.id) && !this.muted(o, m));
  }

  private emote(conn: Conn, m: StreetMember, e: Emote, to: string | undefined, now: number) {
    if (PAIRED_EMOTES.includes(e)) {
      const [tc, target] = this.byId(to) ?? [];
      if (!tc || !target || !m.known.includes(target.id)) return this.error(conn, 'not_found', 'They are not here');
      if (this.muted(target, m)) return this.error(conn, 'blocked', 'Not possible');
      target.ask = { from: m.id, e, at: now };
      this.changed(tc, target);
      return this.send(tc, { t: 'emote_request', from: m.id, name: m.name, e });
    }
    this.send(conn, { t: 'player_emote', id: m.id, e });
    for (const [c] of this.audience(m)) this.send(c, { t: 'player_emote', id: m.id, e });
  }

  private emoteReply(conn: Conn, m: StreetMember, from: string, e: Emote, accept: boolean, now: number) {
    const ask = m.ask;
    if (!ask || ask.from !== from || ask.e !== e || now - ask.at > ASK_TTL_MS) return this.error(conn, 'not_found', 'Nothing to answer');
    m.ask = null;
    this.changed(conn, m);
    const [fc, fm] = this.byId(from) ?? [];
    if (!fc || !fm) return;
    if (!accept) return this.send(fc, { t: 'emote_declined', by: m.id, e });
    this.send(conn, { t: 'player_emote', id: fm.id, e, to: m.id });
    for (const [c] of this.audience(m)) this.send(c, { t: 'player_emote', id: fm.id, e, to: m.id });
  }

  private cellOf(m: StreetMember, now: number): [number, number] {
    const p = pathPos(m.path, m.t0, now, RT_STREET_SPEED);
    return [Math.round(p.x), Math.round(p.y)];
  }
  private muted(a: StreetMember, b: StreetMember) {
    return a.mute.includes(b.id) || b.mute.includes(a.id);
  }
  private byId(id: string | undefined): [Conn, StreetMember] | undefined {
    if (!id) return undefined;
    for (const e of this.members) if (e[1].id === id) return e;
    return undefined;
  }
  private changed(c: Conn, m: StreetMember) {
    this.deps.onChange?.(c, m);
  }
  private send(c: Conn, msg: ServerMsg) {
    try {
      c.send(JSON.stringify(msg));
    } catch {
      /* closed socket */
    }
  }
  private error(c: Conn, code: Extract<ServerMsg, { t: 'error' }>['code'], msg: string) {
    this.send(c, { t: 'error', code, msg });
  }
}

export function view(m: StreetMember): RtMember {
  return { id: m.id, name: m.name, look: m.look, room: STREET_ROOM, path: m.path, t0: m.t0, pose: 'stand', obj: null, status: m.status, title: m.title, org: m.org };
}
