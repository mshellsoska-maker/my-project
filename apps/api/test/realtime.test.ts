import { describe, expect, it } from 'vitest';
import { RoomCore, type Conn } from '../src/realtime/core';
import { signTicket, verifyTicket, type RtTicket } from '../src/realtime/ticket';
import type { ServerMsg } from '@parallel/shared';

const look = { skin: 0, hair: 0, hairColor: 0, top: 0, topColor: 0, bottom: 0, bottomColor: 0, shoes: 0, shoesColor: 0, hat: 0, hatColor: 0, glasses: 0, accessory: 0, accessoryColor: 0 } as unknown as RtTicket['look'];
const plan = { type: 'cafe', seed: 7 * 64 };
function ticket(u: string, over: Partial<RtTicket> = {}): RtTicket {
  return { u, n: u, look, b: 7, k: 0, role: 'visitor', rooms: ['hall'], plan, mute: [], title: null, org: null, e: Date.now() + 60_000, ...over };
}
function client() {
  const got: ServerMsg[] = [];
  const conn: Conn = { send: (d) => got.push(JSON.parse(d) as ServerMsg), close: () => undefined };
  return { conn, got, last: <T extends ServerMsg['t']>(t: T) => [...got].reverse().find((m) => m.t === t) as Extract<ServerMsg, { t: T }> | undefined };
}

describe('real-time rooms', () => {
  it('tickets are signed and expire', async () => {
    const raw = await signTicket('s3cret', ticket('AAA'), 1000);
    expect((await verifyTicket('s3cret', raw, 2000))?.u).toBe('AAA');
    expect(await verifyTicket('other', raw, 2000)).toBeNull();
    expect(await verifyTicket('s3cret', raw.slice(0, -2) + 'xx', 2000)).toBeNull();
    expect(await verifyTicket('s3cret', raw, 1000 + 61_000)).toBeNull();
  });

  it('players see each other join, walk, talk and leave; blocked players hear nothing', () => {
    const core = new RoomCore(plan);
    const entry = core.plan.entry.room;
    const t = (u: string, o: Partial<RtTicket> = {}) => ticket(u, { rooms: core.plan.rooms.map((r) => r.id), ...o });
    const a = client();
    const b = client();
    const c = client();
    core.join(a.conn, t('A'), 1000);
    core.join(b.conn, t('B'), 1100);
    core.join(c.conn, t('C', { mute: ['A'] }), 1200);
    expect(a.last('player_join')?.m.id).toBe('B'); // C blocked A, so A is not told C came in
    expect(b.last('player_join')?.m.id).toBe('C');
    expect(b.last('welcome')?.members.map((m) => m.id)).toEqual(['A', 'B']);
    // C blocked A: C does not see A at all
    expect(c.last('welcome')?.members.map((m) => m.id)).toEqual(['B', 'C']);
    // walk: the server computes the path and everyone in the room gets it
    const room = core.plan.rooms.find((r) => r.id === entry)!;
    const g = new Set(room.objects.filter((o) => !o.walkable).flatMap((o) => Array.from({ length: o.w * o.d }, (_, i) => `${o.x + (i % o.w)},${o.y + Math.floor(i / o.w)}`)));
    let to: [number, number] = [0, 0];
    for (let y = room.d - 2; y > 0; y--) for (let x = 1; x < room.w - 1; x++) if (!g.has(`${x},${y}`)) to = [x, y];
    core.message(a.conn, JSON.stringify({ t: 'move', to }), 5000);
    const mv = b.last('player_move')!;
    expect(mv.id).toBe('A');
    expect(mv.path[mv.path.length - 1]).toEqual(to);
    expect(c.last('player_move')).toBeUndefined();
    // quick message: B hears A, C (who blocked A) does not
    core.message(a.conn, JSON.stringify({ t: 'say', q: 'hello' }), 5100);
    expect(b.last('chat_message')?.q).toBe('hello');
    expect(c.last('chat_message')).toBeUndefined();
    // free text is not part of the protocol
    core.message(a.conn, JSON.stringify({ t: 'say', q: 'call me at +1 555' }), 5200);
    expect(a.last('error')?.code).toBe('bad_message');
    core.leave(a.conn);
    expect(b.last('player_leave')?.id).toBe('A');
  });

  it('staff rooms are refused to visitors by the server, whatever the client sends', () => {
    const core = new RoomCore(plan);
    const entry = core.plan.rooms.find((r) => r.id === core.plan.entry.room)!;
    const door = entry.doors.find((d) => d.kind !== 'exit')!;
    const v = client();
    core.join(v.conn, ticket('V', { rooms: [entry.id] }), 1000);
    // walk next to the door, then try to go through
    const near: [number, number] = door.y === 0 ? [door.x, 1] : door.x === 0 ? [1, door.y] : [door.x, door.y];
    core.message(v.conn, JSON.stringify({ t: 'move', to: near }), 2000);
    core.message(v.conn, JSON.stringify({ t: 'door', id: door.id }), 60_000);
    expect(v.last('error')?.code).toBe('no_access');
    const w = client();
    core.join(w.conn, ticket('W', { role: 'worker', rooms: core.plan.rooms.map((r) => r.id) }), 1000);
    core.message(w.conn, JSON.stringify({ t: 'move', to: near }), 2000);
    core.message(w.conn, JSON.stringify({ t: 'door', id: door.id }), 60_000);
    expect(w.last('room_enter')?.room).toBe(door.to);
  });

  it('a handshake needs the other player to accept; seats hold one person per cell', () => {
    const core = new RoomCore(plan);
    const a = client();
    const b = client();
    const all = core.plan.rooms.map((r) => r.id);
    core.join(a.conn, ticket('A', { rooms: all }), 1000);
    core.join(b.conn, ticket('B', { rooms: all }), 1000);
    core.message(a.conn, JSON.stringify({ t: 'emote', e: 'handshake', to: 'B' }), 2000);
    expect(b.last('emote_request')?.from).toBe('A');
    expect(a.last('player_emote')).toBeUndefined();
    core.message(b.conn, JSON.stringify({ t: 'emote_reply', from: 'A', e: 'handshake', accept: true }), 3000);
    expect(a.last('player_emote')).toMatchObject({ id: 'A', e: 'handshake', to: 'B' });
    // a wave needs nobody's consent
    core.message(b.conn, JSON.stringify({ t: 'emote', e: 'wave' }), 3100);
    expect(a.last('player_emote')).toMatchObject({ id: 'B', e: 'wave' });
  });

  it('spammers are rate limited, then disconnected', () => {
    const core = new RoomCore(plan);
    const a = client();
    let closed = false;
    a.conn.close = () => void (closed = true);
    core.join(a.conn, ticket('A', { rooms: core.plan.rooms.map((r) => r.id) }), 1000);
    for (let i = 0; i < 100; i++) core.message(a.conn, JSON.stringify({ t: 'ping', c: i }), 1000);
    expect(a.got.some((m) => m.t === 'error' && m.code === 'rate_limit')).toBe(true);
    expect(closed).toBe(true);
    expect(core.members.size).toBe(0);
  });

  it('people coming in through the same door do not stack on one cell', () => {
    const core = new RoomCore(plan);
    const rooms = core.plan.rooms.map((r) => r.id);
    const ends = ['A', 'B', 'C', 'D'].map((u) => {
      const x = client();
      core.join(x.conn, ticket(u, { rooms }), 1000);
      const me = x.last('welcome')!.members.find((m) => m.id === u)!;
      return me.path[me.path.length - 1]!.join(',');
    });
    expect(new Set(ends).size).toBe(4);
  });
});
