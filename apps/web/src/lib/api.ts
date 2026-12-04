/** REST client for /api/v1. Server time is authoritative: we track the clock offset from X-Server-Time. */
const BASE = (import.meta.env.VITE_API_BASE as string | undefined) ?? '/api/v1';
const TOKEN_KEY = 'parallel.session';

let token: string | null = sessionStorage.getItem(TOKEN_KEY);
let offset = 0;

export const setToken = (t: string | null) => {
  token = t;
  if (t) sessionStorage.setItem(TOKEN_KEY, t);
  else sessionStorage.removeItem(TOKEN_KEY);
};
export const hasToken = () => !!token;
/** Current server time estimate (ms). */
export const serverNow = () => Date.now() + offset;

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

const newKey = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);

export async function api<T = unknown>(method: string, path: string, body?: unknown, opts: { idempotent?: boolean; etag?: string } = {}): Promise<T> {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (token) headers.authorization = `Bearer ${token}`;
  if (opts.idempotent) headers['idempotency-key'] = newKey();
  if (opts.etag) headers['if-none-match'] = opts.etag;
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new ApiError(0, 'network', 'No connection');
  }
  const st = res.headers.get('x-server-time');
  if (st) offset = Number(st) - Date.now();
  if (res.status === 304) return null as T;
  const data = (await res.json().catch(() => null)) as { error?: { code: string; message: string; details?: unknown } } | null;
  if (!res.ok) {
    if (res.status === 401 && token) setToken(null);
    throw new ApiError(res.status, data?.error?.code ?? 'error', data?.error?.message ?? res.statusText, data?.error?.details);
  }
  return data as T;
}

export const get = <T>(p: string) => api<T>('GET', p);
export const post = <T>(p: string, b: unknown = {}, idempotent = false) => api<T>('POST', p, b, { idempotent });
export const put = <T>(p: string, b: unknown) => api<T>('PUT', p, b);
export const del = <T>(p: string) => api<T>('DELETE', p);
