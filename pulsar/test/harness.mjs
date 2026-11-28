// Тестовое окружение: D1 поверх node:sqlite, моки Telegram API и Workers AI.
import { DatabaseSync } from 'node:sqlite';
import worker from '../src/index.js';
import { applySchema } from '../src/setup.js';
import { resetCaches, setSetting, setSecret } from '../src/util.js';
import { signInitData, webhookSecret } from '../src/auth.js';

export const TOKEN = '123456789:AAFakeTokenForTestsOnly_abcdefghijklmn';
export const ORIGIN = 'https://pulsar.test';

class Stmt {
  constructor(db, sql, args = []) {
    this.db = db;
    this.sql = sql;
    this.args = args;
  }
  bind(...args) {
    for (const a of args) if (a === undefined) throw new Error('D1_TYPE_ERROR: undefined bind in ' + this.sql);
    return new Stmt(this.db, this.sql, args);
  }
  async first() {
    return this.db.prepare(this.sql).get(...this.args) ?? null;
  }
  async all() {
    return { results: this.db.prepare(this.sql).all(...this.args) };
  }
  async run() {
    return this.runSync();
  }
  runSync() {
    const r = this.db.prepare(this.sql).run(...this.args);
    return { meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } };
  }
}

class D1 {
  constructor() {
    this.db = new DatabaseSync(':memory:');
  }
  prepare(sql) {
    return new Stmt(this.db, sql);
  }
  async batch(stmts) {
    return stmts.map((s) => s.runSync());
  }
}

export function makeAI() {
  const ai = {
    calls: [],
    fail: false,
    llmReply: 'Тестовый ответ **нейросети**',
    async run(model, input) {
      ai.calls.push({ model, input });
      if (ai.fail) throw new Error('AI down');
      if (model.includes('flux')) return { image: Buffer.from('fakejpeg').toString('base64') };
      if (model.includes('whisper')) return { text: 'привет это голосовое' };
      const sys = input.messages?.[0]?.content || '';
      if (sys.includes('копирайтер Telegram-ботов')) {
        if (ai.orderFail) throw new Error('order gen down');
        return { response: 'JSON: ' + JSON.stringify({ welcome: 'Здравствуйте! Это бот студии «Ноготок» 💅', about: 'Студия маникюра в Казани.', service_desc: { 'Маникюр с покрытием': 'Снятие, обработка, покрытие' }, faq: [{ q: 'Сколько длится маникюр?', a: 'Около 2 часов' }, { q: 'Где вы?', a: 'ул. Баумана, 1' }], request_intro: 'Оставьте заявку — подберём время', bot_description: 'Запись в студию маникюра' }), usage: { prompt_tokens: 900, completion_tokens: 500 } };
      }
      if (sys.includes('image generator')) {
        const u = input.messages[1].content;
        return { response: /обнаж|nude/i.test(u) ? 'BLOCKED' : 'a cozy cyberpunk cafe, neon, rain', usage: { prompt_tokens: 80, completion_tokens: 20 } };
      }
      return { response: '<think>hmm</think>' + ai.llmReply, usage: { prompt_tokens: 500, completion_tokens: 300 } };
    },
  };
  return ai;
}

export async function makeEnv({ admin = null } = {}) {
  resetCaches();
  const env = { DB: new D1(), AI: makeAI(), SETUP_KEY: 'setupkey123' };
  await applySchema(env);
  await setSecret(env, 'bot_token', TOKEN);
  await setSetting(env, 'bot_username', 'PulsarTestBot');
  await setSetting(env, 'app_url', ORIGIN);
  await setSetting(env, 'rate', { min_interval_ms: 0, per_minute: 1000 });
  if (admin) await setSetting(env, 'admins', [admin]);
  return env;
}

// ---- Telegram mock ----
export const tgCalls = [];
let msgId = 100;
const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init = {}) => {
  const url = typeof input === 'string' ? input : input.url;
  if (url.startsWith('https://api.telegram.org/file/')) return new Response(new Uint8Array([1, 2, 3, 4]));
  if (url.startsWith('https://api.telegram.org/bot')) {
    const method = url.split('/').pop();
    const usedToken = url.split('/bot')[1].split('/')[0];
    let params = {};
    if (init.body instanceof FormData) params = Object.fromEntries([...init.body.entries()].map(([k, v]) => [k, typeof v === 'string' ? v : '[file]']));
    else if (init.body) params = JSON.parse(init.body);
    tgCalls.push({ method, params, token: usedToken });
    if (method === 'sendMessage' && /<b>[^<]*$/.test(params.text || '') && params.parse_mode) {
      return Response.json({ ok: false, description: "Bad Request: can't parse entities" });
    }
    const results = {
      getMe: usedToken === TOKEN ? { id: 1, is_bot: true, username: 'PulsarTestBot' } : { id: 2, is_bot: true, username: 'NogotokKznBot' },
      sendMessage: { message_id: ++msgId, chat: { id: Number(params.chat_id) || params.chat_id } },
      sendPhoto: { message_id: ++msgId, chat: { id: Number(params.chat_id) } },
      sendDocument: { message_id: ++msgId, chat: { id: Number(params.chat_id) } },
      createInvoiceLink: 'https://t.me/$testinvoice',
      getFile: { file_path: 'voice/file_1.oga' },
    };
    return Response.json({ ok: true, result: method in results ? results[method] : true });
  }
  return realFetch(input, init);
};

export function lastSent(chatId) {
  for (let i = tgCalls.length - 1; i >= 0; i--) {
    const c = tgCalls[i];
    if ((c.method === 'sendMessage' || c.method === 'sendPhoto') && String(c.params.chat_id) === String(chatId)) return c;
  }
  return null;
}
export const callsOf = (method) => tgCalls.filter((c) => c.method === method);

let updateId = 1;
export async function sendUpdate(env, update, secret) {
  const req = new Request(ORIGIN + '/tg/webhook', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-telegram-bot-api-secret-token': secret ?? (await webhookSecret(TOKEN)) },
    body: JSON.stringify({ update_id: updateId++, ...update }),
  });
  return worker.fetch(req, env, undefined);
}

export function userFrom(id, extra = {}) {
  return { id, is_bot: false, first_name: 'User' + id, username: 'user' + id, language_code: 'ru', ...extra };
}

export async function text(env, uid, t) {
  return sendUpdate(env, { message: { message_id: 1, from: userFrom(uid), chat: { id: uid, type: 'private' }, date: 0, text: t } });
}

export async function initData(uid) {
  return signInitData(
    { auth_date: String(Math.floor(Date.now() / 1000)), query_id: 'q1', user: JSON.stringify(userFrom(uid)) },
    TOKEN
  );
}

export async function api(env, uid, path, body, { method, auth } = {}) {
  const headers = { 'content-type': 'application/json', authorization: auth ?? 'tma ' + (await initData(uid)) };
  const req = new Request(ORIGIN + '/api/' + path, {
    method: method || (body ? 'POST' : 'GET'),
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const res = await worker.fetch(req, env, undefined);
  return { status: res.status, data: await res.json() };
}

export { worker };
