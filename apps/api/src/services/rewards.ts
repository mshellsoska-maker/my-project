import type { Db } from '@parallel/database';
import { getItem, type RewardContent } from '@parallel/shared';
import { json } from '../lib/game';
import { MINT, Tx } from '../lib/tx';

interface ClaimRow {
  id: number;
  user_id: number;
  content: string;
  source_type: string;
  period_id: string | null;
  category: string | null;
  rank: number | null;
}

/** Applies a virtual reward inside a transaction (idempotent through the claim status guard). */
export function applyReward(tx: Tx, userId: number, claimId: number, content: RewardContent, key: string) {
  tx.sql("UPDATE reward_claims SET status = 'granted', granted_at = ?, history = json_insert(history, '$[#]', json_object('status', 'granted', 'at', ?)) WHERE id = ? AND status = 'pending'", tx.now, tx.now, claimId).assertChanged();
  if (content.pc && content.pc > 0) tx.transfer({ from: MINT, to: { type: 'user', id: userId }, amount: content.pc, type: 'reward', key, provenance: 'reward', ref: ['reward', claimId] });
  for (const [itemId, qty] of Object.entries(content.items ?? {})) if (getItem(itemId) && qty > 0) tx.addItem({ type: 'user', id: userId }, itemId, qty, 'reward');
  if (content.title) tx.sql('INSERT OR IGNORE INTO player_achievements (user_id, achievement_id, unlocked_at) VALUES (?, ?, ?)', userId, `title:${content.title}`, tx.now);
}

/** Grants up to `limit` pending virtual rewards of a user automatically. */
export async function grantPendingRewards(db: Db, now: number, userId: number, limit = 3): Promise<number> {
  const rows = await db
    .prepare("SELECT id, user_id, content, source_type, period_id, category, rank FROM reward_claims WHERE user_id = ? AND status = 'pending' AND reward_type = 'virtual' ORDER BY id LIMIT ?")
    .bind(userId, limit)
    .all<ClaimRow>();
  let granted = 0;
  for (const r of rows.results) {
    const content = json<RewardContent>(r.content, {});
    const tx = new Tx(db, now);
    applyReward(tx, userId, r.id, content, `reward:${r.id}`);
    tx.notify(userId, 'reward_granted', { source: r.source_type, period: r.period_id, category: r.category, rank: r.rank, content });
    try {
      await tx.commit();
      granted++;
    } catch {
      /* already granted concurrently */
    }
  }
  return granted;
}
