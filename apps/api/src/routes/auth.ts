import { Hono } from 'hono';
import { z } from 'zod';
import { ErrorCode } from '@parallel/shared';
import { isProduction, type AppEnv } from '../env';
import { SESSION_TTL_MS, sha256Hex, signSession, validateInitData, type TelegramUser } from '../lib/auth';
import { parseBody, rateLimit } from '../lib/context';
import { fail } from '../lib/errors';
import { Tx } from '../lib/tx';

export const auth = new Hono<AppEnv>();

async function upsertUser(c: { var: AppEnv['Variables']; env: AppEnv['Bindings'] }, tg: TelegramUser, kind: string) {
  const db = c.var.db;
  const now = c.var.now;
  const tgId = String(tg.id);
  await db
    .prepare(
      `INSERT INTO users (telegram_id, username, first_name, language_code, is_premium, created_at, last_seen_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (telegram_id) DO UPDATE SET username = excluded.username, first_name = excluded.first_name,
         language_code = excluded.language_code, is_premium = excluded.is_premium, last_seen_at = excluded.last_seen_at`,
    )
    .bind(tgId, tg.username ?? null, tg.first_name?.slice(0, 64) ?? null, tg.language_code ?? null, tg.is_premium ? 1 : 0, now, now)
    .run();
  const user = await db.prepare('SELECT id, status, session_epoch FROM users WHERE telegram_id = ?').bind(tgId).first<{ id: number; status: string; session_epoch: number }>();
  if (!user) return fail(ErrorCode.INTERNAL, 'User upsert failed');
  if (user.status === 'banned') fail(ErrorCode.FORBIDDEN, 'This account is banned. You can appeal via /help in the bot.');
  const tx = new Tx(db, now);
  tx.sql('INSERT INTO sessions (user_id, kind, created_at, expires_at, user_agent) VALUES (?, ?, ?, ?, ?)', user.id, kind, now, now + SESSION_TTL_MS, c.var.user ? null : null);
  const admins = (c.env.ADMIN_TELEGRAM_IDS ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  if (admins.includes(tgId)) tx.sql("INSERT OR IGNORE INTO admin_roles (user_id, role, created_at) VALUES (?, 'owner', ?)", user.id, now);
  await tx.commit();
  const token = await signSession(c.env.SESSION_SECRET!, user.id, user.session_epoch, now + SESSION_TTL_MS, 'u');
  return { token, expiresAt: now + SESSION_TTL_MS, userId: user.id };
}

auth.post('/telegram', async (c) => {
  rateLimit(`auth:${c.req.header('cf-connecting-ip') ?? 'local'}`, 20, c.var.now);
  const { initData } = await parseBody(c, z.object({ initData: z.string().min(10).max(8192) }));
  if (!c.env.BOT_TOKEN || !c.env.SESSION_SECRET) fail(ErrorCode.INTERNAL, 'Server is not configured');
  const r = await validateInitData(initData, c.env.BOT_TOKEN!, c.var.now);
  if (!r) fail(ErrorCode.UNAUTHORIZED, 'Invalid Telegram authorization');
  const s = await upsertUser(c, r!.user, 'telegram');
  return c.json({ ...s, startParam: r!.startParam, languageCode: r!.user.language_code ?? null });
});

/** Local development login — impossible in production. */
auth.post('/dev', async (c) => {
  if (isProduction(c.env) || c.env.DEV_AUTH !== '1') fail(ErrorCode.FORBIDDEN, 'Dev auth is disabled');
  if (!c.env.SESSION_SECRET) fail(ErrorCode.INTERNAL, 'SESSION_SECRET missing');
  const body = await parseBody(c, z.object({ telegramId: z.number().int().positive(), firstName: z.string().max(64).default('Dev'), languageCode: z.string().max(8).default('en') }));
  const s = await upsertUser(c, { id: body.telegramId, first_name: body.firstName, language_code: body.languageCode }, 'dev');
  return c.json(s);
});

/** Exchanges a one-time code (sent by the bot to an admin) for an admin-panel session. */
auth.post('/admin', async (c) => {
  rateLimit(`admin-auth:${c.req.header('cf-connecting-ip') ?? 'local'}`, 10, c.var.now);
  const { code } = await parseBody(c, z.object({ code: z.string().min(16).max(128) }));
  const db = c.var.db;
  const hash = await sha256Hex(code);
  const row = await db
    .prepare('SELECT l.user_id, u.session_epoch FROM admin_login_codes l JOIN users u ON u.id = l.user_id JOIN admin_roles a ON a.user_id = l.user_id WHERE l.code_hash = ? AND l.used_at IS NULL AND l.expires_at > ?')
    .bind(hash, c.var.now)
    .first<{ user_id: number; session_epoch: number }>();
  if (!row) fail(ErrorCode.UNAUTHORIZED, 'Invalid or expired code');
  const tx = new Tx(db, c.var.now);
  tx.sql('UPDATE admin_login_codes SET used_at = ? WHERE code_hash = ? AND used_at IS NULL', c.var.now, hash).assertChanged();
  tx.audit(row!.user_id, 'admin.login', 'user', row!.user_id);
  await tx.commit();
  const exp = c.var.now + 12 * 3600_000;
  return c.json({ token: await signSession(c.env.SESSION_SECRET!, row!.user_id, row!.session_epoch, exp, 'a'), expiresAt: exp });
});

/** Dev-only admin token for local admin panel testing. */
auth.post('/admin/dev', async (c) => {
  if (isProduction(c.env) || c.env.DEV_AUTH !== '1') fail(ErrorCode.FORBIDDEN, 'Dev auth is disabled');
  const { telegramId } = await parseBody(c, z.object({ telegramId: z.number().int().positive() }));
  const s = await upsertUser(c, { id: telegramId, first_name: 'Admin' }, 'dev');
  const row = await c.var.db.prepare('SELECT a.role, u.session_epoch FROM admin_roles a JOIN users u ON u.id = a.user_id WHERE a.user_id = ?').bind(s.userId).first<{ session_epoch: number }>();
  if (!row) fail(ErrorCode.FORBIDDEN, 'Not an admin (add the id to ADMIN_TELEGRAM_IDS)');
  const exp = c.var.now + 12 * 3600_000;
  return c.json({ token: await signSession(c.env.SESSION_SECRET!, s.userId, row!.session_epoch, exp, 'a'), expiresAt: exp });
});

auth.post('/logout-all', async (c) => {
  const u = c.var.user;
  if (!u) fail(ErrorCode.UNAUTHORIZED);
  await c.var.db.prepare('UPDATE users SET session_epoch = session_epoch + 1 WHERE id = ?').bind(u!.id).run();
  return c.json({ ok: true });
});
