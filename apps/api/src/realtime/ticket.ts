/**
 * Real-time tickets: a short-lived, HMAC-signed pass the API gives a player for one building. The room server
 * trusts only what is in the ticket (who you are, what you look like, which rooms you may enter), so a client
 * cannot widen its access by editing its own messages. Tickets carry no Telegram ids or personal data.
 */
import type { Appearance, PlanInput, RoomAccess } from '@parallel/shared';
import { RT_TICKET_TTL_MS } from '@parallel/shared';

export type RtRole = 'owner' | 'worker' | 'visitor';

export interface RtTicket {
  /** Public id and display name. */
  u: string;
  n: string;
  look: Appearance;
  /** Building and unit (apartment) — together the "space" (one room server). */
  b: number;
  k: number;
  role: RtRole;
  /** Room ids this player may enter. */
  rooms: string[];
  /** What builds the interior plan (same on server and clients). */
  plan: PlanInput;
  /** Public ids this player does not want to hear from (blocked either way). */
  mute: string[];
  /** Position title and organization, if public. */
  title: string | null;
  org: string | null;
  /** Expiry, server ms. */
  e: number;
}

const enc = new TextEncoder();
const b64u = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
const fromB64u = (s: string) => Uint8Array.from(atob(s.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0));

async function key(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', enc.encode(`rt:${secret}`), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

/** Pass for the streets of the world: where the player stands now (from the database) and when it was issued. */
export interface StreetTicket {
  kind: 'street';
  u: string;
  n: string;
  look: Appearance;
  mute: string[];
  title: string | null;
  org: string | null;
  /** Current tile and when the ticket was issued (a later teleport wins over this session's last position). */
  pos: [number, number];
  iss: number;
  e: number;
}

async function sign(secret: string, t: object, now: number): Promise<string> {
  const body = b64u(enc.encode(JSON.stringify({ ...t, e: now + RT_TICKET_TTL_MS })));
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', await key(secret), enc.encode(body)));
  return `${body}.${b64u(sig)}`;
}

export function signTicket(secret: string, t: Omit<RtTicket, 'e'>, now: number): Promise<string> {
  return sign(secret, t, now);
}
export function signStreetTicket(secret: string, t: Omit<StreetTicket, 'e' | 'kind' | 'iss'>, now: number): Promise<string> {
  return sign(secret, { ...t, kind: 'street', iss: now }, now);
}

export function isStreetTicket(t: RtTicket | StreetTicket): t is StreetTicket {
  return (t as StreetTicket).kind === 'street';
}

export async function verifyTicket(secret: string, raw: string, now: number): Promise<RtTicket | StreetTicket | null> {
  const [body, sig] = raw.split('.');
  if (!body || !sig || raw.length > 8000) return null;
  try {
    const ok = await crypto.subtle.verify('HMAC', await key(secret), fromB64u(sig), enc.encode(body));
    if (!ok) return null;
    const t = JSON.parse(new TextDecoder().decode(fromB64u(body))) as RtTicket | StreetTicket;
    return t.e >= now ? t : null;
  } catch {
    return null;
  }
}

export const spaceKey = (building: number, unit: number) => `${building}:${unit}`;
/** One street space per world for now (area-of-interest keeps traffic local); split by district when it grows. */
export const STREET_SPACE = 'street:nova';
export type { RoomAccess };
