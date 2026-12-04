/**
 * Private text chat between two players (DECISIONS.md #20, SECURITY.md "Private chat").
 *
 * - Works only when BOTH players declared "I am 16+" in settings. That is a self-declaration, not a verified age.
 * - Every message goes through the chat filter (links, phone numbers, e-mails, @handles, messenger names, abuse,
 *   shouting/spam), per-minute and daily limits, a daily cap on new conversations with non-friends and a cap on
 *   messages to a stranger who has not replied.
 * - Blocks work both ways; restricted (muted) and banned players cannot write.
 * - Recipients get one in-app notification per sender until they read it; message text never goes to Telegram.
 * - Messages are kept 30 days (cron, services/chat.ts); a report keeps a snapshot for moderators.
 * Only public ids, in-game names and looks are exposed — never Telegram ids or real names.
 */
import { Hono, type Context } from 'hono';
import {
  CHAT_MAX_LEN,
  ChatReportSchema,
  ChatSendSchema,
  ErrorCode,
  chatTextIssue,
  normalizeChatText,
  utcDay,
  type Appearance,
  type ChatBlockReason,
  type ChatConversationDTO,
  type ChatMessageDTO,
  type ChatPeerDTO,
  type ChatThreadDTO,
} from '@parallel/shared';
import { levelForXp } from '@parallel/economy';
import type { Db } from '@parallel/database';
import type { AppEnv } from '../env';
import { idempotencyKey, intParam, parseBody, rateLimit, requireUser } from '../lib/context';
import { fail } from '../lib/errors';
import { json } from '../lib/game';
import { Tx } from '../lib/tx';

export const CHAT_LIMITS = {
  /** Messages per sender per minute (counted in the database, so it holds across Worker isolates). */
  perMinute: 10,
  /** Messages per sender per UTC day. */
  perDay: 300,
  /** New conversations per UTC day with players who are not friends. */
  newChatsPerDay: 5,
  /** Messages to a non-friend who has never replied. */
  unansweredMax: 3,
  /** The same text again within this time is refused. */
  repeatMs: 10 * 60_000,
  page: 30,
} as const;

export const chat = new Hono<AppEnv>();

const PUBLIC_ID = /^[A-Z0-9]{6,10}$/;
const pair = (x: number, y: number): [number, number] => (x < y ? [x, y] : [y, x]);

/** Threads of `userId` whose last message is from the other side and unread (for the More badge). */
export function unreadChatsStmt(db: Db, userId: number) {
  return db
    .prepare(
      `SELECT COUNT(*) AS n FROM dm_threads t JOIN player_profiles p ON p.user_id = CASE WHEN t.user_a = ? THEN t.user_b ELSE t.user_a END AND p.age16_at IS NOT NULL
       WHERE ((t.user_a = ? AND t.a_read_id < t.last_msg_id) OR (t.user_b = ? AND t.b_read_id < t.last_msg_id)) AND t.last_sender_id <> ?`,
    )
    .bind(userId, userId, userId, userId);
}

interface MeRow {
  user_id: number;
  public_id: string;
  name: string;
  age16_at: number | null;
}
interface PeerRow extends MeRow {
  xp: number;
  status: string;
  appearance: string | null;
}
interface ThreadRow {
  id: number;
  user_a: number;
  user_b: number;
  last_msg_id: number;
  a_read_id: number;
  b_read_id: number;
  a_sent: number;
  b_sent: number;
}
interface MessageRow {
  id: number;
  sender_id: number;
  text: string;
  hidden: number;
  created_at: number;
}

const peerDTO = (p: PeerRow): ChatPeerDTO => ({ publicId: p.public_id, name: p.name, level: levelForXp(p.xp), appearance: json<Appearance | null>(p.appearance, null) });
const messageDTO = (m: MessageRow, me: number): ChatMessageDTO => ({ id: m.id, mine: m.sender_id === me, text: m.hidden ? '' : m.text, hidden: m.hidden === 1, at: m.created_at });

/** The caller and the other player (by public id), or 404. */
async function loadPair(c: Context<AppEnv>) {
  const user = requireUser(c);
  const pid = c.req.param('publicId') ?? '';
  if (!PUBLIC_ID.test(pid)) fail(ErrorCode.NOT_FOUND, 'player not found');
  const db = c.var.db;
  const [meR, peerR] = await db.batch([
    db.prepare('SELECT user_id, public_id, name, age16_at FROM player_profiles WHERE user_id = ?').bind(user.id),
    db
      .prepare(
        `SELECT p.user_id, p.public_id, p.name, p.xp, p.age16_at, u.status, ca.data AS appearance
         FROM player_profiles p JOIN users u ON u.id = p.user_id LEFT JOIN character_appearance ca ON ca.user_id = p.user_id WHERE p.public_id = ?`,
      )
      .bind(pid),
  ]);
  const me = meR!.results[0] as MeRow | undefined;
  if (!me) return fail(ErrorCode.NO_CHARACTER, 'Create a character first');
  const peer = peerR!.results[0] as PeerRow | undefined;
  if (!peer) return fail(ErrorCode.NOT_FOUND, 'player not found');
  if (peer.user_id === me.user_id) fail(ErrorCode.BAD_REQUEST, 'That is you');
  return { user, me, peer, db };
}

/** Friendship rows in both directions → friends / who blocked whom. */
function relations(rows: { user_id: number; status: string }[], me: number) {
  const mine = rows.find((r) => r.user_id === me)?.status;
  const theirs = rows.find((r) => r.user_id !== me)?.status;
  return { friends: mine === 'accepted', blockedByMe: mine === 'blocked', blockedMe: theirs === 'blocked' };
}

function blockReason(c: Context<AppEnv>, me: MeRow, peer: PeerRow, rel: ReturnType<typeof relations>): ChatBlockReason {
  if (me.age16_at === null) return 'age_self';
  if (rel.blockedByMe) return 'blocked_by_you';
  // banned or blocked us: the same neutral answer, so a block is not revealed
  if (peer.status === 'banned' || rel.blockedMe) return 'unavailable';
  if (peer.age16_at === null) return 'age_other';
  const u = c.var.user!;
  if (u.status === 'restricted' && (u.restricted_until === null || u.restricted_until > c.var.now)) return 'restricted';
  return null;
}

const relStmt = (db: Db, a: number, b: number) =>
  db.prepare('SELECT user_id, status FROM friendships WHERE (user_id = ? AND friend_id = ?) OR (user_id = ? AND friend_id = ?)').bind(a, b, b, a);

// ---------------- Conversations list ----------------

chat.get('/threads', async (c) => {
  const user = requireUser(c);
  const db = c.var.db;
  const me = await db.prepare('SELECT age16_at FROM player_profiles WHERE user_id = ?').bind(user.id).first<{ age16_at: number | null }>();
  if (!me) return fail(ErrorCode.NO_CHARACTER, 'Create a character first');
  if (me.age16_at === null) return c.json({ age16: false, items: [] });
  const rows = await db
    .prepare(
      `SELECT t.id, t.last_at, p.public_id, p.name, p.xp, p.age16_at, ca.data AS appearance,
         m.text AS last_text, m.hidden AS last_hidden, m.sender_id AS last_sender, m.created_at AS last_created,
         (SELECT COUNT(*) FROM dm_messages x WHERE x.thread_id = t.id AND x.sender_id <> ? AND x.hidden = 0
            AND x.id > CASE WHEN t.user_a = ? THEN t.a_read_id ELSE t.b_read_id END) AS unread
       FROM dm_threads t
       JOIN player_profiles p ON p.user_id = CASE WHEN t.user_a = ? THEN t.user_b ELSE t.user_a END AND p.age16_at IS NOT NULL
       JOIN users u ON u.id = p.user_id AND u.status <> 'banned'
       LEFT JOIN character_appearance ca ON ca.user_id = p.user_id
       LEFT JOIN dm_messages m ON m.id = t.last_msg_id
       WHERE (t.user_a = ? OR t.user_b = ?) AND t.last_msg_id > 0
       ORDER BY t.last_at DESC LIMIT 50`,
    )
    .bind(user.id, user.id, user.id, user.id, user.id)
    .all<PeerRow & { last_text: string | null; last_hidden: number | null; last_sender: number | null; last_created: number | null; unread: number }>();
  const items: ChatThreadDTO[] = rows.results.map((r) => ({
    peer: peerDTO(r),
    last: r.last_created === null ? null : { text: r.last_hidden ? '' : (r.last_text ?? ''), hidden: r.last_hidden === 1, mine: r.last_sender === user.id, at: r.last_created },
    unread: r.unread,
  }));
  return c.json({ age16: true, items });
});

// ---------------- One conversation ----------------

chat.get('/with/:publicId', async (c) => {
  const { user, me, peer, db } = await loadPair(c);
  const before = Number(c.req.query('before') ?? 0);
  const [a, b] = pair(me.user_id, peer.user_id);
  const [relR, threadR, msgR] = await db.batch([
    relStmt(db, me.user_id, peer.user_id),
    db.prepare('SELECT * FROM dm_threads WHERE user_a = ? AND user_b = ?').bind(a, b),
    db
      .prepare(
        `SELECT m.id, m.sender_id, m.text, m.hidden, m.created_at FROM dm_messages m JOIN dm_threads t ON t.id = m.thread_id
         WHERE t.user_a = ? AND t.user_b = ? ${Number.isInteger(before) && before > 0 ? 'AND m.id < ?' : ''} ORDER BY m.id DESC LIMIT ?`,
      )
      .bind(...[a, b, ...(Number.isInteger(before) && before > 0 ? [before] : []), CHAT_LIMITS.page + 1]),
  ]);
  const rel = relations(relR!.results as { user_id: number; status: string }[], me.user_id);
  const reason = blockReason(c, me, peer, rel);
  // Chat is off unless both declared 16+: then no history is shown either.
  const visible = reason !== 'age_self' && reason !== 'age_other';
  const rows = visible ? (msgR!.results as unknown as MessageRow[]) : [];
  const page = rows.slice(0, CHAT_LIMITS.page).reverse();
  const thread = threadR!.results[0] as ThreadRow | undefined;
  if (visible && thread && !(before > 0)) {
    const side = thread.user_a === user.id ? 'a' : 'b';
    if ((side === 'a' ? thread.a_read_id : thread.b_read_id) < thread.last_msg_id) {
      await db.batch([
        db.prepare(`UPDATE dm_threads SET ${side}_read_id = MAX(${side}_read_id, last_msg_id) WHERE id = ?`).bind(thread.id),
        db
          .prepare("UPDATE notifications SET read_at = ? WHERE user_id = ? AND kind = 'chat_message' AND read_at IS NULL AND json_extract(payload, '$.player') = ?")
          .bind(c.var.now, user.id, peer.public_id),
      ]);
    }
  }
  const body: ChatConversationDTO = {
    peer: peerDTO(peer),
    friends: rel.friends,
    canWrite: reason === null,
    reason,
    messages: page.map((m) => messageDTO(m, user.id)),
    hasMore: rows.length > CHAT_LIMITS.page,
  };
  return c.json(body);
});

chat.post('/with/:publicId', async (c) => {
  const { text: raw } = await parseBody(c, ChatSendSchema);
  const text = normalizeChatText(raw);
  if (text.length < 1 || text.length > CHAT_MAX_LEN) fail(ErrorCode.VALIDATION, `A message is 1–${CHAT_MAX_LEN} characters`, { reason: 'length', max: CHAT_MAX_LEN });
  const issue = chatTextIssue(text);
  if (issue) fail(ErrorCode.TEXT_REJECTED, 'This message cannot be sent', { reason: issue });

  const { user, me, peer, db } = await loadPair(c);
  const now = c.var.now;
  const day = utcDay(now);
  const key = idempotencyKey(c, 'chat');
  const [a, b] = pair(me.user_id, peer.user_id);
  const [relR, threadR, minuteR, countersR, lastR, replayR] = await db.batch([
    relStmt(db, me.user_id, peer.user_id),
    db.prepare('SELECT * FROM dm_threads WHERE user_a = ? AND user_b = ?').bind(a, b),
    db.prepare('SELECT COUNT(*) AS n FROM dm_messages WHERE sender_id = ? AND created_at > ?').bind(me.user_id, now - 60_000),
    db.prepare("SELECT action, count FROM action_counters WHERE user_id = ? AND day = ? AND action IN ('chat_msg', 'chat_new')").bind(me.user_id, day),
    db
      .prepare('SELECT m.text, m.created_at FROM dm_messages m JOIN dm_threads t ON t.id = m.thread_id WHERE t.user_a = ? AND t.user_b = ? AND m.sender_id = ? ORDER BY m.id DESC LIMIT 1')
      .bind(a, b, me.user_id),
    db.prepare('SELECT id, sender_id, text, hidden, created_at FROM dm_messages WHERE idempotency_key = ?').bind(key),
  ]);
  // A retried request (same idempotency key) returns the message it already sent.
  const replay = replayR!.results[0] as MessageRow | undefined;
  if (replay) return c.json({ message: messageDTO(replay, me.user_id) }, 201);

  const rel = relations(relR!.results as { user_id: number; status: string }[], me.user_id);
  const reason = blockReason(c, me, peer, rel);
  if (reason === 'age_self' || reason === 'age_other') fail(ErrorCode.CHAT_AGE_REQUIRED, 'Private chat needs both players to confirm they are 16+', { who: reason === 'age_self' ? 'you' : 'them' });
  if (reason === 'blocked_by_you' || reason === 'unavailable') fail(ErrorCode.CHAT_BLOCKED, 'You cannot message this player', { byYou: reason === 'blocked_by_you' });
  if (reason === 'restricted') fail(ErrorCode.RESTRICTED, 'Your account is temporarily restricted');

  const thread = threadR!.results[0] as ThreadRow | undefined;
  const counters = new Map((countersR!.results as { action: string; count: number }[]).map((r) => [r.action, r.count]));
  const limit = (why: string, message: string) => fail(ErrorCode.CHAT_LIMIT, message, { reason: why });
  if ((minuteR!.results[0] as { n: number }).n >= CHAT_LIMITS.perMinute) limit('minute', 'Too many messages, wait a minute');
  if ((counters.get('chat_msg') ?? 0) >= CHAT_LIMITS.perDay) limit('day', 'Daily message limit reached');
  const isNew = !thread;
  if (isNew && !rel.friends && (counters.get('chat_new') ?? 0) >= CHAT_LIMITS.newChatsPerDay) limit('new_chats', 'Too many new conversations today');
  if (thread && !rel.friends) {
    const meA = thread.user_a === me.user_id;
    const mine = meA ? thread.a_sent : thread.b_sent;
    const theirs = meA ? thread.b_sent : thread.a_sent;
    if (theirs === 0 && mine >= CHAT_LIMITS.unansweredMax) limit('awaiting_reply', 'Wait for a reply first');
  }
  const last = lastR!.results[0] as { text: string; created_at: number } | undefined;
  if (last && last.text === text && now - last.created_at < CHAT_LIMITS.repeatMs) limit('repeat', 'You just sent this');

  const side = a === me.user_id ? 'a' : 'b';
  const tx = new Tx(db, now);
  if (isNew) tx.sql('INSERT INTO dm_threads (user_a, user_b, created_by, last_at, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT (user_a, user_b) DO NOTHING', a, b, me.user_id, now, now);
  // Re-check inside the batch: a block, a cleared 16+ or a ban since the reads above rolls everything back.
  tx.assert(
    `(SELECT age16_at FROM player_profiles WHERE user_id = ?) IS NOT NULL AND (SELECT age16_at FROM player_profiles WHERE user_id = ?) IS NOT NULL
     AND (SELECT status FROM users WHERE id = ?) <> 'banned'
     AND NOT EXISTS (SELECT 1 FROM friendships WHERE status = 'blocked' AND ((user_id = ? AND friend_id = ?) OR (user_id = ? AND friend_id = ?)))`,
    me.user_id,
    peer.user_id,
    peer.user_id,
    me.user_id,
    peer.user_id,
    peer.user_id,
    me.user_id,
  );
  tx.sql('INSERT INTO dm_messages (thread_id, sender_id, text, idempotency_key, created_at) SELECT id, ?, ?, ?, ? FROM dm_threads WHERE user_a = ? AND user_b = ?', me.user_id, text, key, now, a, b).assertChanged();
  tx.sql(
    `UPDATE dm_threads SET last_msg_id = (SELECT MAX(id) FROM dm_messages WHERE thread_id = dm_threads.id), last_sender_id = ?, last_at = ?,
       ${side}_sent = ${side}_sent + 1, ${side}_read_id = (SELECT MAX(id) FROM dm_messages WHERE thread_id = dm_threads.id)
     WHERE user_a = ? AND user_b = ?`,
    me.user_id,
    now,
    a,
    b,
  );
  tx.bump(me.user_id, day, 'chat_msg');
  tx.assert('(SELECT count FROM action_counters WHERE user_id = ? AND day = ? AND action = ?) <= ?', me.user_id, day, 'chat_msg', CHAT_LIMITS.perDay);
  if (isNew && !rel.friends) {
    tx.bump(me.user_id, day, 'chat_new');
    tx.assert('(SELECT count FROM action_counters WHERE user_id = ? AND day = ? AND action = ?) <= ?', me.user_id, day, 'chat_new', CHAT_LIMITS.newChatsPerDay);
  }
  // One in-app notification per sender until it is read. Never pushed to Telegram (not a push kind) and never
  // carries the text.
  tx.sql(
    `INSERT INTO notifications (user_id, kind, payload, created_at) SELECT ?, 'chat_message', ?, ?
     WHERE NOT EXISTS (SELECT 1 FROM notifications WHERE user_id = ? AND kind = 'chat_message' AND read_at IS NULL AND json_extract(payload, '$.player') = ?)`,
    peer.user_id,
    JSON.stringify({ from: me.name, player: me.public_id }),
    now,
    peer.user_id,
    me.public_id,
  );
  await tx.commit({ onAssert: ErrorCode.CONFLICT, message: 'Cannot send right now, try again' });
  const sent = await db.prepare('SELECT id, sender_id, text, hidden, created_at FROM dm_messages WHERE idempotency_key = ?').bind(key).first<MessageRow>();
  return c.json({ message: messageDTO(sent!, user.id) }, 201);
});

// ---------------- Report a message ----------------

chat.post('/messages/:id/report', async (c) => {
  const user = requireUser(c);
  rateLimit(`report:${user.id}`, 5, c.var.now);
  const body = await parseBody(c, ChatReportSchema);
  const id = intParam(c, 'id');
  const db = c.var.db;
  const m = await db
    .prepare('SELECT m.id, m.thread_id, m.sender_id, m.text, m.created_at, t.user_a, t.user_b FROM dm_messages m JOIN dm_threads t ON t.id = m.thread_id WHERE m.id = ?')
    .bind(id)
    .first<MessageRow & { thread_id: number; user_a: number; user_b: number }>();
  // Only the two people in the conversation can see (and report) a message.
  if (!m || (m.user_a !== user.id && m.user_b !== user.id)) return fail(ErrorCode.NOT_FOUND, 'message not found');
  if (m.sender_id === user.id) fail(ErrorCode.BAD_REQUEST, 'You cannot report your own message');
  const [ctxR, namesR, todayR] = await db.batch([
    db
      .prepare('SELECT m.id, p.public_id AS sender, m.text, m.created_at FROM dm_messages m LEFT JOIN player_profiles p ON p.user_id = m.sender_id WHERE m.thread_id = ? AND m.id <= ? ORDER BY m.id DESC LIMIT 6')
      .bind(m.thread_id, m.id),
    db.prepare('SELECT user_id, public_id, name FROM player_profiles WHERE user_id IN (?, ?)').bind(m.user_a, m.user_b),
    db.prepare('SELECT COUNT(*) AS n FROM reports WHERE reporter_id = ? AND created_at > ?').bind(user.id, c.var.now - 86400_000),
  ]);
  if ((todayR!.results[0] as { n: number }).n >= 20) fail(ErrorCode.LIMIT_REACHED, 'Daily report limit reached');
  const names = new Map((namesR!.results as { user_id: number; public_id: string; name: string }[]).map((r) => [r.user_id, { publicId: r.public_id, name: r.name }]));
  // Snapshot for moderators: the message and up to five before it (the report outlives the 30-day retention).
  const snapshot = {
    messageId: m.id,
    text: m.text,
    at: m.created_at,
    sender: names.get(m.sender_id) ?? null,
    reporter: names.get(user.id) ?? null,
    context: (ctxR!.results as { id: number; sender: string | null; text: string; created_at: number }[])
      .filter((r) => r.id !== m.id)
      .reverse()
      .map((r) => ({ id: r.id, from: r.sender, text: r.text, at: r.created_at })),
  };
  await db
    .prepare(
      `INSERT INTO reports (reporter_id, target_type, target_id, reason, details, snapshot, created_at) SELECT ?, 'message', ?, ?, ?, ?, ?
       WHERE NOT EXISTS (SELECT 1 FROM reports WHERE reporter_id = ? AND target_type = 'message' AND target_id = ? AND status = 'open')`,
    )
    .bind(user.id, String(m.id), body.reason, body.details, JSON.stringify(snapshot), c.var.now, user.id, String(m.id))
    .run();
  return c.json({ ok: true }, 201);
});
