/**
 * Real-time protocol (WebSocket, JSON). Versioned: the client sends `RT_PROTO` in the connect URL and the server
 * refuses other versions. Movement is path-based: the client asks to walk to a cell, the server validates and
 * computes the path and its start time, and every client interpolates along it. So a room needs no fixed-rate
 * simulation loop and can hibernate between messages. See docs/NETWORK_PROTOCOL.md.
 */
import { z } from 'zod';
import type { Appearance } from './schemas';
import type { RoomAccess } from './interiors';

export const RT_PROTO = 1;

/** Walking speed inside interiors, cells per second. */
export const RT_SPEED = 2.6;
/** Longest accepted path, cells. */
export const RT_MAX_PATH = 60;
/** Members a single room server accepts (transparent capacity limit). */
export const RT_ROOM_CAPACITY = 60;
/** Per-connection rate limit: burst and sustained messages per second. */
export const RT_BURST = 20;
export const RT_RATE = 8;
/** Streets: walking speed (cells/s), how far you see other players (cells), longest single walk, capacity. */
export const RT_STREET_SPEED = 3.4;
export const RT_STREET_RADIUS = 36;
export const RT_STREET_MAX_WALK = 48;
export const RT_STREET_CAPACITY = 400;
/** Room key of the street space in `RtMember.room`. */
export const STREET_ROOM = 'street';
/** Ticket lifetime. The client asks for a new one on every (re)connect. */
export const RT_TICKET_TTL_MS = 60_000;

export const QUICK_MESSAGES = ['hello', 'help', 'ready', 'done', 'trade', 'thanks', 'follow', 'meeting', 'welcome', 'bye', 'yes', 'no'] as const;
export type QuickMessage = (typeof QUICK_MESSAGES)[number];

export const EMOTES = ['wave', 'clap', 'dance', 'nod', 'shake', 'point', 'think', 'phone', 'cheer', 'handshake', 'highfive'] as const;
export type Emote = (typeof EMOTES)[number];
/** Emotes that need the other player's consent. */
export const PAIRED_EMOTES: readonly Emote[] = ['handshake', 'highfive'];

export type Pose = 'stand' | 'sit' | 'work' | 'sleep';
export type PresenceStatus = 'online' | 'working' | 'meeting' | 'busy' | 'idle';

/** A player as other clients see them. Never contains Telegram ids or personal data. */
export interface RtMember {
  id: string;
  name: string;
  look: Appearance;
  /** Room key `<buildingId>:<roomId>`. */
  room: string;
  /** Compressed path (corner cells) the player walks, starting at `t0` (server ms). One cell = standing. */
  path: [number, number][];
  t0: number;
  pose: Pose;
  /** Object the player sits at / works on. */
  obj: string | null;
  status: PresenceStatus;
  /** Position title and organization name, if public. */
  title: string | null;
  org: string | null;
}

export interface RtObjectState {
  /** Players using the object (seats, workstations). */
  users: string[];
  /** Machines and terminals: running while someone works on them. */
  on: boolean;
}

// ---------- client → server ----------

const cell = z.tuple([z.number().int().min(0).max(63), z.number().int().min(0).max(63)]);
const objId = z.string().regex(/^[a-z0-9_]{1,16}$/);
export const ClientMsgSchema = z.discriminatedUnion('t', [
  z.object({ t: z.literal('move'), to: cell }),
  z.object({ t: z.literal('door'), id: objId }),
  z.object({ t: z.literal('interact'), obj: objId, action: z.enum(['sit', 'work', 'atm', 'bank', 'shop', 'info', 'storage', 'meeting', 'cook', 'sleep', 'drive']) }),
  z.object({ t: z.literal('stand') }),
  z.object({ t: z.literal('emote'), e: z.enum(EMOTES), to: z.string().max(16).optional() }),
  z.object({ t: z.literal('emote_reply'), from: z.string().max(16), e: z.enum(EMOTES), accept: z.boolean() }),
  z.object({ t: z.literal('say'), q: z.enum(QUICK_MESSAGES) }),
  z.object({ t: z.literal('status'), s: z.enum(['online', 'busy', 'meeting']) }),
  z.object({ t: z.literal('roster') }),
  z.object({ t: z.literal('ping'), c: z.number() }),
]);
export type ClientMsg = z.infer<typeof ClientMsgSchema>;

/** On the streets: walk to a world tile (the server plans the path around buildings and water), talk, react. */
const worldCell = z.tuple([z.number().int().min(-4096).max(4096), z.number().int().min(-4096).max(4096)]);
export const StreetClientMsgSchema = z.discriminatedUnion('t', [
  z.object({ t: z.literal('move'), to: worldCell }),
  z.object({ t: z.literal('emote'), e: z.enum(EMOTES), to: z.string().max(16).optional() }),
  z.object({ t: z.literal('emote_reply'), from: z.string().max(16), e: z.enum(EMOTES), accept: z.boolean() }),
  z.object({ t: z.literal('say'), q: z.enum(QUICK_MESSAGES) }),
  z.object({ t: z.literal('status'), s: z.enum(['online', 'busy', 'meeting']) }),
  z.object({ t: z.literal('ping'), c: z.number() }),
]);
export type StreetClientMsg = z.infer<typeof StreetClientMsgSchema>;

// ---------- server → client ----------

export interface RosterEntry {
  id: string;
  name: string;
  room: string;
  status: PresenceStatus;
}

export type ServerMsg =
  | {
      t: 'welcome';
      proto: number;
      now: number;
      you: string;
      space: string;
      building: number;
      room: string;
      members: RtMember[];
      objects: Record<string, RtObjectState>;
      presence: Record<string, number>;
      online: number;
      access: RoomAccess[];
    }
  | { t: 'room_enter'; now: number; room: string; members: RtMember[]; objects: Record<string, RtObjectState>; door: string }
  | { t: 'player_join'; m: RtMember }
  | { t: 'player_leave'; id: string }
  | { t: 'player_move'; id: string; path: [number, number][]; t0: number }
  | { t: 'player_update'; id: string; pose: Pose; obj: string | null; status: PresenceStatus; path: [number, number][]; t0: number }
  | { t: 'player_emote'; id: string; e: Emote; to?: string }
  | { t: 'emote_request'; from: string; name: string; e: Emote }
  | { t: 'emote_declined'; by: string; e: Emote }
  | { t: 'chat_message'; id: string; name: string; q: QuickMessage; at: number }
  | { t: 'object_update'; obj: string; state: RtObjectState }
  | { t: 'presence_update'; rooms: Record<string, number>; online: number }
  | { t: 'roster'; members: RosterEntry[] }
  | { t: 'open'; obj: string; action: string }
  | { t: 'exit' }
  | { t: 'pong'; c: number; now: number }
  | { t: 'event'; kind: RtEventKind; data: unknown }
  | { t: 'error'; code: RtErrorCode; msg: string }
  | { t: 'kick'; reason: 'replaced' | 'rate_limit' | 'capacity' | 'protocol' | 'moderation' };

/** Events published by the API after a committed change (economy stays in the database, rooms only relay). */
export type RtEventKind = 'task_update' | 'trade_update' | 'inventory_update' | 'shop_update' | 'org_update' | 'meeting_update';
export type RtErrorCode = 'bad_message' | 'no_access' | 'too_far' | 'blocked' | 'busy' | 'unknown_object' | 'not_found' | 'rate_limit';

/** Room key helpers. */
export const roomKey = (buildingId: number, room: string) => `${buildingId}:${room}`;
export function parseRoomKey(k: string): { building: number; room: string } {
  const i = k.indexOf(':');
  return { building: Number(k.slice(0, i)), room: k.slice(i + 1) };
}

/** Position along a compressed path at time `t` (cells; fractional while walking). */
export function pathPos(path: [number, number][], t0: number, t: number, speed = RT_SPEED): { x: number; y: number; done: boolean; dx: number; dy: number } {
  const first = path[0] ?? [0, 0];
  if (path.length < 2) return { x: first[0], y: first[1], done: true, dx: 0, dy: 1 };
  let dist = Math.max(0, ((t - t0) / 1000) * speed);
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1]!;
    const b = path[i]!;
    const len = Math.abs(b[0] - a[0]) + Math.abs(b[1] - a[1]);
    const dx = Math.sign(b[0] - a[0]);
    const dy = Math.sign(b[1] - a[1]);
    if (dist <= len) return { x: a[0] + dx * dist, y: a[1] + dy * dist, done: false, dx, dy };
    dist -= len;
  }
  const last = path[path.length - 1]!;
  const prev = path[path.length - 2]!;
  return { x: last[0], y: last[1], done: true, dx: Math.sign(last[0] - prev[0]), dy: Math.sign(last[1] - prev[1]) };
}

/** Total walking time of a path, ms. */
export function pathDuration(path: [number, number][], speed = RT_SPEED): number {
  let len = 0;
  for (let i = 1; i < path.length; i++) len += Math.abs(path[i]![0] - path[i - 1]![0]) + Math.abs(path[i]![1] - path[i - 1]![1]);
  return (len / speed) * 1000;
}
