import { DEFAULTS } from './config.js';

export const now = () => Math.floor(Date.now() / 1000);
export const today = (t = Date.now()) => new Date(t).toISOString().slice(0, 10);
export const monthStart = () => {
  const d = new Date();
  return Math.floor(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) / 1000);
};

// ---------- D1 helpers ----------
export const one = (env, sql, ...args) => env.DB.prepare(sql).bind(...args).first();
export const all = async (env, sql, ...args) => (await env.DB.prepare(sql).bind(...args).all()).results || [];
export const run = (env, sql, ...args) => env.DB.prepare(sql).bind(...args).run();
export const changes = (r) => (r && r.meta ? r.meta.changes : 0);

// ---------- Settings ----------
let cache = null;
let cacheAt = 0;

function isObj(v) {
  return v && typeof v === 'object' && !Array.isArray(v);
}
export function deepMerge(base, over) {
  if (!isObj(base) || !isObj(over)) return over === undefined ? base : over;
  const out = { ...base };
  for (const k of Object.keys(over)) out[k] = deepMerge(base[k], over[k]);
  return out;
}

export async function getSettings(env, fresh = false) {
  if (!fresh && cache && Date.now() - cacheAt < 15000) return cache;
  let rows = [];
  try {
    rows = await all(env, 'SELECT key, value FROM settings');
  } catch (e) {
    rows = [];
  }
  let s = structuredClone(DEFAULTS);
  for (const r of rows) {
    try {
      s = deepMerge(s, { [r.key]: JSON.parse(r.value) });
    } catch {}
  }
  cache = s;
  cacheAt = Date.now();
  return s;
}

export async function setSetting(env, key, value) {
  await run(
    env,
    'INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    key,
    JSON.stringify(value)
  );
  cache = null;
}

export async function getSecret(env, key) {
  const r = await one(env, 'SELECT value FROM secrets WHERE key = ?', key);
  return r ? r.value : null;
}
export async function setSecret(env, key, value) {
  await run(
    env,
    'INSERT INTO secrets(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    key,
    value
  );
  tokenCache = null;
}

let tokenCache = null;
export async function botToken(env) {
  if (env.BOT_TOKEN) return env.BOT_TOKEN;
  if (tokenCache) return tokenCache;
  tokenCache = await getSecret(env, 'bot_token');
  return tokenCache;
}

export function resetCaches() {
  cache = null;
  tokenCache = null;
}

// ---------- misc ----------
export function randomToken(bytes = 16) {
  const a = new Uint8Array(bytes);
  crypto.getRandomValues(a);
  return [...a].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function escapeHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export async function logError(env, place, err) {
  const msg = String(err && err.stack ? err.stack : err).slice(0, 1500);
  console.error(place, msg);
  try {
    await run(env, 'INSERT INTO errors(place, message, created_at) VALUES(?, ?, ?)', place, msg, now());
  } catch {}
}

export function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers },
  });
}

export function isAdmin(s, userId) {
  return Array.isArray(s.admins) && s.admins.map(Number).includes(Number(userId));
}

export function bytesToBase64(bytes) {
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

export function base64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

// Безопасное преобразование Markdown-ответа модели в HTML для Telegram.
export function mdToTelegramHtml(md) {
  const parts = String(md).split(/```/);
  let out = '';
  parts.forEach((part, i) => {
    if (i % 2 === 1) {
      const nl = part.indexOf('\n');
      const lang = nl > -1 ? part.slice(0, nl).trim() : '';
      const code = nl > -1 && /^[\w+#.-]*$/.test(lang) ? part.slice(nl + 1) : part;
      out += `<pre>${escapeHtml(code.replace(/\n$/, ''))}</pre>`;
    } else {
      let t = escapeHtml(part);
      t = t.replace(/`([^`\n]+)`/g, '<code>$1</code>');
      t = t.replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>');
      t = t.replace(/__([^_\n]+)__/g, '<b>$1</b>');
      t = t.replace(/^#{1,6}\s+(.+)$/gm, '<b>$1</b>');
      t = t.replace(/^\s*[-*]\s+/gm, '• ');
      out += t;
    }
  });
  return out;
}

export function splitText(text, max = 3800) {
  const chunks = [];
  let rest = String(text);
  while (rest.length > max) {
    let cut = rest.lastIndexOf('\n\n', max);
    if (cut < max * 0.5) cut = rest.lastIndexOf('\n', max);
    if (cut < max * 0.5) cut = rest.lastIndexOf(' ', max);
    if (cut < max * 0.5) cut = max;
    chunks.push(rest.slice(0, cut));
    rest = rest.slice(cut).replace(/^\s+/, '');
  }
  if (rest) chunks.push(rest);
  return chunks;
}

export function fmtDate(ts) {
  if (!ts) return '—';
  const d = new Date(ts * 1000);
  return d.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Europe/Moscow' });
}
