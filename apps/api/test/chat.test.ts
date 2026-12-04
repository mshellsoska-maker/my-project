import { describe, expect, it } from 'vitest';
import { chatTextIssue, publicTextIssue } from '@parallel/shared';
import { runCron } from '../src/services/cron';
import { CHAT_LIMITS } from '../src/routes/chat';
import { makeWorld } from './helpers';

type W = ReturnType<typeof makeWorld>;
type P = Awaited<ReturnType<W['player']>>;

const adult = async (w: W, p: P, on = true) => {
  const r = await w.req('PUT', '/me/settings', { age16: on }, p.token);
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  expect(r.body.settings.age16).toBe(on);
};
const send = (w: W, from: P, to: P, text: string, headers: Record<string, string> = {}) => w.req('POST', `/chat/with/${to.publicId}`, { text }, from.token, headers);
const befriend = async (w: W, a: P, b: P) => {
  await w.req('POST', '/friends/request', { player: b.publicId }, a.token);
  await w.req('POST', `/friends/${a.publicId}/accept`, {}, b.token);
};

describe('chat text filter', () => {
  it('refuses links, contacts, messenger names, abuse and spam; keeps everyday talk', () => {
    for (const ok of ['Привет! Как дела?', 'Want to trade 20 wood for bricks?', 'Push it to the market', 'this hit hard', 'Thanks. Me too!', 'Meet me at home. Ok?', 'Продам за 1 000 000 PC', 'Встретимся в 12:30-13:45', 'nice game. gg', 'Застрахуй дом', 'не колебайся', 'номер квартиры 12', 'Go to the post office'])
      expect(chatTextIssue(ok), ok).toBeNull();
    for (const link of ['go to example.com', 'see t . me / abc', 'www.site.ru', 'сайт точка ру', 'site dot com', 'https://x.io']) expect(chatTextIssue(link), link).toBe('link');
    for (const contact of ['+7 (999) 123-45-67', '8 9 9 9 1 2 3 4 5 6 7', 'call 123-45-67', 'write me a@b.co', '@bobby_99', 'add me in telegram', 'пиши в тг', 'есть ватсап?', 't e l e g r a m', 'tеlеgram', 'discord?', 'WhatsApp me'])
      expect(chatTextIssue(contact), contact).toBe('contact');
    for (const bad of ['fuck you', 'f.u.c.k', 'fuuuuck', 'с у к а', 'ты сука', 'хуйня', 'what a b1tch'.replace('1', 'i')]) expect(chatTextIssue(bad), bad).toBe('profanity');
    for (const spam of ['ПРИВЕТ КАК ДЕЛА У ТЕБЯ', 'buy buy buy buy now', '!!!!!!!!!', 'aaaaaaaaaa']) expect(chatTextIssue(spam), spam).toBe('spam');
    // the public (organization profile) filter is unchanged
    expect(publicTextIssue('пишите @my_manager')).toBe('contact');
    expect(publicTextIssue('We hire builders and drivers. Fair pay, friendly team.')).toBeNull();
  });
});

describe('private chat', () => {
  it('works only when both players declared 16+, and turning it off closes the chat', async () => {
    const w = makeWorld();
    const a = await w.player(1001, 'Alice');
    const b = await w.player(1002, 'Bobby');
    // neither declared: refused, the reason says who
    let r = await send(w, a, b, 'Hi!');
    expect(r.status).toBe(403);
    expect(r.body.error).toMatchObject({ code: 'chat_age_required', details: { who: 'you' } });
    await adult(w, a);
    expect(w.one('SELECT age16_at FROM player_profiles WHERE user_id = ?', a.userId).age16_at).toBe(w.clock.now);
    expect((await w.req('GET', '/me', undefined, a.token)).body.settings.age16).toBe(true);
    r = await send(w, a, b, 'Hi!');
    expect(r.body.error).toMatchObject({ code: 'chat_age_required', details: { who: 'them' } });
    const view = await w.req('GET', `/chat/with/${b.publicId}`, undefined, a.token);
    expect(view.body).toMatchObject({ canWrite: false, reason: 'age_other', messages: [] });
    // never exposes Telegram ids or real names
    expect(JSON.stringify(view.body)).not.toMatch(/1002|telegram/i);
    await adult(w, b);
    r = await send(w, a, b, '  Hi Bobby!\n\n\n\nWant to trade?  ');
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body.message).toMatchObject({ mine: true, text: 'Hi Bobby!\n\nWant to trade?', hidden: false });
    expect(w.all('SELECT * FROM audit_logs WHERE action = ?', 'chat.age16_declared')).toHaveLength(2);
    // Bobby turns 16+ off: chat is closed both ways and history is not shown
    await adult(w, b, false);
    expect((await send(w, a, b, 'Still there?')).body.error.code).toBe('chat_age_required');
    expect((await w.req('GET', `/chat/with/${a.publicId}`, undefined, b.token)).body).toMatchObject({ reason: 'age_self', messages: [] });
    expect((await w.req('GET', '/chat/threads', undefined, b.token)).body).toEqual({ age16: false, items: [] });
    expect((await w.req('GET', '/chat/threads', undefined, a.token)).body.items).toEqual([]);
    // cannot chat with yourself or an unknown id
    expect((await send(w, a, a, 'me')).status).toBe(400);
    expect((await send(w, a, { ...b, publicId: 'ZZZZZZ' }, 'hi')).status).toBe(404);
  });

  it('marks messages read, lists conversations with unread counts and notifies in-app without the text', async () => {
    const w = makeWorld();
    const a = await w.player(1001, 'Alice');
    const b = await w.player(1002, 'Bobby');
    await adult(w, a);
    await adult(w, b);
    expect((await send(w, a, b, 'Hello')).status).toBe(201);
    w.advance(1000);
    expect((await send(w, a, b, 'Are you there?')).status).toBe(201);
    // one notification per sender until read; no message text in it
    const notes = w.all("SELECT payload, telegram_sent FROM notifications WHERE user_id = ? AND kind = 'chat_message'", b.userId);
    expect(notes).toHaveLength(1);
    expect(JSON.parse(notes[0].payload)).toEqual({ from: 'Alice', player: a.publicId });
    const list = await w.req('GET', '/chat/threads', undefined, b.token);
    expect(list.body.items).toHaveLength(1);
    expect(list.body.items[0]).toMatchObject({ peer: { publicId: a.publicId, name: 'Alice' }, last: { text: 'Are you there?', mine: false }, unread: 2 });
    expect((await w.req('GET', '/me', undefined, b.token)).body.unreadChats).toBe(1);
    expect((await w.req('GET', '/me', undefined, a.token)).body.unreadChats).toBe(0);
    // opening the conversation marks it read (and its notification)
    const conv = await w.req('GET', `/chat/with/${a.publicId}`, undefined, b.token);
    expect(conv.body).toMatchObject({ canWrite: true, reason: null, hasMore: false, friends: false });
    expect(conv.body.messages.map((m: { text: string }) => m.text)).toEqual(['Hello', 'Are you there?']);
    expect((await w.req('GET', '/chat/threads', undefined, b.token)).body.items[0].unread).toBe(0);
    expect((await w.req('GET', '/me', undefined, b.token)).body.unreadChats).toBe(0);
    expect(w.one("SELECT read_at FROM notifications WHERE user_id = ? AND kind = 'chat_message'", b.userId).read_at).not.toBeNull();
    // a retried send with the same idempotency key does not duplicate
    const h = { 'idempotency-key': 'chat-key-0001' };
    const first = await send(w, b, a, 'Yes, hi!', h);
    const again = await send(w, b, a, 'Yes, hi!', h);
    expect(again.status).toBe(201);
    expect(again.body.message.id).toBe(first.body.message.id);
    expect(w.one('SELECT COUNT(*) AS n FROM dm_messages').n).toBe(3);
    // pagination: newest last, `before` loads older
    await befriend(w, a, b);
    for (let i = 0; i < 32; i++) {
      w.advance(7000);
      expect((await send(w, a, b, `message number ${i}`)).status).toBe(201);
    }
    const p1 = await w.req('GET', `/chat/with/${a.publicId}`, undefined, b.token);
    expect(p1.body.messages).toHaveLength(CHAT_LIMITS.page);
    expect(p1.body.messages.at(-1).text).toBe('message number 31');
    expect(p1.body.hasMore).toBe(true);
    const p2 = await w.req('GET', `/chat/with/${a.publicId}?before=${p1.body.messages[0].id}`, undefined, b.token);
    expect(p2.body.messages).toHaveLength(5);
    expect(p2.body.hasMore).toBe(false);
  });

  it('refuses filtered text with a reason the client can show', async () => {
    const w = makeWorld();
    const a = await w.player(1001, 'Alice');
    const b = await w.player(1002, 'Bobby');
    await adult(w, a);
    await adult(w, b);
    const cases: [string, string][] = [
      ['join my server www.example.com', 'link'],
      ['call me +7 999 123 45 67', 'contact'],
      ['write to @alice_real', 'contact'],
      ['пиши мне в телеграм', 'contact'],
      ['ты с.у.к.а', 'profanity'],
      ['SELL SELL SELL CHEAP WOOD NOW', 'spam'],
    ];
    for (const [text, reason] of cases) {
      const r = await send(w, a, b, text);
      expect(r.status, text).toBe(422);
      expect(r.body.error, text).toMatchObject({ code: 'text_rejected', details: { reason } });
    }
    expect((await send(w, a, b, '   ')).body.error.code).toBe('validation_error');
    expect((await send(w, a, b, 'x'.repeat(501))).body.error).toMatchObject({ code: 'validation_error', details: { reason: 'length' } });
    const long = Array.from({ length: 50 }, (_, i) => `word${i}`).join(' ').slice(0, 500);
    expect((await send(w, a, b, long)).status).toBe(201);
    expect(w.one('SELECT COUNT(*) AS n FROM dm_messages').n).toBe(1);
  });

  it('respects blocks either way and moderation restrictions', async () => {
    const w = makeWorld();
    const a = await w.player(1001, 'Alice');
    const b = await w.player(1002, 'Bobby');
    await adult(w, a);
    await adult(w, b);
    expect((await send(w, a, b, 'Hi')).status).toBe(201);
    expect((await w.req('POST', `/friends/${a.publicId}/block`, {}, b.token)).status).toBe(200);
    let r = await send(w, a, b, 'Why?');
    expect(r.status).toBe(403);
    expect(r.body.error).toMatchObject({ code: 'chat_blocked', details: { byYou: false } });
    expect((await w.req('GET', `/chat/with/${b.publicId}`, undefined, a.token)).body).toMatchObject({ canWrite: false, reason: 'unavailable' });
    r = await send(w, b, a, 'Bye');
    expect(r.body.error).toMatchObject({ code: 'chat_blocked', details: { byYou: true } });
    expect((await w.req('GET', `/chat/with/${a.publicId}`, undefined, b.token)).body.reason).toBe('blocked_by_you');
    await w.req('POST', `/friends/${a.publicId}/unblock`, {}, b.token);
    expect((await send(w, b, a, 'Sorry, unblocked')).status).toBe(201);
    // a restricted (muted) player can read but not write
    w.db.raw.prepare("UPDATE users SET status = 'restricted', restricted_until = ? WHERE id = ?").run(w.clock.now + 3600_000, a.userId);
    expect((await send(w, a, b, 'hello?')).body.error.code).toBe('restricted');
    expect((await w.req('GET', `/chat/with/${b.publicId}`, undefined, a.token)).body).toMatchObject({ canWrite: false, reason: 'restricted' });
  });

  it('rate limits per minute and per day, caps new conversations with strangers and unanswered messages', async () => {
    const w = makeWorld();
    const ps: P[] = [];
    for (let i = 0; i < 8; i++) {
      const p = await w.player(2000 + i, `Player${i}`);
      await adult(w, p);
      ps.push(p);
    }
    const [a, b, s, ...others] = ps as [P, P, P, ...P[]];
    await befriend(w, a, b);
    for (let i = 0; i < CHAT_LIMITS.perMinute; i++) expect((await send(w, a, b, `line ${i}`)).status).toBe(201);
    let r = await send(w, a, b, 'one more');
    expect(r.status).toBe(429);
    expect(r.body.error).toMatchObject({ code: 'chat_limit', details: { reason: 'minute' } });
    w.advance(61_000);
    expect((await send(w, a, b, 'one more')).status).toBe(201);
    // the same text twice in a row is refused
    expect((await send(w, a, b, 'one more')).body.error.details.reason).toBe('repeat');
    // daily cap (counter preset close to the limit)
    w.db.raw.prepare("UPDATE action_counters SET count = ? WHERE user_id = ? AND action = 'chat_msg'").run(CHAT_LIMITS.perDay, a.userId);
    expect((await send(w, a, b, 'over the cap')).body.error.details.reason).toBe('day');

    // a stranger who gets no reply may send only a few messages
    for (let i = 0; i < CHAT_LIMITS.unansweredMax; i++) expect((await send(w, s, b, `hello stranger ${i}`)).status).toBe(201);
    expect((await send(w, s, b, 'please answer')).body.error.details.reason).toBe('awaiting_reply');
    w.advance(61_000);
    expect((await send(w, b, s, 'hi, who are you?')).status).toBe(201);
    expect((await send(w, s, b, 'thanks for answering')).status).toBe(201);

    // new conversations with non-friends per day (the one with Bobby counts too)
    w.advance(61_000);
    const extra = others.pop()!;
    expect(others).toHaveLength(CHAT_LIMITS.newChatsPerDay - 1);
    for (const o of others) expect((await send(w, s, o, `hi ${o.publicId}`)).status, o.publicId).toBe(201);
    r = await send(w, s, extra, 'hi there');
    expect(r.body.error).toMatchObject({ code: 'chat_limit', details: { reason: 'new_chats' } });
    // the next day it works again
    w.advance(86400_000);
    expect((await send(w, s, extra, 'hi there')).status).toBe(201);
  });

  it('reports snapshot the message, moderators hide it, retention keeps only reported messages', async () => {
    const w = makeWorld();
    const a = await w.player(1001, 'Alice');
    const b = await w.player(1002, 'Bobby');
    const c = await w.player(1003, 'Carol');
    await adult(w, a);
    await adult(w, b);
    await send(w, a, b, 'Hi Bobby');
    w.advance(1000);
    await send(w, b, a, 'Hello');
    w.advance(1000);
    const bad = await send(w, a, b, 'You are a terrible player and I will find you');
    const id = bad.body.message.id;
    // only the recipient may report; the sender and outsiders cannot
    expect((await w.req('POST', `/chat/messages/${id}/report`, { reason: 'harassment' }, a.token)).status).toBe(400);
    expect((await w.req('POST', `/chat/messages/${id}/report`, { reason: 'harassment' }, c.token)).status).toBe(404);
    const rep = await w.req('POST', `/chat/messages/${id}/report`, { reason: 'harassment', details: 'threat' }, b.token);
    expect(rep.status, JSON.stringify(rep.body)).toBe(201);
    const row = w.one("SELECT * FROM reports WHERE target_type = 'message'");
    expect(row).toMatchObject({ target_id: String(id), reason: 'harassment', details: 'threat', status: 'open' });
    const snap = JSON.parse(row.snapshot);
    expect(snap).toMatchObject({ messageId: id, text: 'You are a terrible player and I will find you', sender: { publicId: a.publicId, name: 'Alice' }, reporter: { publicId: b.publicId } });
    expect(snap.context.map((m: { text: string }) => m.text)).toEqual(['Hi Bobby', 'Hello']);
    expect(JSON.stringify(snap)).not.toMatch(/1001|1002/);

    // moderators see the text in the reports list and can hide the message (audited, sender told)
    const adm = await w.req('POST', '/auth/admin/dev', { telegramId: 999 });
    const list = await w.req('GET', '/admin/reports', undefined, adm.body.token);
    expect(JSON.parse(list.body.items[0].snapshot).text).toContain('terrible player');
    expect((await w.req('POST', `/admin/chat/messages/${id}`, { action: 'hide', reason: 'threat' }, adm.body.token)).status).toBe(200);
    expect((await w.req('POST', `/admin/chat/messages/${id}`, { action: 'hide', reason: 'threat' }, b.token)).status).toBe(401);
    const seen = await w.req('GET', `/chat/with/${a.publicId}`, undefined, b.token);
    expect(seen.body.messages.at(-1)).toMatchObject({ id, hidden: true, text: '' });
    const audit = w.one("SELECT * FROM audit_logs WHERE action = 'moderation.chat_message_hide'");
    expect(audit.details).not.toContain('terrible');
    expect(w.all("SELECT * FROM notifications WHERE user_id = ? AND kind = 'moderation'", a.userId)).toHaveLength(1);

    // retention: after 30 days the cron deletes messages, but not one under an open report
    w.advance(31 * 86400_000);
    const a2 = { ...a, token: (await w.login(1001)).token }; // sessions expire meanwhile
    const adm2 = await w.req('POST', '/auth/admin/dev', { telegramId: 999 });
    const fresh = await send(w, a2, b, 'A fresh message');
    expect(fresh.status, JSON.stringify(fresh.body)).toBe(201);
    const out = await runCron(w.env, w.clock.now);
    expect(out.chatPruned).toBe(2);
    expect(w.all('SELECT text FROM dm_messages ORDER BY id').map((m) => m.text)).toEqual(['You are a terrible player and I will find you', 'A fresh message']);
    // once the report is closed the message goes too; the report keeps its snapshot
    const rid = row.id;
    expect((await w.req('POST', `/admin/reports/${rid}/resolve`, { status: 'resolved' }, adm2.body.token)).status).toBe(200);
    await runCron(w.env, w.clock.now);
    expect(w.all('SELECT text FROM dm_messages').map((m) => m.text)).toEqual(['A fresh message']);
    expect(JSON.parse(w.one('SELECT snapshot FROM reports WHERE id = ?', rid).snapshot).text).toContain('terrible player');
    // empty old conversations are removed as well
    w.advance(31 * 86400_000);
    await runCron(w.env, w.clock.now);
    expect(w.one('SELECT COUNT(*) AS n FROM dm_threads').n).toBe(0);
  });

  it('stays within the D1 statement budget', async () => {
    const w = makeWorld();
    const a = await w.player(1001, 'Alice');
    const b = await w.player(1002, 'Bobby');
    await adult(w, a);
    await adult(w, b);
    for (let i = 0; i < 5; i++) {
      w.advance(1000);
      await send(w, a, b, `msg ${i}`);
      expect(w.lastQueries).toBeLessThanOrEqual(45);
      await send(w, b, a, `answer ${i}`);
    }
    for (const path of ['/chat/threads', `/chat/with/${a.publicId}`, '/me']) {
      const r = await w.req('GET', path, undefined, b.token);
      expect(r.status, path).toBe(200);
      expect(w.lastQueries, path).toBeLessThanOrEqual(45);
    }
    const id = w.one('SELECT MAX(id) AS id FROM dm_messages WHERE sender_id = ?', a.userId).id;
    expect((await w.req('POST', `/chat/messages/${id}/report`, { reason: 'other' }, b.token)).status).toBe(201);
    expect(w.maxQueries).toBeLessThanOrEqual(45);
  });
});
