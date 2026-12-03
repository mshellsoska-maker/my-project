/**
 * RoomCore — the authority for one "space" (a building, or one apartment of a block): who is in which room,
 * where they walk, what they sit on, what they say and which emotes they play. Platform-agnostic: the Cloudflare
 * Durable Object (do.ts) and the local Node hub (node.ts) wrap it with their own sockets.
 *
 * It holds no money and writes nothing to the database: economy actions stay in the HTTP API. Movement is
 * path-based (the server computes the path once; clients interpolate), so there is no tick loop and the
 * Durable Object can hibernate between messages. All state lives in the members, so it can be rebuilt from the
 * sockets' attachments after hibernation.
 */
import {
  ClientMsgSchema,
  PAIRED_EMOTES,
  RT_BURST,
  RT_MAX_PATH,
  RT_PROTO,
  RT_RATE,
  RT_ROOM_CAPACITY,
  distToObject,
  pathPos,
  planInterior,
  roomGrid,
  type ClientMsg,
  type Emote,
  type InteriorPlan,
  type PlanInput,
  type Pose,
  type PresenceStatus,
  type RoomDef,
  type RtMember,
  type RtObjectState,
  type ServerMsg,
} from '@parallel/shared';
import type { RtRole, RtTicket } from './ticket';

export interface Conn {
  send(data: string): void;
  close(code: number, reason: string): void;
}

/** Everything the server knows about a connected player. Plain JSON (stored as the socket attachment). */
export interface MemberState {
  id: string;
  name: string;
  look: RtTicket['look'];
  role: RtRole;
  rooms: string[];
  mute: string[];
  title: string | null;
  org: string | null;
  room: string;
  path: [number, number][];
  t0: number;
  pose: Pose;
  obj: string | null;
  status: PresenceStatus;
  tokens: number;
  at: number;
  /** Paired emote this player was asked to accept: from whom, which, when. */
  ask: { from: string; e: Emote; at: number } | null;
}

/** Actions that only tell the client to open a screen (economy lives in the API). */
const OPEN_ACTIONS = new Set(['atm', 'bank', 'shop', 'info', 'storage', 'meeting', 'cook', 'drive']);
const ASK_TTL_MS = 20_000;

export class RoomCore {
  plan: InteriorPlan;
  private planKey: string;
  private grids = new Map<string, Uint8Array>();
  readonly members = new Map<Conn, MemberState>();

  constructor(
    input: PlanInput,
    /** Called after a member's state changes (Durable Objects persist it as the socket attachment). */
    private onChange: (c: Conn, m: MemberState) => void = () => undefined,
  ) {
    this.plan = planInterior(input)!;
    this.planKey = JSON.stringify(input);
  }

  /** What the current plan was built from (stored with each socket so a woken Durable Object can rebuild). */
  get input(): PlanInput {
    return JSON.parse(this.planKey) as PlanInput;
  }

  /** The owner may have furnished or enlarged the home since: a newer ticket brings the newer plan. */
  private usePlan(input: PlanInput) {
    const k = JSON.stringify(input);
    if (k === this.planKey) return;
    const p = planInterior(input);
    if (!p) return;
    this.plan = p;
    this.planKey = k;
    this.grids.clear();
  }

  private roomDef(id: string): RoomDef | undefined {
    return this.plan.rooms.find((r) => r.id === id);
  }
  private grid(r: RoomDef): Uint8Array {
    let g = this.grids.get(r.id);
    if (!g) {
      g = roomGrid(r);
      this.grids.set(r.id, g);
    }
    return g;
  }

  // ------------------------------------------------------------------ lifecycle

  /** A ticket-verified player connects. Returns false if refused. */
  join(conn: Conn, t: RtTicket, now: number): boolean {
    this.usePlan(t.plan);
    for (const [c, m] of this.members)
      if (m.id === t.u) {
        // one connection per player: the newest wins (another tab, a reconnect)
        this.send(c, { t: 'kick', reason: 'replaced' });
        this.remove(c);
        c.close(4001, 'replaced');
      }
    if (this.members.size >= RT_ROOM_CAPACITY) {
      this.send(conn, { t: 'kick', reason: 'capacity' });
      conn.close(4003, 'capacity');
      return false;
    }
    const entry = this.roomDef(this.plan.entry.room) ?? this.plan.rooms[0]!;
    const door = entry.doors.find((d) => d.id === this.plan.entry.door) ?? entry.doors[0];
    const m: MemberState = {
      id: t.u,
      name: t.n,
      look: t.look,
      role: t.role,
      rooms: t.rooms,
      mute: t.mute,
      title: t.title,
      org: t.org,
      room: entry.id,
      path: this.arrive(entry, door),
      t0: now,
      pose: 'stand',
      obj: null,
      status: 'online',
      tokens: RT_BURST,
      at: now,
      ask: null,
    };
    this.members.set(conn, m);
    this.onChange(conn, m);
    this.send(conn, {
      t: 'welcome',
      proto: RT_PROTO,
      now,
      you: m.id,
      space: `${t.b}:${t.k}`,
      building: t.b,
      room: m.room,
      members: this.roomMembers(m.room).filter((x) => !this.muted(m, x)).map(view),
      objects: this.objectsOf(m.room),
      presence: this.presence(),
      online: this.members.size,
      access: [],
    });
    this.toRoom(m.room, { t: 'player_join', m: view(m) }, m);
    this.broadcastPresence();
    return true;
  }

  /** Rebuild after a Durable Object woke up from hibernation. */
  restore(conn: Conn, m: MemberState) {
    this.members.set(conn, m);
  }

  leave(conn: Conn) {
    const m = this.members.get(conn);
    if (!m) return;
    this.remove(conn);
    this.toRoom(m.room, { t: 'player_leave', id: m.id });
    if (m.obj) this.toRoom(m.room, { t: 'object_update', obj: m.obj, state: this.objectState(m.room, m.obj) });
    this.broadcastPresence();
  }

  private remove(conn: Conn) {
    this.members.delete(conn);
  }

  // ------------------------------------------------------------------ messages

  message(conn: Conn, raw: string, now: number) {
    const m = this.members.get(conn);
    if (!m) return;
    // token bucket: RT_BURST at once, RT_RATE per second; far over the limit means a broken or hostile client
    m.tokens = Math.min(RT_BURST, m.tokens + ((now - m.at) / 1000) * RT_RATE);
    m.at = now;
    m.tokens -= 1;
    if (m.tokens < -RT_BURST) {
      this.send(conn, { t: 'kick', reason: 'rate_limit' });
      this.leave(conn);
      conn.close(4008, 'rate_limit');
      return;
    }
    if (m.tokens < 0) return this.error(conn, 'rate_limit', 'Too many messages');
    let msg: ClientMsg;
    try {
      const parsed = ClientMsgSchema.safeParse(JSON.parse(raw));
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
      case 'door':
        return this.door(conn, m, msg.id, now);
      case 'interact':
        return this.interact(conn, m, msg.obj, msg.action, now);
      case 'stand':
        return this.setPose(m, 'stand', null, now);
      case 'say':
        for (const [c, o] of this.members) if (o.room === m.room && !this.muted(o, m)) this.send(c, { t: 'chat_message', id: m.id, name: m.name, q: msg.q, at: now });
        return;
      case 'emote':
        return this.emote(conn, m, msg.e, msg.to, now);
      case 'emote_reply':
        return this.emoteReply(conn, m, msg.from, msg.e, msg.accept, now);
      case 'status':
        m.status = msg.s;
        this.onChange(conn, m);
        return this.toRoom(m.room, { t: 'player_update', id: m.id, pose: m.pose, obj: m.obj, status: m.status, path: m.path, t0: m.t0 });
      case 'roster':
        return this.send(conn, { t: 'roster', members: [...this.members.values()].filter((o) => !this.muted(m, o)).map((o) => ({ id: o.id, name: o.name, room: o.room, status: o.status })) });
    }
  }

  private cellOf(m: MemberState, now: number): [number, number] {
    const p = pathPos(m.path, m.t0, now);
    // mid-step: the cell being walked into (always walkable, it is on the path)
    return [Math.round(p.x), Math.round(p.y)];
  }

  private move(conn: Conn, m: MemberState, to: [number, number], now: number) {
    const r = this.roomDef(m.room);
    if (!r) return;
    const [tx, ty] = to;
    const g = this.grid(r);
    if (tx >= r.w || ty >= r.d || g[ty * r.w + tx]) return this.error(conn, 'too_far', 'You cannot stand there');
    const from = this.cellOf(m, now);
    const path = bfs(r, g, from, [tx, ty]);
    if (!path || path.length > RT_MAX_PATH) return this.error(conn, 'too_far', 'No way there');
    m.path = path;
    m.t0 = now;
    const hadObj = m.obj;
    m.pose = 'stand';
    m.obj = null;
    this.onChange(conn, m);
    this.toRoom(m.room, { t: 'player_move', id: m.id, path, t0: now }, undefined, m);
    if (hadObj) this.toRoom(m.room, { t: 'object_update', obj: hadObj, state: this.objectState(m.room, hadObj) });
  }

  private door(conn: Conn, m: MemberState, id: string, now: number) {
    const r = this.roomDef(m.room);
    const d = r?.doors.find((x) => x.id === id);
    if (!r || !d) return this.error(conn, 'unknown_object', 'No such door');
    const end = m.path[m.path.length - 1] ?? this.cellOf(m, now);
    const [cx, cy] = this.cellOf(m, now);
    if (Math.abs(cx - d.x) + Math.abs(cy - d.y) > 1 && Math.abs(end[0] - d.x) + Math.abs(end[1] - d.y) > 1) return this.error(conn, 'too_far', 'Walk to the door first');
    if (d.kind === 'exit') {
      this.send(conn, { t: 'exit' });
      return;
    }
    const to = this.roomDef(d.to);
    if (!to) return this.error(conn, 'not_found', 'No such room');
    // the server decides who may go where: the ticket lists the rooms this player's role opens
    if (!m.rooms.includes(to.id)) return this.error(conn, 'no_access', 'Staff only');
    const old = m.room;
    const hadObj = m.obj;
    const back = to.doors.find((x) => x.id === d.toDoor) ?? to.doors[0];
    m.path = this.arrive(to, back);
    m.room = to.id;
    m.t0 = now;
    m.pose = 'stand';
    m.obj = null;
    this.onChange(conn, m);
    this.toRoom(old, { t: 'player_leave', id: m.id });
    if (hadObj) this.toRoom(old, { t: 'object_update', obj: hadObj, state: this.objectState(old, hadObj) });
    this.send(conn, { t: 'room_enter', now, room: to.id, door: back?.id ?? '', members: this.roomMembers(to.id).filter((x) => !this.muted(m, x)).map(view), objects: this.objectsOf(to.id) });
    this.toRoom(to.id, { t: 'player_join', m: view(m) }, m);
    this.broadcastPresence();
  }

  private interact(conn: Conn, m: MemberState, objId: string, action: string, now: number) {
    const r = this.roomDef(m.room);
    const ob = r?.objects.find((o) => o.id === objId);
    if (!r || !ob || !ob.actions.includes(action as never)) return this.error(conn, 'unknown_object', 'Nothing to do here');
    const [x, y] = this.cellOf(m, now);
    if (distToObject(ob, x, y) > 1) return this.error(conn, 'too_far', 'Come closer');
    if (action === 'sit' || action === 'work' || action === 'sleep') {
      // seats: one person per cell of the object; workstations: one person
      const cap = action === 'work' ? 1 : Math.max(1, ob.w * ob.d);
      const users = this.objectState(m.room, ob.id).users.filter((u) => u !== m.id);
      if (users.length >= cap) return this.error(conn, 'busy', 'Taken');
      this.setPose(m, action === 'sit' ? 'sit' : action === 'work' ? 'work' : 'sleep', ob.id, now, conn);
      if (action === 'work') this.send(conn, { t: 'open', obj: ob.id, action });
      return;
    }
    if (OPEN_ACTIONS.has(action)) this.send(conn, { t: 'open', obj: ob.id, action });
  }

  private setPose(m: MemberState, pose: Pose, obj: string | null, now: number, conn?: Conn) {
    const prev = m.obj;
    // sitting down / standing up happens where you are now
    m.path = [this.cellOf(m, now)];
    m.t0 = now;
    m.pose = pose;
    m.obj = obj;
    const c = conn ?? this.connOf(m.id);
    if (c) this.onChange(c, m);
    this.toRoom(m.room, { t: 'player_update', id: m.id, pose, obj, status: m.status, path: m.path, t0: now });
    for (const o of new Set([prev, obj])) if (o) this.toRoom(m.room, { t: 'object_update', obj: o, state: this.objectState(m.room, o) });
  }

  private emote(conn: Conn, m: MemberState, e: Emote, to: string | undefined, now: number) {
    if (PAIRED_EMOTES.includes(e)) {
      // a handshake or high five needs the other player's yes
      const [tc, target] = this.byId(to) ?? [];
      if (!tc || !target || target.room !== m.room) return this.error(conn, 'not_found', 'They are not here');
      if (this.muted(target, m)) return this.error(conn, 'blocked', 'Not possible');
      target.ask = { from: m.id, e, at: now };
      this.onChange(tc, target);
      return this.send(tc, { t: 'emote_request', from: m.id, name: m.name, e });
    }
    for (const [c, o] of this.members) if (o.room === m.room && !this.muted(o, m)) this.send(c, { t: 'player_emote', id: m.id, e });
  }

  private emoteReply(conn: Conn, m: MemberState, from: string, e: Emote, accept: boolean, now: number) {
    const ask = m.ask;
    if (!ask || ask.from !== from || ask.e !== e || now - ask.at > ASK_TTL_MS) return this.error(conn, 'not_found', 'Nothing to answer');
    m.ask = null;
    this.onChange(conn, m);
    const [fc, fm] = this.byId(from) ?? [];
    if (!fc || !fm) return;
    if (!accept) return this.send(fc, { t: 'emote_declined', by: m.id, e });
    if (fm.room !== m.room) return;
    for (const [c, o] of this.members) if (o.room === m.room) this.send(c, { t: 'player_emote', id: fm.id, e, to: m.id });
  }

  // ------------------------------------------------------------------ helpers

  private stepInside(room: RoomDef, x: number, y: number): [number, number] {
    const g = this.grid(room);
    const opts: [number, number][] = [
      [x, y - 1],
      [x - 1, y],
      [x + 1, y],
      [x, y + 1],
    ];
    if (y === 0) opts.unshift([x, 1]);
    if (x === 0) opts.unshift([1, y]);
    const base = opts.find(([a, b]) => a >= 0 && b >= 0 && a < room.w && b < room.d && !g[b * room.w + a]) ?? ([x, y] as [number, number]);
    return base;
  }

  /** Walking in through a door: the doorway, the first cell inside, then on to a free spot. */
  private arrive(room: RoomDef, door: { x: number; y: number } | undefined): [number, number][] {
    if (!door) return [this.freeNear(room, [0, 0])];
    const first = this.stepInside(room, door.x, door.y);
    const spot = this.freeNear(room, first);
    const walk = spot === first ? [first] : (bfs(room, this.grid(room), first, spot) ?? [first]);
    return [[door.x, door.y], ...walk];
  }

  /** The nearest walkable cell nobody else is standing on (or heading to), so people arriving don't stack up. */
  private freeNear(room: RoomDef, from: [number, number]): [number, number] {
    const g = this.grid(room);
    const taken = new Set<number>();
    for (const m of this.members.values())
      if (m.room === room.id) {
        const c = m.path[m.path.length - 1];
        if (c) taken.add(c[1] * room.w + c[0]);
      }
    const seen = new Set([from[1] * room.w + from[0]]);
    const q: [number, number][] = [from];
    for (let i = 0; i < q.length && i < 200; i++) {
      const [x, y] = q[i]!;
      if (!taken.has(y * room.w + x)) return [x, y];
      for (const [a, b] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]] as [number, number][]) {
        const k = b * room.w + a;
        if (a < 0 || b < 0 || a >= room.w || b >= room.d || g[k] || seen.has(k)) continue;
        seen.add(k);
        q.push([a, b]);
      }
    }
    return from;
  }

  private roomMembers(room: string): MemberState[] {
    return [...this.members.values()].filter((m) => m.room === room);
  }

  /** Does `who` not want to hear from `from`? (Blocks work both ways: each ticket lists both directions.) */
  private muted(who: MemberState, from: MemberState): boolean {
    return who.mute.includes(from.id) || from.mute.includes(who.id);
  }

  private byId(id: string | undefined): [Conn, MemberState] | undefined {
    if (!id) return undefined;
    for (const e of this.members) if (e[1].id === id) return e;
    return undefined;
  }
  private connOf(id: string): Conn | undefined {
    return this.byId(id)?.[0];
  }

  private objectState(room: string, obj: string): RtObjectState {
    const users = this.roomMembers(room)
      .filter((m) => m.obj === obj)
      .map((m) => m.id);
    return { users, on: users.length > 0 };
  }
  private objectsOf(room: string): Record<string, RtObjectState> {
    const out: Record<string, RtObjectState> = {};
    for (const m of this.roomMembers(room)) if (m.obj) out[m.obj] = this.objectState(room, m.obj);
    return out;
  }

  private presence(): Record<string, number> {
    const out: Record<string, number> = {};
    for (const m of this.members.values()) out[m.room] = (out[m.room] ?? 0) + 1;
    return out;
  }
  private broadcastPresence() {
    const msg: ServerMsg = { t: 'presence_update', rooms: this.presence(), online: this.members.size };
    for (const c of this.members.keys()) this.send(c, msg);
  }

  /** To everyone in a room (except `skip`), honouring blocks when `from` is given. */
  private toRoom(room: string, msg: ServerMsg, skip?: MemberState, from?: MemberState) {
    const src = from ?? skip;
    const data = JSON.stringify(msg);
    for (const [c, m] of this.members) {
      if (m.room !== room || m === skip) continue;
      if (src && m !== src && this.muted(m, src)) continue;
      try {
        c.send(data);
      } catch {
        /* closed socket: removed on close */
      }
    }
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

export function view(m: MemberState): RtMember {
  return { id: m.id, name: m.name, look: m.look, room: m.room, path: m.path, t0: m.t0, pose: m.pose, obj: m.obj, status: m.status, title: m.title, org: m.org };
}

/** Shortest walk on the room grid (4-way), start and end included. */
export function bfs(r: RoomDef, g: Uint8Array, from: [number, number], to: [number, number]): [number, number][] | null {
  const W = r.w;
  const clampC = (v: number, n: number) => Math.min(n - 1, Math.max(0, v));
  const sx = clampC(from[0], r.w);
  const sy = clampC(from[1], r.d);
  const start = sy * W + sx;
  const goal = to[1] * W + to[0];
  const prev = new Int32Array(W * r.d).fill(-1);
  prev[start] = start;
  const q = [start];
  for (let i = 0; i < q.length; i++) {
    const c = q[i]!;
    if (c === goal) break;
    const x = c % W;
    const y = (c - x) / W;
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= r.d) continue;
      const k = ny * W + nx;
      if (prev[k] !== -1 || g[k]) continue;
      prev[k] = c;
      q.push(k);
    }
  }
  if (prev[goal] === -1) return null;
  const out: [number, number][] = [];
  for (let c = goal; ; c = prev[c]!) {
    out.push([c % W, Math.floor(c / W)]);
    if (c === start) break;
  }
  return out.reverse();
}
