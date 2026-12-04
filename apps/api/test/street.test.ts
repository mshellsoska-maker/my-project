import { describe, expect, it } from 'vitest';
import { RT_STREET_RADIUS, WORLD_SEED, isWalkable, type ServerMsg } from '@parallel/shared';
import { resolveTile } from '@parallel/world-generator';
import { StreetCore, type StreetDeps } from '../src/realtime/street';
import { streetDeps } from '../src/realtime/streetDeps';
import type { Conn } from '../src/realtime/core';
import type { StreetTicket } from '../src/realtime/ticket';
import { makeWorld } from './helpers';

const look = {} as StreetTicket['look'];
const tk = (u: string, pos: [number, number], over: Partial<StreetTicket> = {}): StreetTicket => ({ kind: 'street', u, n: u, look, mute: [], title: null, org: null, pos, iss: 1000, e: Date.now() + 60_000, ...over });
function client() {
  const got: ServerMsg[] = [];
  const conn: Conn = { send: (d) => got.push(JSON.parse(d) as ServerMsg), close: () => undefined };
  return { conn, got, all: <T extends ServerMsg['t']>(t: T) => got.filter((m) => m.t === t) as Extract<ServerMsg, { t: T }>[] };
}
/** Straight L-shaped paths, everywhere open. */
function fakeDeps(saved: [string, number, number, number][] = []): StreetDeps {
  return {
    plan: async (a, b) => [a, [b[0], a[1]], b],
    persist: (id, x, y, iss) => void saved.push([id, x, y, iss]),
  };
}

describe('live streets', () => {
  it('players see only those around them; walking brings people into and out of view', async () => {
    const core = new StreetCore(fakeDeps());
    const a = client();
    const b = client();
    const c = client();
    core.join(a.conn, tk('A', [0, 0]), 1000);
    core.join(b.conn, tk('B', [10, 0]), 1000);
    core.join(c.conn, tk('C', [RT_STREET_RADIUS + 40, 0]), 1000);
    expect(b.all('welcome')[0]!.members.map((m) => m.id)).toEqual(['B', 'A']);
    expect(c.all('welcome')[0]!.members.map((m) => m.id)).toEqual(['C']);
    expect(a.all('player_join').map((m) => m.m.id)).toEqual(['B']);
    // A walks towards C: C sees A coming, B sees the walk
    await core.message(a.conn, JSON.stringify({ t: 'move', to: [40, 0] }), 2000);
    expect(b.all('player_move').at(-1)).toMatchObject({ id: 'A' });
    expect(c.all('player_join').map((m) => m.m.id)).toEqual(['A']);
    expect(a.all('player_join').map((m) => m.m.id)).toEqual(['B', 'C']);
    // long after arriving, A walks on: B (far behind now) loses sight of A
    await core.message(a.conn, JSON.stringify({ t: 'move', to: [80, 0] }), 60_000);
    expect(b.all('player_leave')).toHaveLength(0); // still starting out within sight
    await core.message(a.conn, JSON.stringify({ t: 'move', to: [82, 0] }), 120_000);
    expect(b.all('player_leave').map((m) => m.id)).toEqual(['A']);
    // quick messages reach only those who see you
    await core.message(a.conn, JSON.stringify({ t: 'say', q: 'hello' }), 121_000);
    expect(c.all('chat_message')).toHaveLength(1);
    expect(b.all('chat_message')).toHaveLength(0);
  });

  it('refuses long walks (teleport instead) and keeps blocked players apart', async () => {
    const core = new StreetCore(fakeDeps());
    const a = client();
    const b = client();
    core.join(a.conn, tk('A', [0, 0]), 1000);
    core.join(b.conn, tk('B', [3, 0], { mute: ['A'] }), 1000);
    expect(a.all('player_join')).toHaveLength(0);
    await core.message(a.conn, JSON.stringify({ t: 'move', to: [500, 0] }), 2000);
    expect(a.all('error').at(-1)?.code).toBe('too_far');
    await core.message(a.conn, JSON.stringify({ t: 'say', q: 'hello' }), 2100);
    expect(b.all('chat_message')).toHaveLength(0);
  });

  it('saves the last tile once on leaving, only after walking', async () => {
    const saved: [string, number, number, number][] = [];
    const core = new StreetCore(fakeDeps(saved));
    const a = client();
    const b = client();
    core.join(a.conn, tk('A', [0, 0]), 1000);
    core.join(b.conn, tk('B', [5, 5]), 1000);
    await core.message(a.conn, JSON.stringify({ t: 'move', to: [6, 4] }), 2000);
    core.leave(a.conn, 100_000);
    core.leave(b.conn, 100_000);
    expect(saved).toEqual([['A', 6, 4, 1000]]);
  });

  it('teleport anywhere open; the street save never overrides a newer teleport', async () => {
    const w = makeWorld();
    const a = await w.player(1001, 'Alice');
    // an open sidewalk/road tile and a building tile
    let open: [number, number] | null = null;
    const lookup = () => 'developed' as const;
    for (let y = 20; y < 60 && !open; y++)
      for (let x = 20; x < 60 && !open; x++)
        if (isWalkable(resolveTile(WORLD_SEED, x, y, lookup).tile) && !w.one('SELECT 1 AS k FROM buildings WHERE ? BETWEEN x AND x + w - 1 AND ? BETWEEN y AND y + d - 1', x, y)) open = [x, y];
    expect(open).not.toBeNull();
    const r = await w.req('POST', '/travel', { x: open![0], y: open![1] }, a.token);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(w.one('SELECT pos_x, pos_y, location_building_id FROM player_profiles WHERE user_id = ?', a.userId)).toMatchObject({ pos_x: open![0], pos_y: open![1], location_building_id: null });
    const b = w.one<{ x: number; y: number }>('SELECT x, y FROM buildings ORDER BY id LIMIT 1');
    expect((await w.req('POST', '/travel', { x: b.x, y: b.y }, a.token)).body.error.code).toBe('bad_request');
    expect((await w.req('POST', '/travel', { x: 4000, y: 4000 }, a.token)).body.error.code).toBe('bad_request');
    // street ticket starts you where the server put you
    const t = await w.req('POST', '/rt/street', {}, a.token);
    expect(t.status, JSON.stringify(t.body)).toBe(200);
    // a street session that began before the teleport must not move the player back
    const pub = w.one<{ public_id: string; pos_at: number }>('SELECT public_id, pos_at FROM player_profiles WHERE user_id = ?', a.userId);
    const deps = streetDeps(w.db as never);
    await deps.persist(pub.public_id, 1, 1, pub.pos_at - 1);
    expect(w.one('SELECT pos_x FROM player_profiles WHERE user_id = ?', a.userId)).toMatchObject({ pos_x: open![0] });
    await deps.persist(pub.public_id, open![0] + 1, open![1], pub.pos_at + 1);
    expect(w.one('SELECT pos_x FROM player_profiles WHERE user_id = ?', a.userId)).toMatchObject({ pos_x: open![0] + 1 });
  });
});
