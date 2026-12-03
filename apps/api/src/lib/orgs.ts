import type { Db } from '@parallel/database';
import { ErrorCode, type OrgPermission } from '@parallel/shared';
import { fail } from './errors';
import { json } from './game';

export interface Membership {
  orgId: number;
  roleId: number;
  roleName: string;
  rank: number;
  perms: Set<OrgPermission>;
  isOwner: boolean;
}

export async function membership(db: Db, userId: number): Promise<Membership | null> {
  const r = await db
    .prepare(
      `SELECT m.org_id, m.role_id, r.name, r.rank, r.permissions, o.owner_user_id FROM organization_members m
       JOIN organization_roles r ON r.id = m.role_id JOIN organizations o ON o.id = m.org_id
       WHERE m.user_id = ? AND o.status = 'active'`,
    )
    .bind(userId)
    .first<{ org_id: number; role_id: number; name: string; rank: number; permissions: string; owner_user_id: number }>();
  if (!r) return null;
  const isOwner = r.owner_user_id === userId;
  const perms = new Set<OrgPermission>(json<OrgPermission[]>(r.permissions, []));
  return { orgId: r.org_id, roleId: r.role_id, roleName: r.name, rank: isOwner ? 100 : r.rank, perms, isOwner };
}

export async function requireOrgPerm(db: Db, userId: number, perm: OrgPermission, orgId?: number): Promise<Membership> {
  const m = await membership(db, userId);
  if (!m || (orgId !== undefined && m.orgId !== orgId)) return fail(ErrorCode.NO_PERMISSION, 'You are not a member of this organization');
  if (!m.isOwner && !m.perms.has(perm)) fail(ErrorCode.NO_PERMISSION, `Requires permission: ${perm}`);
  return m;
}

/** SQL guard: user still holds `perm` in org (prevents acting on a just-revoked role). */
export function permGuard(userId: number, orgId: number, perm: OrgPermission) {
  return {
    sql: `EXISTS (SELECT 1 FROM organization_members m JOIN organization_roles r ON r.id = m.role_id JOIN organizations o ON o.id = m.org_id
      WHERE m.user_id = ? AND m.org_id = ? AND o.status = 'active' AND (o.owner_user_id = m.user_id OR EXISTS (SELECT 1 FROM json_each(r.permissions) WHERE value = ?)))`,
    params: [userId, orgId, perm] as unknown[],
  };
}

export const SYSTEM_ROLES: { name: string; rank: number; perms: OrgPermission[] }[] = [
  { name: 'Owner', rank: 100, perms: ['manage_org', 'manage_members', 'manage_roles', 'spend_funds', 'manage_assets', 'manage_projects', 'invite', 'contribute'] },
  { name: 'Director', rank: 80, perms: ['manage_members', 'manage_roles', 'spend_funds', 'manage_assets', 'manage_projects', 'invite', 'contribute'] },
  { name: 'Finance', rank: 60, perms: ['spend_funds', 'contribute'] },
  { name: 'Manager', rank: 50, perms: ['manage_projects', 'manage_assets', 'invite', 'contribute'] },
  { name: 'Employee', rank: 20, perms: ['contribute'] },
  { name: 'Intern', rank: 10, perms: [] },
];
