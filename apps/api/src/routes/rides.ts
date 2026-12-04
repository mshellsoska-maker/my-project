/**
 * Open-air rides (ferris wheel, carousel, roller coaster): a player standing at the attraction pays the ticket to
 * the city treasury and gets a little energy back. Fixed prices, no random rewards; RIDES_PER_DAY per player.
 */
import { Hono } from 'hono';
import { ErrorCode, RIDES_PER_DAY, getBuilding, utcDay } from '@parallel/shared';
import type { AppEnv } from '../env';
import { energyNow, idempotencyKey, intParam, loadPlayer, rateLimit, requireActive, requireAt } from '../lib/context';
import { assertFound, fail } from '../lib/errors';
import { cityWallet, counters, userWallet } from '../lib/game';
import { Tx } from '../lib/tx';
import { getBuildingRow } from '../lib/world';

export const rides = new Hono<AppEnv>();

rides.post('/:buildingId', async (c) => {
  requireActive(c);
  rateLimit(`ride:${c.var.user!.id}`, 10, c.var.now);
  const b = assertFound(await getBuildingRow(c.var.db, intParam(c, 'buildingId')), 'building');
  const ride = getBuilding(b.type)?.ride;
  if (!ride || b.status !== 'active') return fail(ErrorCode.BAD_REQUEST, 'This is not a ride');
  const p = await loadPlayer(c);
  requireAt(p, b.id);
  const now = c.var.now;
  const day = utcDay(now);
  const done = (await counters(c.var.db, p.user.id, day, ['rides'])).rides ?? 0;
  if (done >= RIDES_PER_DAY) fail(ErrorCode.LIMIT_REACHED, `${RIDES_PER_DAY} rides a day — come back tomorrow`);
  const e = energyNow(c, p);
  const gain = Math.min(ride.energy, e.max - e.energy);
  const key = idempotencyKey(c, `ride:${b.id}`);
  const tx = new Tx(c.var.db, now);
  tx.transfer({ from: userWallet(p.user.id), to: cityWallet(b.city_id ?? 1), amount: ride.price, type: 'ride', key, initiator: p.user.id, ref: ['building', b.id], memo: b.type });
  tx.bump(p.user.id, day, 'rides');
  if (gain > 0)
    tx.sql(
      'UPDATE player_profiles SET energy = ?, energy_updated_at = ?, updated_at = ? WHERE user_id = ? AND energy = ? AND energy_updated_at = ?',
      e.energy + gain, e.energy + gain >= e.max ? now : e.updatedAt, now, p.user.id, p.profile.energy, p.profile.energy_updated_at,
    ).assertChanged();
  await tx.commit({ onUnique: ErrorCode.CONFLICT });
  return c.json({ price: ride.price, gained: gain, energy: e.energy + gain, ridesLeft: RIDES_PER_DAY - done - 1 });
});
