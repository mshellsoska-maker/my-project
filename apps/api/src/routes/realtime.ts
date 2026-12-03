/** Real-time tickets: POST /rt/ticket gives a signed pass for one building's room server (see realtime/). */
import { Hono } from 'hono';
import { z } from 'zod';
import type { Appearance } from '@parallel/shared';
import type { AppEnv } from '../env';
import { parseBody, rateLimit, requireActive } from '../lib/context';
import { fail } from '../lib/errors';
import { ErrorCode } from '@parallel/shared';
import { json } from '../lib/game';
import { signTicket, spaceKey } from '../realtime/ticket';
import { interiorAccess } from './homes';

export const realtime = new Hono<AppEnv>();

const TicketSchema = z.object({ buildingId: z.number().int().positive(), unit: z.number().int().min(0).max(64).optional() });

realtime.post('/ticket', async (c) => {
  requireActive(c);
  rateLimit(`rtticket:${c.var.user!.id}`, 30, c.var.now);
  const body = await parseBody(c, TicketSchema);
  const a = await interiorAccess(c, body.buildingId, body.unit === undefined ? undefined : String(body.unit));
  if (!a.plan || !a.p) return fail(ErrorCode.NOT_FOUND, 'This building has no interior');
  const secret = c.env.SESSION_SECRET;
  if (!secret) return fail(ErrorCode.INTERNAL, 'Real-time is not configured');
  const db = c.var.db;
  const p = a.p;
  const [look, blocks, org] = await Promise.all([
    db.prepare('SELECT data FROM character_appearance WHERE user_id = ?').bind(p.user.id).first<{ data: string }>(),
    // blocked either way: neither hears the other
    db
      .prepare(
        `SELECT pp.public_id FROM friendships f JOIN player_profiles pp ON pp.user_id = CASE WHEN f.user_id = ? THEN f.friend_id ELSE f.user_id END
         WHERE f.status = 'blocked' AND (f.user_id = ? OR f.friend_id = ?) LIMIT 500`,
      )
      .bind(p.user.id, p.user.id, p.user.id)
      .all<{ public_id: string }>(),
    p.profile.org_id ? db.prepare('SELECT name FROM organizations WHERE id = ?').bind(p.profile.org_id).first<{ name: string }>() : null,
  ]);
  const ticket = await signTicket(
    secret,
    {
      u: p.profile.public_id,
      n: p.profile.name,
      look: json<Appearance | null>(look?.data, null) as Appearance,
      b: body.buildingId,
      k: a.unit,
      role: a.role,
      rooms: a.rooms,
      plan: a.planInput,
      mute: blocks.results.map((r) => r.public_id),
      title: p.profile.title ?? null,
      org: org?.name ?? null,
    },
    c.var.now,
  );
  return c.json({ ticket, url: '/api/v1/rt/connect', space: spaceKey(body.buildingId, a.unit), role: a.role, rooms: a.rooms });
});
