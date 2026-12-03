/** Worker side of /api/v1/rt/connect: verify the ticket, then hand the WebSocket to the space's Durable Object. */
import type { Env } from '../env';
import { STREET_SPACE, isStreetTicket, spaceKey, verifyTicket } from './ticket';

export const RT_CONNECT_PATH = '/api/v1/rt/connect';

export async function connectRealtime(req: Request, env: Env): Promise<Response> {
  if (req.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });
  if (!env.ROOMS || !env.STREETS || !env.SESSION_SECRET) return new Response('Real-time is not configured', { status: 503 });
  const raw = new URL(req.url).searchParams.get('ticket') ?? '';
  const ticket = await verifyTicket(env.SESSION_SECRET, raw, Date.now());
  if (!ticket) return new Response('Bad or expired ticket', { status: 401 });
  const stub = isStreetTicket(ticket) ? env.STREETS.get(env.STREETS.idFromName(STREET_SPACE)) : env.ROOMS.get(env.ROOMS.idFromName(spaceKey(ticket.b, ticket.k)));
  const headers = new Headers(req.headers);
  headers.set('x-rt-ticket', JSON.stringify(ticket));
  return stub.fetch(new Request(req.url, { headers }));
}
