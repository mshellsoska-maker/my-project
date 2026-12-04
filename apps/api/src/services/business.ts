import { TILL_KIND, isBusinessType } from '@parallel/shared';
import type { Db } from '@parallel/database';
import { ESCROW, Tx, type WalletRef } from '../lib/tx';
import type { BuildingRow } from '../lib/world';

/** The business's own cash: customers pay into it, wages come out of it. It stays with the building. */
export const tillWallet = (buildingId: number): WalletRef => ({ type: 'system', id: buildingId, kind: TILL_KIND });

export function ensureTill(tx: Tx, buildingId: number): Tx {
  return tx.sql("INSERT OR IGNORE INTO wallets (owner_type, owner_id, kind, balance, created_at) VALUES ('system', ?, ?, 0, ?)", buildingId, TILL_KIND, tx.now);
}

/** A player or an organization runs this workplace and pays the people who work there. */
export function isEmployer(b: Pick<BuildingRow, 'owner_type' | 'type'>): boolean {
  return (b.owner_type === 'user' || b.owner_type === 'org') && isBusinessType(b.type);
}

export interface ShiftMoneyRow {
  id: number;
  building_id: number;
  reserved: number;
}

/** Ends a shift that was not completed; wages held for it go back to the business till. */
export async function endShift(db: Db, now: number, s: ShiftMoneyRow, status: 'expired' | 'abandoned'): Promise<void> {
  const tx = new Tx(db, now);
  tx.sql("UPDATE job_shifts SET status = ?, reserved = 0 WHERE id = ? AND status = 'active'", status, s.id).assertChanged();
  if (s.reserved > 0) {
    ensureTill(tx, s.building_id);
    tx.transfer({ from: ESCROW, to: tillWallet(s.building_id), amount: s.reserved, type: 'wage_release', key: `wage_release:${s.id}`, ref: ['shift', s.id] });
  }
  // Losing the race means someone else already ended it (and released the money): nothing to do.
  await tx.commit().catch(() => undefined);
}
