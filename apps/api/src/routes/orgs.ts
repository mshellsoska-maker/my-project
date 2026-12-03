import { Hono, type Context } from 'hono';
import { z } from 'zod';
import {
  CreateOrgSchema,
  ErrorCode,
  OrgFundsSchema,
  OrgInviteSchema,
  OrgItemsSchema,
  OrgMemberRoleSchema,
  OrgRoleSchema,
  OrgProfileSchema,
  ORG_ABOUT_MAX,
  ORG_TAGLINE_MAX,
  FOUNDER_CAPITAL,
  FOUNDER_ITEMS,
  ORG_HQ_TYPE,
  SPAWN_POINT,
  CHUNK_SIZE,
  OrgHqSchema,
  canBeHq,
  buildingOriginInLot,
  getBuilding,
  getItem,
  getProfession,
  normalizePublicText,
  publicTextIssue,
  type OrgDTO,
  type OrgHq,
  type OrgPermission,
} from '@parallel/shared';
import type { AppEnv } from '../env';
import { idempotencyKey, intParam, loadPlayer, parseBody, rateLimit, requireActive, requireUser } from '../lib/context';
import { assertFound, fail } from '../lib/errors';
import { cityWallet, json, orgWallet, profileByPublicId, userWallet } from '../lib/game';
import { SYSTEM_ROLES, membership, permGuard, requireOrgPerm } from '../lib/orgs';
import { MINT, SINK, Tx, type WalletRef } from '../lib/tx';

export const orgs = new Hono<AppEnv>();

interface OrgRow {
  id: number;
  name: string;
  type: string;
  description: string;
  tagline: string;
  recruiting: number;
  hiring: string;
  about_hidden: number;
  logo: string;
  owner_user_id: number;
  city_id: number | null;
  reputation: number;
  status: string;
  created_at: number;
  owner_name?: string;
  members?: number;
  hq_building_id: number | null;
  hq_x?: number | null;
  hq_y?: number | null;
  hq_type?: string | null;
}

const ORG_SELECT = `SELECT o.*, (SELECT name FROM player_profiles WHERE user_id = o.owner_user_id) AS owner_name,
  (SELECT COUNT(*) FROM organization_members WHERE org_id = o.id) AS members,
  hb.x AS hq_x, hb.y AS hq_y, hb.type AS hq_type FROM organizations o LEFT JOIN buildings hb ON hb.id = o.hq_building_id`;

function orgDTO(r: OrgRow): OrgDTO {
  return {
    id: r.id,
    name: r.name,
    type: r.type,
    tagline: r.about_hidden ? '' : r.tagline,
    description: r.about_hidden ? '' : r.description,
    recruiting: r.recruiting === 1,
    hiring: json<string[]>(r.hiring, []),
    aboutHidden: r.about_hidden === 1,
    logo: json(r.logo, { shape: 0, color: 0, symbol: 0 }),
    ownerName: r.owner_name ?? '?',
    members: r.members ?? 0,
    reputation: r.reputation,
    createdAt: r.created_at,
    cityId: r.city_id,
    hq: r.hq_building_id && r.hq_x != null && r.hq_y != null ? { buildingId: r.hq_building_id, x: r.hq_x, y: r.hq_y, type: r.hq_type ?? ORG_HQ_TYPE } : null,
  };
}

/** Paying the city for a plot, as when a plot is bought: half to the city treasury, the rest leaves the economy. */
function payForPlot(tx: Tx, from: WalletRef, plot: HqPlot, key: string, initiator: number) {
  const toCity = plot.city_id ? Math.floor(plot.price / 2) : 0;
  if (toCity) tx.transfer({ from, to: cityWallet(plot.city_id!), amount: toCity, type: 'plot_purchase', key: `${key}:city`, group: key, initiator, ref: ['plot', plot.id] });
  tx.transfer({ from, to: SINK, amount: plot.price - toCity, type: 'plot_purchase', key, group: key, initiator, ref: ['plot', plot.id] });
}

interface HqPlot {
  id: number;
  x: number;
  y: number;
  cx: number;
  cy: number;
  price: number;
  city_id: number | null;
}

/**
 * Checks where a (new or existing) organization will live and returns the price on top of any fee and the
 * statements that put it there. A new HQ is put up on a free plot (the chosen one or the nearest to the city
 * centre); an owned building is handed over to the organization. Runs inside the caller's batch.
 */
async function prepareHq(c: Context<AppEnv>, userId: number, hq: OrgHq, orgName: string, existingOrg?: number) {
  const db = c.var.db;
  if (hq.kind === 'building') {
    const b = assertFound(
      await db.prepare('SELECT id, type, cx, cy, plot_id, owner_type, owner_id, status FROM buildings WHERE id = ?').bind(hq.buildingId).first<{ id: number; type: string; cx: number; cy: number; plot_id: number | null; owner_type: string; owner_id: number; status: string }>(),
      'building',
    );
    const ownedByOrg = existingOrg !== undefined && b.owner_type === 'org' && b.owner_id === existingOrg;
    if (!ownedByOrg && (b.owner_type !== 'user' || b.owner_id !== userId)) fail(ErrorCode.NOT_OWNER, 'Buy this building first, then found the organization in it');
    const def = getBuilding(b.type);
    if (!def || !canBeHq(b.type, def.category)) fail(ErrorCode.BAD_REQUEST, 'Homes, parks and public buildings cannot be headquarters');
    if (b.status !== 'active') fail(ErrorCode.INVALID_STATE, 'Finish building it first');
    const taken = await db.prepare("SELECT 1 AS x FROM organizations WHERE hq_building_id = ? AND status != 'dissolved'").bind(b.id).first();
    if (taken) fail(ErrorCode.CONFLICT, 'This building is already a headquarters');
    return {
      price: 0,
      plot: null as HqPlot | null,
      apply(tx: Tx, orgId: number) {
        tx.sql("UPDATE buildings SET owner_type = 'org', owner_id = ?, name = ?, sale_price = NULL, updated_at = ? WHERE id = ? AND owner_type = ? AND owner_id = ?", orgId, orgName, tx.now, b.id, b.owner_type, b.owner_id).assertChanged();
        if (b.plot_id) tx.sql("UPDATE land_plots SET owner_type = 'org', owner_id = ? WHERE id = ? AND owner_type = ? AND owner_id = ?", orgId, b.plot_id, b.owner_type, b.owner_id);
        tx.sql('UPDATE organizations SET hq_building_id = ? WHERE id = ?', b.id, orgId);
        tx.worldChange(b.cx, b.cy, 'building_transfer', b.id);
      },
    };
  }
  const cols = 'id, x, y, cx, cy, price, city_id';
  const plot = hq.plotId
    ? await db.prepare(`SELECT ${cols} FROM land_plots WHERE id = ? AND status = 'available'`).bind(hq.plotId).first<HqPlot>()
    : await db
        .prepare(`SELECT ${cols} FROM land_plots WHERE status = 'available' AND NOT EXISTS (SELECT 1 FROM buildings WHERE plot_id = land_plots.id) ORDER BY (x + 2 - ?) * (x + 2 - ?) + (y + 2 - ?) * (y + 2 - ?), id LIMIT 1`)
        .bind(SPAWN_POINT[0], SPAWN_POINT[0], SPAWN_POINT[1], SPAWN_POINT[1])
        .first<HqPlot>();
  if (!plot) return fail(ErrorCode.CONFLICT, hq.plotId ? 'This plot is no longer free' : 'No free plot for a new building right now');
  const def = getBuilding(ORG_HQ_TYPE)!;
  const o = buildingOriginInLot(def, plot.x, plot.y);
  return {
    price: plot.price,
    plot,
    apply(tx: Tx, orgId: number) {
      tx.sql("UPDATE land_plots SET status = 'owned', owner_type = 'org', owner_id = ?, acquired_at = ? WHERE id = ? AND status = 'available'", orgId, tx.now, plot.id).assertChanged();
      tx.sql(
        `INSERT INTO buildings (type, x, y, w, d, cx, cy, plot_id, owner_type, owner_id, city_id, name, variant, level, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'org', ?, ?, ?, ?, 1, 'active', ?, ?)`,
        def.id, o.x, o.y, def.w, def.d, Math.floor(o.x / CHUNK_SIZE), Math.floor(o.y / CHUNK_SIZE), plot.id, orgId, plot.city_id, orgName, orgId % def.palette.length, tx.now, tx.now,
      );
      tx.sql('UPDATE organizations SET hq_building_id = (SELECT id FROM buildings WHERE plot_id = ?) WHERE id = ?', plot.id, orgId);
      tx.worldChange(plot.cx, plot.cy, 'plot_sold', plot.id);
    },
  };
}

const orgLog = (tx: Tx, orgId: number, actor: number | null, action: string, data: Record<string, unknown> = {}) =>
  tx.sql('INSERT INTO organization_log (org_id, actor_user_id, action, data, created_at) VALUES (?, ?, ?, ?, ?)', orgId, actor, action, JSON.stringify(data), tx.now);

async function loadOrg(c: Context<AppEnv>) {
  const o = assertFound(await c.var.db.prepare(`${ORG_SELECT} WHERE o.id = ?`).bind(intParam(c, 'id')).first<OrgRow>(), 'organization');
  if (o.status === 'dissolved') fail(ErrorCode.NOT_FOUND, 'organization not found');
  return o;
}

orgs.get('/', async (c) => {
  const q = (c.req.query('q') ?? '').trim().toLowerCase().slice(0, 24).replace(/[%_]/g, '');
  const hiring = (c.req.query('hiring') ?? '').trim();
  const recruiting = c.req.query('recruiting') === '1';
  const where = ["o.status = 'active'"];
  const params: unknown[] = [];
  if (q) {
    where.push('(o.name_lower LIKE ? OR (o.about_hidden = 0 AND lower(o.tagline) LIKE ?))');
    params.push(`%${q}%`, `%${q}%`);
  }
  if (hiring && getProfession(hiring)) {
    where.push('o.recruiting = 1 AND EXISTS (SELECT 1 FROM json_each(o.hiring) WHERE value = ?)');
    params.push(hiring);
  } else if (recruiting) where.push('o.recruiting = 1');
  const rows = await c.var.db
    .prepare(`${ORG_SELECT} WHERE ${where.join(' AND ')} ORDER BY o.recruiting DESC, o.reputation DESC, o.id LIMIT 30`)
    .bind(...params)
    .all<OrgRow>();
  return c.json({ items: rows.results.map(orgDTO) });
});

/** Validates and normalizes a public profile text; fails with a reason the client can show. */
function cleanAbout(raw: string | undefined, max: number, lines: number): string | undefined {
  if (raw === undefined) return undefined;
  const v = normalizePublicText(raw, lines);
  if (v.length > max) fail(ErrorCode.BAD_REQUEST, `Up to ${max} characters`, { field: max === ORG_TAGLINE_MAX ? 'tagline' : 'description', reason: 'too_long' });
  const issue = publicTextIssue(v);
  if (issue) fail(ErrorCode.TEXT_REJECTED, 'This text cannot be published', { field: max === ORG_TAGLINE_MAX ? 'tagline' : 'description', reason: issue });
  return v;
}

/** Choices for headquarters: the free plot a new building would go on (and its price), and buildings you own that qualify. */
orgs.get('/hq-options', async (c) => {
  const u = requireUser(c);
  const db = c.var.db;
  const [plot, mine] = await Promise.all([
    db
      .prepare(`SELECT id, x, y, price FROM land_plots WHERE status = 'available' AND NOT EXISTS (SELECT 1 FROM buildings WHERE plot_id = land_plots.id) ORDER BY (x + 2 - ?) * (x + 2 - ?) + (y + 2 - ?) * (y + 2 - ?), id LIMIT 1`)
      .bind(SPAWN_POINT[0], SPAWN_POINT[0], SPAWN_POINT[1], SPAWN_POINT[1])
      .first<{ id: number; x: number; y: number; price: number }>(),
    db.prepare("SELECT id, type, name, x, y FROM buildings WHERE owner_type = 'user' AND owner_id = ? AND status = 'active' ORDER BY id LIMIT 50").bind(u.id).all<{ id: number; type: string; name: string | null; x: number; y: number }>(),
  ]);
  const buildings = (mine.results ?? []).filter((b) => {
    const def = getBuilding(b.type);
    return !!def && canBeHq(b.type, def.category);
  });
  return c.json({ fee: c.var.cfg.orgFoundFee, newPlot: plot ?? null, buildings });
});

orgs.get('/mine', async (c) => {
  const u = requireUser(c);
  const db = c.var.db;
  const m = await membership(db, u.id);
  const invites = await db
    .prepare("SELECT i.id, i.kind, i.created_at, o.id AS org_id, o.name FROM organization_invites i JOIN organizations o ON o.id = i.org_id WHERE i.user_id = ? AND i.status = 'pending' AND i.kind = 'invite' ORDER BY i.id DESC LIMIT 20")
    .bind(u.id)
    .all();
  return c.json({ membership: m ? { orgId: m.orgId, role: m.roleName, rank: m.rank, permissions: [...m.perms], isOwner: m.isOwner } : null, invites: invites.results });
});

orgs.get('/:id', async (c) => {
  const o = await loadOrg(c);
  const db = c.var.db;
  const viewer = c.var.user?.id ?? 0;
  const m = viewer ? await membership(db, viewer) : null;
  const isMember = m?.orgId === o.id;
  const [members, roles, buildings] = await db.batch([
    db.prepare('SELECT p.public_id, p.name, p.level, m.joined_at, r.id AS role_id, r.name AS role, r.rank FROM organization_members m JOIN player_profiles p ON p.user_id = m.user_id JOIN organization_roles r ON r.id = m.role_id WHERE m.org_id = ? ORDER BY r.rank DESC, m.joined_at LIMIT 60').bind(o.id),
    db.prepare('SELECT id, name, permissions, rank, is_system FROM organization_roles WHERE org_id = ? ORDER BY rank DESC').bind(o.id),
    db.prepare("SELECT id, type, name, level, x, y, status FROM buildings WHERE owner_type = 'org' AND owner_id = ? ORDER BY id LIMIT 50").bind(o.id),
  ]);
  let privateData: Record<string, unknown> | null = null;
  if (isMember) {
    const [w, inv, log, apps] = await db.batch([
      db.prepare("SELECT balance FROM wallets WHERE owner_type = 'org' AND owner_id = ? AND kind = 'main'").bind(o.id),
      db.prepare("SELECT item_id, qty, provenance FROM inventory WHERE owner_type = 'org' AND owner_id = ? AND qty > 0 ORDER BY item_id").bind(o.id),
      db.prepare('SELECT l.action, l.data, l.created_at, p.name AS actor FROM organization_log l LEFT JOIN player_profiles p ON p.user_id = l.actor_user_id WHERE l.org_id = ? ORDER BY l.id DESC LIMIT 40').bind(o.id),
      db.prepare("SELECT i.id, p.public_id, p.name, p.level, i.created_at FROM organization_invites i JOIN player_profiles p ON p.user_id = i.user_id WHERE i.org_id = ? AND i.kind = 'application' AND i.status = 'pending' ORDER BY i.id LIMIT 30").bind(o.id),
    ]);
    privateData = {
      balance: (w!.results[0] as { balance: number } | undefined)?.balance ?? 0,
      inventory: inv!.results,
      log: (log!.results as { data: string }[]).map((r) => ({ ...r, data: json(r.data, {}) })),
      applications: apps!.results,
      me: { role: m!.roleName, rank: m!.rank, permissions: [...m!.perms], isOwner: m!.isOwner },
    };
  }
  return c.json({
    org: orgDTO(o),
    members: members!.results,
    roles: (roles!.results as { permissions: string }[]).map((r) => ({ ...r, permissions: json(r.permissions, []) })),
    buildings: buildings!.results,
    private: privateData,
  });
});

orgs.post('/', async (c) => {
  requireActive(c);
  rateLimit(`org:${c.var.user!.id}`, 5, c.var.now);
  const body = await parseBody(c, CreateOrgSchema);
  if (publicTextIssue(body.name)) fail(ErrorCode.INVALID_NAME, 'This name cannot be used');
  const tagline = cleanAbout(body.tagline, ORG_TAGLINE_MAX, 1) ?? '';
  const about = cleanAbout(body.description, ORG_ABOUT_MAX, 12) ?? '';
  const db = c.var.db;
  const now = c.var.now;
  const cfg = c.var.cfg;
  const p = await loadPlayer(c);
  // A founder credit (Founder pack) skips the level requirement and the fee and brings starting capital.
  const founder = (p.profile.founder_credits ?? 0) > 0;
  if (!founder && p.profile.level < 2) fail(ErrorCode.LEVEL_TOO_LOW, 'Requires level 2');
  if (await membership(db, p.user.id)) fail(ErrorCode.INVALID_STATE, 'Leave your current organization first');
  const key = idempotencyKey(c, 'org_found');
  const hq = await prepareHq(c, p.user.id, body.hq, body.name);
  const orgId = '(SELECT id FROM organizations WHERE owner_user_id = ? ORDER BY id DESC LIMIT 1)';
  // Explicit id so the founder capital can be addressed in the same batch; a concurrent founding that took the
  // same id makes this batch fail as a whole (409, try again).
  const newId = ((await db.prepare('SELECT COALESCE(MAX(id), 0) + 1 AS id FROM organizations').first<{ id: number }>())?.id ?? 1) as number;
  const tx = new Tx(db, now);
  // the founder pack covers the fee and the plot of a new headquarters
  if (founder) tx.sql('UPDATE player_profiles SET founder_credits = founder_credits - 1 WHERE user_id = ? AND founder_credits > 0', p.user.id).assertChanged();
  else {
    tx.transfer({ from: userWallet(p.user.id), to: SINK, amount: cfg.orgFoundFee, type: 'org_fee', key, initiator: p.user.id, memo: body.name });
    if (hq.plot && hq.price > 0) payForPlot(tx, userWallet(p.user.id), hq.plot, `${key}:plot`, p.user.id);
  }
  tx.sql(
    'INSERT INTO organizations (id, name, name_lower, type, tagline, description, logo, owner_user_id, city_id, created_at, about_updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    newId, body.name, body.name.toLowerCase(), body.type, tagline, about, JSON.stringify(body.logo), p.user.id, p.profile.city_id, now, tagline || about ? now : null,
  );
  tx.sql(`INSERT INTO wallets (owner_type, owner_id, kind, balance, created_at) VALUES ('org', ${orgId}, 'main', 0, ?)`, p.user.id, now);
  tx.sql(
    `INSERT INTO organization_roles (org_id, name, permissions, rank, is_system) VALUES ${SYSTEM_ROLES.map(() => `(${orgId}, ?, ?, ?, 1)`).join(', ')}`,
    ...SYSTEM_ROLES.flatMap((r) => [p.user.id, r.name, JSON.stringify(r.perms), r.rank]),
  );
  tx.sql(`INSERT INTO organization_members (user_id, org_id, role_id, joined_at) VALUES (?, ${orgId}, (SELECT id FROM organization_roles WHERE org_id = ${orgId} AND rank = 100), ?)`, p.user.id, p.user.id, p.user.id, now);
  tx.sql(`UPDATE player_profiles SET org_id = ${orgId}, updated_at = ? WHERE user_id = ?`, p.user.id, now, p.user.id);
  tx.sql(`INSERT INTO organization_log (org_id, actor_user_id, action, data, created_at) VALUES (${orgId}, ?, 'founded', ?, ?)`, p.user.id, p.user.id, JSON.stringify({ founder, hq: body.hq.kind }), now);
  hq.apply(tx, newId);
  if (founder) {
    tx.transfer({ from: MINT, to: orgWallet(newId), amount: FOUNDER_CAPITAL, type: 'founder_capital', key: `founder:${newId}`, initiator: p.user.id, provenance: 'purchased', ref: ['org', newId] });
    for (const [item, qty] of Object.entries(FOUNDER_ITEMS)) tx.addItem({ type: 'org', id: newId }, item, qty, 'purchased');
  }
  await tx.commit({ onCheck: ErrorCode.INSUFFICIENT_FUNDS, onUnique: ErrorCode.NAME_TAKEN, message: `Not enough PC (fee ${cfg.orgFoundFee}${hq.price ? ` + plot ${hq.price}` : ''}) or name taken` });
  const o = await db.prepare(`${ORG_SELECT} WHERE o.owner_user_id = ? ORDER BY o.id DESC LIMIT 1`).bind(p.user.id).first<OrgRow>();
  return c.json({ org: orgDTO(o!) }, 201);
});

/**
 * Headquarters for an organization founded before every organization had one (or that lost it): a new building
 * on a free plot paid from the organization's funds, or a building the organization or its manager owns.
 */
orgs.post('/:id/hq', async (c) => {
  requireActive(c);
  const body = await parseBody(c, OrgHqSchema);
  const o = await loadOrg(c);
  const u = requireUser(c);
  await requireOrgPerm(c.var.db, u.id, 'manage_assets', o.id);
  if (o.hq_building_id) fail(ErrorCode.INVALID_STATE, 'The organization already has headquarters');
  const hq = await prepareHq(c, u.id, body, o.name, o.id);
  const key = idempotencyKey(c, `org_hq:${o.id}`);
  const tx = new Tx(c.var.db, c.var.now);
  const guard = permGuard(u.id, o.id, 'manage_assets');
  tx.assert(guard.sql, ...guard.params);
  tx.assert('EXISTS (SELECT 1 FROM organizations WHERE id = ? AND hq_building_id IS NULL)', o.id);
  if (hq.plot && hq.price > 0) payForPlot(tx, orgWallet(o.id), hq.plot, key, u.id);
  hq.apply(tx, o.id);
  orgLog(tx, o.id, u.id, 'hq_set', { kind: body.kind });
  await tx.commit({ onCheck: ErrorCode.INSUFFICIENT_FUNDS, message: `The organization needs ${hq.price} PC for the plot` });
  const r = await c.var.db.prepare(`${ORG_SELECT} WHERE o.id = ?`).bind(o.id).first<OrgRow>();
  return c.json({ org: orgDTO(r!) });
});

/**
 * Public profile ("визитка"): pitch, about text, recruiting switch and wanted professions. Owner, or a member the
 * owner granted `manage_org`. Text is normalized and filtered (links, contacts, abuse); moderators can hide it.
 */
orgs.put('/:id', async (c) => {
  requireActive(c);
  const body = await parseBody(c, OrgProfileSchema);
  const o = await loadOrg(c);
  const u = requireUser(c);
  const m = await requireOrgPerm(c.var.db, u.id, 'manage_org', o.id);
  // per editor, after the permission check, so outsiders cannot use up the owner's quota
  rateLimit(`orgprofile:${u.id}`, 6, c.var.now);
  const tagline = cleanAbout(body.tagline, ORG_TAGLINE_MAX, 1);
  const about = cleanAbout(body.description, ORG_ABOUT_MAX, 12);
  const hiring = body.hiring ? [...new Set(body.hiring)] : undefined;
  if (hiring?.some((h) => !getProfession(h))) fail(ErrorCode.BAD_REQUEST, 'Unknown profession');
  const textChanged = tagline !== undefined || about !== undefined;
  const tx = new Tx(c.var.db, c.var.now);
  tx.sql(
    `UPDATE organizations SET tagline = COALESCE(?, tagline), description = COALESCE(?, description), recruiting = COALESCE(?, recruiting),
       hiring = COALESCE(?, hiring), logo = COALESCE(?, logo), about_hidden = CASE WHEN ? THEN 0 ELSE about_hidden END,
       about_updated_at = CASE WHEN ? THEN ? ELSE about_updated_at END WHERE id = ? AND status = 'active'`,
    tagline ?? null, about ?? null, body.recruiting === undefined ? null : body.recruiting ? 1 : 0, hiring ? JSON.stringify(hiring) : null,
    body.logo ? JSON.stringify(body.logo) : null, textChanged ? 1 : 0, textChanged ? 1 : 0, c.var.now, o.id,
  );
  tx.assertChanged();
  tx.assert(permGuard(u.id, o.id, 'manage_org').sql, ...permGuard(u.id, o.id, 'manage_org').params);
  orgLog(tx, o.id, u.id, 'profile_updated', { text: textChanged, recruiting: body.recruiting ?? null, hiring: hiring ?? null, by: m.roleName });
  await tx.commit();
  const r = await c.var.db.prepare(`${ORG_SELECT} WHERE o.id = ?`).bind(o.id).first<OrgRow>();
  return c.json({ org: orgDTO(r!) });
});

// ---------- Roles ----------

orgs.post('/:id/roles', async (c) => {
  requireActive(c);
  const body = await parseBody(c, OrgRoleSchema);
  const o = await loadOrg(c);
  const u = requireUser(c);
  const m = await requireOrgPerm(c.var.db, u.id, 'manage_roles', o.id);
  if (body.rank >= m.rank) fail(ErrorCode.NO_PERMISSION, 'A role must rank below your own');
  for (const perm of body.permissions) if (!m.isOwner && !m.perms.has(perm)) fail(ErrorCode.NO_PERMISSION, `You cannot grant ${perm}`);
  const n = await c.var.db.prepare('SELECT COUNT(*) AS n FROM organization_roles WHERE org_id = ?').bind(o.id).first<{ n: number }>();
  if ((n?.n ?? 0) >= 16) fail(ErrorCode.LIMIT_REACHED, 'Up to 16 roles');
  const tx = new Tx(c.var.db, c.var.now);
  tx.sql('INSERT INTO organization_roles (org_id, name, permissions, rank, is_system) VALUES (?, ?, ?, ?, 0)', o.id, body.name, JSON.stringify(body.permissions), body.rank);
  orgLog(tx, o.id, u.id, 'role_created', { name: body.name });
  await tx.commit({ onUnique: ErrorCode.ALREADY_EXISTS, message: 'A role with this name exists' });
  return c.json({ ok: true }, 201);
});

orgs.put('/:id/roles/:roleId', async (c) => {
  requireActive(c);
  const body = await parseBody(c, OrgRoleSchema);
  const o = await loadOrg(c);
  const u = requireUser(c);
  const db = c.var.db;
  const m = await requireOrgPerm(db, u.id, 'manage_roles', o.id);
  const role = assertFound(await db.prepare('SELECT * FROM organization_roles WHERE id = ? AND org_id = ?').bind(intParam(c, 'roleId'), o.id).first<{ id: number; rank: number; is_system: number }>(), 'role');
  if (role.rank >= m.rank || body.rank >= m.rank) fail(ErrorCode.NO_PERMISSION, 'You can only edit roles below your rank');
  if (role.rank === 100) fail(ErrorCode.NO_PERMISSION, 'The owner role is fixed');
  for (const perm of body.permissions) if (!m.isOwner && !m.perms.has(perm)) fail(ErrorCode.NO_PERMISSION, `You cannot grant ${perm}`);
  const tx = new Tx(db, c.var.now);
  tx.sql('UPDATE organization_roles SET name = ?, permissions = ?, rank = ? WHERE id = ?', body.name, JSON.stringify(body.permissions), body.rank, role.id);
  orgLog(tx, o.id, u.id, 'role_updated', { name: body.name });
  await tx.commit({ onUnique: ErrorCode.ALREADY_EXISTS });
  return c.json({ ok: true });
});

orgs.delete('/:id/roles/:roleId', async (c) => {
  requireActive(c);
  const o = await loadOrg(c);
  const u = requireUser(c);
  const db = c.var.db;
  const m = await requireOrgPerm(db, u.id, 'manage_roles', o.id);
  const role = assertFound(await db.prepare('SELECT * FROM organization_roles WHERE id = ? AND org_id = ?').bind(intParam(c, 'roleId'), o.id).first<{ id: number; rank: number; is_system: number; name: string }>(), 'role');
  if (role.is_system || role.rank >= m.rank) fail(ErrorCode.NO_PERMISSION, 'This role cannot be deleted');
  const tx = new Tx(db, c.var.now);
  tx.assert('NOT EXISTS (SELECT 1 FROM organization_members WHERE role_id = ?)', role.id);
  tx.sql('DELETE FROM organization_roles WHERE id = ?', role.id);
  orgLog(tx, o.id, u.id, 'role_deleted', { name: role.name });
  await tx.commit({ onAssert: ErrorCode.INVALID_STATE, message: 'Reassign members of this role first' });
  return c.json({ ok: true });
});

// ---------- Membership ----------

orgs.post('/:id/invites', async (c) => {
  requireActive(c);
  rateLimit(`orginv:${c.var.user!.id}`, 20, c.var.now);
  const { player } = await parseBody(c, OrgInviteSchema);
  const o = await loadOrg(c);
  const u = requireUser(c);
  const db = c.var.db;
  await requireOrgPerm(db, u.id, 'invite', o.id);
  const target = assertFound(await profileByPublicId(db, player), 'player');
  if (await membership(db, target.user_id)) fail(ErrorCode.INVALID_STATE, 'This player is already in an organization');
  const tx = new Tx(db, c.var.now);
  tx.assert("NOT EXISTS (SELECT 1 FROM organization_invites WHERE org_id = ? AND user_id = ? AND status = 'pending')", o.id, target.user_id);
  tx.sql("INSERT INTO organization_invites (org_id, user_id, kind, created_by, created_at) VALUES (?, ?, 'invite', ?, ?)", o.id, target.user_id, u.id, c.var.now);
  tx.notify(target.user_id, 'org_invite', { orgId: o.id, org: o.name });
  orgLog(tx, o.id, u.id, 'invited', { player: target.name });
  await tx.commit({ onAssert: ErrorCode.ALREADY_EXISTS, message: 'Already invited' });
  return c.json({ ok: true }, 201);
});

orgs.post('/:id/apply', async (c) => {
  requireActive(c);
  rateLimit(`orgapply:${c.var.user!.id}`, 10, c.var.now);
  const o = await loadOrg(c);
  const u = requireUser(c);
  const db = c.var.db;
  if (await membership(db, u.id)) fail(ErrorCode.INVALID_STATE, 'Leave your current organization first');
  const tx = new Tx(db, c.var.now);
  tx.assert("NOT EXISTS (SELECT 1 FROM organization_invites WHERE org_id = ? AND user_id = ? AND status = 'pending')", o.id, u.id);
  tx.sql("INSERT INTO organization_invites (org_id, user_id, kind, created_by, created_at) VALUES (?, ?, 'application', ?, ?)", o.id, u.id, u.id, c.var.now);
  tx.notify(o.owner_user_id, 'org_application', { orgId: o.id });
  await tx.commit({ onAssert: ErrorCode.ALREADY_EXISTS, message: 'Already applied' });
  return c.json({ ok: true }, 201);
});

/** Accept/decline: invites by the invited player, applications by a member with manage_members. */
orgs.post('/invites/:inviteId/:action{accept|decline}', async (c) => {
  requireActive(c);
  const u = requireUser(c);
  const db = c.var.db;
  const now = c.var.now;
  const accept = c.req.param('action') === 'accept';
  const inv = assertFound(
    await db.prepare("SELECT * FROM organization_invites WHERE id = ? AND status = 'pending'").bind(intParam(c, 'inviteId')).first<{ id: number; org_id: number; user_id: number; kind: string }>(),
    'invite',
  );
  let guard: { sql: string; params: unknown[] } | null = null;
  if (inv.kind === 'invite') {
    if (inv.user_id !== u.id) fail(ErrorCode.NOT_FOUND, 'invite not found');
  } else {
    await requireOrgPerm(db, u.id, 'manage_members', inv.org_id);
    guard = permGuard(u.id, inv.org_id, 'manage_members');
  }
  const tx = new Tx(db, now);
  if (guard) tx.assert(guard.sql, ...guard.params);
  tx.sql("UPDATE organization_invites SET status = ? WHERE id = ? AND status = 'pending'", accept ? 'accepted' : 'declined', inv.id).assertChanged();
  if (accept) {
    const max = c.var.cfg.orgMaxMembers;
    tx.assert('(SELECT COUNT(*) FROM organization_members WHERE org_id = ?) < ?', inv.org_id, max);
    tx.sql('INSERT INTO organization_members (user_id, org_id, role_id, joined_at) VALUES (?, ?, (SELECT id FROM organization_roles WHERE org_id = ? AND is_system = 1 AND rank = 20), ?)', inv.user_id, inv.org_id, inv.org_id, now);
    tx.sql('UPDATE player_profiles SET org_id = ?, updated_at = ? WHERE user_id = ?', inv.org_id, now, inv.user_id);
    tx.sql("UPDATE organization_invites SET status = 'cancelled' WHERE user_id = ? AND status = 'pending' AND id <> ?", inv.user_id, inv.id);
    orgLog(tx, inv.org_id, inv.user_id, 'joined');
    if (inv.kind === 'application') tx.notify(inv.user_id, 'org_accepted', { orgId: inv.org_id });
  }
  await tx.commit({ onUnique: ErrorCode.INVALID_STATE, onAssert: ErrorCode.LIMIT_REACHED, message: 'Already in an organization or the organization is full' });
  return c.json({ ok: true });
});

async function targetMember(c: Context<AppEnv>, orgId: number) {
  const t = assertFound(await profileByPublicId(c.var.db, c.req.param('publicId') ?? ''), 'player');
  const row = await c.var.db
    .prepare('SELECT m.role_id, r.rank FROM organization_members m JOIN organization_roles r ON r.id = m.role_id WHERE m.user_id = ? AND m.org_id = ?')
    .bind(t.user_id, orgId)
    .first<{ role_id: number; rank: number }>();
  if (!row) return fail(ErrorCode.NOT_FOUND, 'Not a member');
  return { ...t, ...row };
}

orgs.put('/:id/members/:publicId/role', async (c) => {
  requireActive(c);
  const { roleId } = await parseBody(c, OrgMemberRoleSchema);
  const o = await loadOrg(c);
  const u = requireUser(c);
  const db = c.var.db;
  const m = await requireOrgPerm(db, u.id, 'manage_members', o.id);
  const t = await targetMember(c, o.id);
  const role = assertFound(await db.prepare('SELECT id, rank, name FROM organization_roles WHERE id = ? AND org_id = ?').bind(roleId, o.id).first<{ id: number; rank: number; name: string }>(), 'role');
  if (t.user_id === u.id || t.rank >= m.rank || role.rank >= m.rank) fail(ErrorCode.NO_PERMISSION, 'You can only manage members and roles below your rank');
  const tx = new Tx(db, c.var.now);
  tx.assert(permGuard(u.id, o.id, 'manage_members').sql, ...permGuard(u.id, o.id, 'manage_members').params);
  tx.sql('UPDATE organization_members SET role_id = ? WHERE user_id = ? AND org_id = ?', role.id, t.user_id, o.id).assertChanged();
  tx.notify(t.user_id, 'org_role', { orgId: o.id, role: role.name });
  orgLog(tx, o.id, u.id, 'role_assigned', { player: t.name, role: role.name });
  await tx.commit();
  return c.json({ ok: true });
});

orgs.delete('/:id/members/:publicId', async (c) => {
  requireActive(c);
  const o = await loadOrg(c);
  const u = requireUser(c);
  const db = c.var.db;
  const m = await requireOrgPerm(db, u.id, 'manage_members', o.id);
  const t = await targetMember(c, o.id);
  if (t.user_id === u.id || t.rank >= m.rank) fail(ErrorCode.NO_PERMISSION, 'You can only remove members below your rank');
  const tx = new Tx(db, c.var.now);
  tx.sql('DELETE FROM organization_members WHERE user_id = ? AND org_id = ?', t.user_id, o.id).assertChanged();
  tx.sql('UPDATE player_profiles SET org_id = NULL WHERE user_id = ?', t.user_id);
  tx.notify(t.user_id, 'org_removed', { orgId: o.id, org: o.name });
  orgLog(tx, o.id, u.id, 'member_removed', { player: t.name });
  await tx.commit();
  return c.json({ ok: true });
});

orgs.post('/:id/leave', async (c) => {
  const o = await loadOrg(c);
  const u = requireUser(c);
  if (o.owner_user_id === u.id) fail(ErrorCode.INVALID_STATE, 'The owner must transfer ownership or dissolve the organization');
  const tx = new Tx(c.var.db, c.var.now);
  tx.sql('DELETE FROM organization_members WHERE user_id = ? AND org_id = ?', u.id, o.id).assertChanged();
  tx.sql('UPDATE player_profiles SET org_id = NULL WHERE user_id = ?', u.id);
  orgLog(tx, o.id, u.id, 'left');
  await tx.commit();
  return c.json({ ok: true });
});

orgs.post('/:id/transfer-ownership', async (c) => {
  requireActive(c);
  const { player } = await parseBody(c, OrgInviteSchema);
  const o = await loadOrg(c);
  const u = requireUser(c);
  if (o.owner_user_id !== u.id) fail(ErrorCode.NOT_OWNER);
  const t = assertFound(await profileByPublicId(c.var.db, player), 'player');
  const tx = new Tx(c.var.db, c.var.now);
  tx.assert('EXISTS (SELECT 1 FROM organization_members WHERE user_id = ? AND org_id = ?)', t.user_id, o.id);
  tx.sql('UPDATE organizations SET owner_user_id = ? WHERE id = ? AND owner_user_id = ?', t.user_id, o.id, u.id).assertChanged();
  tx.sql('UPDATE organization_members SET role_id = (SELECT id FROM organization_roles WHERE org_id = ? AND rank = 100) WHERE user_id = ?', o.id, t.user_id);
  tx.sql('UPDATE organization_members SET role_id = (SELECT id FROM organization_roles WHERE org_id = ? AND rank = 80 AND is_system = 1) WHERE user_id = ?', o.id, u.id);
  tx.notify(t.user_id, 'org_owner', { orgId: o.id });
  orgLog(tx, o.id, u.id, 'ownership_transferred', { to: t.name });
  await tx.commit({ onAssert: ErrorCode.BAD_REQUEST, message: 'The new owner must be a member' });
  return c.json({ ok: true });
});

/** Dissolve: owner only; treasury and items go to the owner, buildings become the owner's. */
orgs.post('/:id/dissolve', async (c) => {
  requireActive(c);
  const o = await loadOrg(c);
  const u = requireUser(c);
  if (o.owner_user_id !== u.id) fail(ErrorCode.NOT_OWNER);
  const db = c.var.db;
  const now = c.var.now;
  const bal = (await db.prepare("SELECT balance FROM wallets WHERE owner_type = 'org' AND owner_id = ? AND kind = 'main'").bind(o.id).first<{ balance: number }>())?.balance ?? 0;
  const tx = new Tx(db, now);
  tx.sql("UPDATE organizations SET status = 'dissolved', name_lower = name_lower || '#' || id WHERE id = ? AND status = 'active'", o.id).assertChanged();
  tx.assert("NOT EXISTS (SELECT 1 FROM market_listings WHERE seller_type = 'org' AND seller_id = ? AND status = 'active')", o.id);
  tx.transfer({ from: orgWallet(o.id), to: userWallet(u.id), amount: bal, type: 'org_dissolve', key: `org_dissolve:${o.id}` });
  tx.sql(
    `INSERT INTO inventory (owner_type, owner_id, item_id, qty, provenance, updated_at) SELECT 'user', ?, item_id, qty, provenance, ? FROM inventory WHERE owner_type = 'org' AND owner_id = ? AND qty > 0
     ON CONFLICT (owner_type, owner_id, item_id) DO UPDATE SET qty = qty + excluded.qty, provenance = CASE WHEN provenance = excluded.provenance THEN provenance ELSE 'mixed' END, updated_at = excluded.updated_at`,
    u.id, now, o.id,
  );
  tx.sql("DELETE FROM inventory WHERE owner_type = 'org' AND owner_id = ?", o.id);
  tx.sql("UPDATE buildings SET owner_type = 'user', owner_id = ?, updated_at = ? WHERE owner_type = 'org' AND owner_id = ?", u.id, now, o.id);
  tx.sql("UPDATE land_plots SET owner_type = 'user', owner_id = ? WHERE owner_type = 'org' AND owner_id = ?", u.id, o.id);
  tx.sql('UPDATE organizations SET hq_building_id = NULL WHERE id = ?', o.id);
  tx.sql(`INSERT INTO notifications (user_id, kind, payload, created_at) SELECT user_id, 'org_dissolved', ?, ? FROM organization_members WHERE org_id = ? AND user_id <> ?`, JSON.stringify({ org: o.name }), now, o.id, u.id);
  tx.sql('UPDATE player_profiles SET org_id = NULL WHERE org_id = ?', o.id);
  tx.sql('DELETE FROM organization_members WHERE org_id = ?', o.id);
  tx.sql("UPDATE organization_invites SET status = 'cancelled' WHERE org_id = ? AND status = 'pending'", o.id);
  tx.audit(u.id, 'org_dissolve', 'org', o.id, { balance: bal });
  await tx.commit({ onAssert: ErrorCode.INVALID_STATE, message: 'Cancel active market listings of the organization first' });
  return c.json({ ok: true, returned: bal });
});

// ---------- Treasury ----------

orgs.post('/:id/deposit', async (c) => {
  requireActive(c);
  const { amount } = await parseBody(c, OrgFundsSchema);
  const o = await loadOrg(c);
  const u = requireUser(c);
  await requireOrgPerm(c.var.db, u.id, 'contribute', o.id);
  const key = idempotencyKey(c, `orgdep:${o.id}`);
  const tx = new Tx(c.var.db, c.var.now);
  tx.transfer({ from: userWallet(u.id), to: orgWallet(o.id), amount, type: 'org_deposit', key, initiator: u.id, ref: ['org', o.id] });
  orgLog(tx, o.id, u.id, 'deposit', { amount });
  await tx.commit({ onCheck: ErrorCode.INSUFFICIENT_FUNDS, onUnique: ErrorCode.CONFLICT, message: 'Not enough PC' });
  return c.json({ ok: true });
});

orgs.post('/:id/withdraw', async (c) => {
  requireActive(c);
  const body = await parseBody(c, OrgFundsSchema.extend({ to: z.string().regex(/^[A-Z0-9]{6,10}$/).optional() }));
  const o = await loadOrg(c);
  const u = requireUser(c);
  const db = c.var.db;
  await requireOrgPerm(db, u.id, 'spend_funds', o.id);
  // Payouts go to a member (salary) — never to outsiders, to keep org funds traceable.
  const target = body.to ? assertFound(await profileByPublicId(db, body.to), 'player') : { user_id: u.id, name: '' };
  const key = idempotencyKey(c, `orgwd:${o.id}`);
  const g = permGuard(u.id, o.id, 'spend_funds');
  const tx = new Tx(db, c.var.now);
  tx.assert(g.sql, ...g.params);
  tx.assert('EXISTS (SELECT 1 FROM organization_members WHERE user_id = ? AND org_id = ?)', target.user_id, o.id);
  tx.transfer({ from: orgWallet(o.id), to: userWallet(target.user_id), amount: body.amount, type: 'org_payout', key, initiator: u.id, ref: ['org', o.id] });
  if (target.user_id !== u.id) tx.notify(target.user_id, 'org_payout', { org: o.name, amount: body.amount });
  orgLog(tx, o.id, u.id, 'payout', { amount: body.amount, to: target.name || null });
  await tx.commit({ onCheck: ErrorCode.INSUFFICIENT_FUNDS, onAssert: ErrorCode.NO_PERMISSION, onUnique: ErrorCode.CONFLICT, message: 'Not enough funds in the treasury' });
  return c.json({ ok: true });
});

orgs.post('/:id/items/:dir{deposit|withdraw}', async (c) => {
  requireActive(c);
  const { itemId, qty } = await parseBody(c, OrgItemsSchema);
  if (!getItem(itemId)) fail(ErrorCode.BAD_REQUEST, 'Unknown item');
  const o = await loadOrg(c);
  const u = requireUser(c);
  const db = c.var.db;
  const dep = c.req.param('dir') === 'deposit';
  const perm: OrgPermission = dep ? 'contribute' : 'manage_assets';
  await requireOrgPerm(db, u.id, perm, o.id);
  const g = permGuard(u.id, o.id, perm);
  const me = { type: 'user' as const, id: u.id };
  const org = { type: 'org' as const, id: o.id };
  const tx = new Tx(db, c.var.now);
  tx.assert(g.sql, ...g.params);
  if (dep) tx.moveItem(me, org, itemId, qty);
  else tx.moveItem(org, me, itemId, qty);
  orgLog(tx, o.id, u.id, dep ? 'items_deposit' : 'items_withdraw', { itemId, qty });
  await tx.commit({ onAssert: ErrorCode.INSUFFICIENT_ITEMS, message: 'Not enough items' });
  return c.json({ ok: true });
});
