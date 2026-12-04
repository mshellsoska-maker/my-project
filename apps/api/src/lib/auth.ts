/** Telegram Mini App initData validation and stateless signed session tokens (WebCrypto). */

const enc = new TextEncoder();

async function hmacKey(raw: ArrayBuffer | Uint8Array): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', raw as BufferSource, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
}

async function hmac(key: ArrayBuffer | Uint8Array, data: string): Promise<ArrayBuffer> {
  return crypto.subtle.sign('HMAC', await hmacKey(key), enc.encode(data));
}

export function toHex(buf: ArrayBuffer): string {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function b64url(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

/** Constant-time string comparison. */
export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

export interface TelegramUser {
  id: number;
  first_name?: string;
  last_name?: string;
  username?: string;
  language_code?: string;
  is_premium?: boolean;
}

export interface InitDataResult {
  user: TelegramUser;
  authDate: number;
  startParam: string | null;
}

/**
 * Validates `initData` per Telegram docs: secret = HMAC_SHA256("WebAppData", botToken),
 * hash = HMAC_SHA256(secret, data_check_string). Never trust initDataUnsafe on the client.
 */
export async function validateInitData(initData: string, botToken: string, nowMs: number, maxAgeSec = 86_400): Promise<InitDataResult | null> {
  if (!initData || initData.length > 8192) return null;
  const params = new URLSearchParams(initData);
  const hash = params.get('hash');
  if (!hash || !/^[0-9a-f]{64}$/.test(hash)) return null;
  const entries = [...params.entries()].filter(([k]) => k !== 'hash').sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const secret = await hmac(enc.encode('WebAppData'), botToken);
  const check = async (list: [string, string][]) => toHex(await hmac(secret, list.map(([k, v]) => `${k}=${v}`).join('\n')));
  let ok = safeEqual(await check(entries), hash);
  // Newer clients add a `signature` field (Ed25519, for third parties); accept either form.
  if (!ok && params.has('signature')) ok = safeEqual(await check(entries.filter(([k]) => k !== 'signature')), hash);
  if (!ok) return null;
  const authDate = Number(params.get('auth_date'));
  if (!Number.isFinite(authDate) || authDate * 1000 > nowMs + 60_000 || nowMs - authDate * 1000 > maxAgeSec * 1000) return null;
  let user: TelegramUser;
  try {
    user = JSON.parse(params.get('user') ?? 'null') as TelegramUser;
  } catch {
    return null;
  }
  if (!user || typeof user.id !== 'number') return null;
  return { user, authDate, startParam: params.get('start_param') };
}

/** Builds a signed initData string (tests / local tooling only). */
export async function signInitData(fields: Record<string, string>, botToken: string): Promise<string> {
  const entries = Object.entries(fields).sort(([a], [b]) => (a < b ? -1 : 1));
  const secret = await hmac(enc.encode('WebAppData'), botToken);
  const hash = toHex(await hmac(secret, entries.map(([k, v]) => `${k}=${v}`).join('\n')));
  const p = new URLSearchParams(fields);
  p.set('hash', hash);
  return p.toString();
}

export const SESSION_TTL_MS = 7 * 24 * 3600 * 1000;

/** Token: v1.<userId>.<epoch>.<expMs>.<sig> — stateless; revoked by bumping users.session_epoch. */
export async function signSession(secret: string, userId: number, epoch: number, expMs: number, kind = 'u'): Promise<string> {
  const body = `v1.${kind}.${userId}.${epoch}.${expMs}`;
  const sig = b64url(await hmac(enc.encode(secret), body));
  return `${body}.${sig}`;
}

export async function verifySession(secret: string, token: string, nowMs: number): Promise<{ userId: number; epoch: number; kind: string } | null> {
  const parts = token.split('.');
  if (parts.length !== 6 || parts[0] !== 'v1') return null;
  const [, kind, uid, epoch, exp, sig] = parts as [string, string, string, string, string, string];
  const body = `v1.${kind}.${uid}.${epoch}.${exp}`;
  const expect = b64url(await hmac(enc.encode(secret), body));
  if (!safeEqual(expect, sig)) return null;
  if (Number(exp) < nowMs) return null;
  return { userId: Number(uid), epoch: Number(epoch), kind };
}

export async function sha256Hex(s: string): Promise<string> {
  return toHex(await crypto.subtle.digest('SHA-256', enc.encode(s)));
}

export function randomToken(bytes = 24): string {
  const a = new Uint8Array(bytes);
  crypto.getRandomValues(a);
  return b64url(a);
}

export function randomInt32(): number {
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return a[0]! >>> 1;
}

const PUBLIC_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
/** Public game ID (no Telegram id leakage), e.g. "K7M2QX9A". */
export function publicId(len = 8): string {
  const a = new Uint8Array(len);
  crypto.getRandomValues(a);
  return [...a].map((b) => PUBLIC_ALPHABET[b % PUBLIC_ALPHABET.length]).join('');
}
