/** Real-time tickets: POST /rt/ticket gives a signed pass for one building's room server (see realtime/). */
import { Hono } from 'hono';
import { z } from 'zod';
import type { Appearance } from '@parallel/shared';
import type { AppEnv } from '../env';
import { loadPlayer, parseBody, rateLimit, requireActive } from '../lib/context';
import { fail } from '../lib/errors';
import { ErrorCode } from '@parallel/shared';
import { json } from '../lib/game';
import { STREET_SPACE, signStreetTicket, signTicket, spaceKey } from '../realtime/ticket';
import type { Db } from '@parallel/database';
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
  const { look, blocks, org } = await whoAmI(db, p.user.id, p.profile.org_id);
  const ticket = await signTicket(
    secret,
    {
      u: p.profile.public_id,
      n: p.profile.name,
      look,
      b: body.buildingId,
      k: a.unit,
      role: a.role,
      rooms: a.rooms,
      plan: a.planInput,
      mute: blocks,
      title: p.profile.title ?? null,
      org,
    },
    c.var.now,
  );
  return c.json({ ticket, url: '/api/v1/rt/connect', space: spaceKey(body.buildingId, a.unit), role: a.role, rooms: a.rooms });
});

/** Pass for the live streets: you appear where the server last put you. */
realtime.post('/street', async (c) => {
  requireActive(c);
  rateLimit(`rtticket:${c.var.user!.id}`, 30, c.var.now);
  const secret = c.env.SESSION_SECRET;
  if (!secret) return fail(ErrorCode.INTERNAL, 'Real-time is not configured');
  const p = await loadPlayer(c);
  const { look, blocks, org } = await whoAmI(c.var.db, p.user.id, p.profile.org_id);
  const ticket = await signStreetTicket(
    secret,
    { u: p.profile.public_id, n: p.profile.name, look, mute: blocks, title: p.profile.title ?? null, org, pos: [p.profile.pos_x, p.profile.pos_y] },
    c.var.now,
  );
  return c.json({ ticket, url: '/api/v1/rt/connect', space: STREET_SPACE });
});

/** Appearance, players blocked either way (neither hears the other) and the organization name. */
async function whoAmI(db: Db, userId: number, orgId: number | null) {
  const [look, blocks, org] = await Promise.all([
    db.prepare('SELECT data FROM character_appearance WHERE user_id = ?').bind(userId).first<{ data: string }>(),
    // blocked either way: neither hears the other
    db
      .prepare(
        `SELECT pp.public_id FROM friendships f JOIN player_profiles pp ON pp.user_id = CASE WHEN f.user_id = ? THEN f.friend_id ELSE f.user_id END
         WHERE f.status = 'blocked' AND (f.user_id = ? OR f.friend_id = ?) LIMIT 500`,
      )
      .bind(userId, userId, userId)
      .all<{ public_id: string }>(),
    orgId ? db.prepare('SELECT name FROM organizations WHERE id = ?').bind(orgId).first<{ name: string }>() : null,
  ]);
  return { look: json<Appearance | null>(look?.data, null) as Appearance, blocks: blocks.results.map((r) => r.public_id), org: org?.name ?? null };
}
