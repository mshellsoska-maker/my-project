/** Database side of the streets: path planning around buildings and water, and the one save when a player leaves. */
import type { Db } from '@parallel/database';
import { planRoute } from '../lib/world';
import type { StreetDeps } from './street';

export function streetDeps(db: Db, onChange?: StreetDeps['onChange']): StreetDeps {
  return {
    async plan(from, to) {
      if (from[0] === to[0] && from[1] === to[1]) return [from];
      const r = await planRoute(db, from, to, false);
      return r.fallback ? null : r.points;
    },
    async persist(id, x, y, iss) {
      const now = Date.now();
      await db
        .prepare('UPDATE player_profiles SET pos_x = ?, pos_y = ?, location_building_id = NULL, pos_at = ?, updated_at = ? WHERE public_id = ? AND COALESCE(pos_at, 0) <= ?')
        .bind(x, y, now, now, id, iss)
        .run();
    },
    onChange,
  };
}
