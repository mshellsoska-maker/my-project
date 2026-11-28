// Проверка подлинности данных Telegram Mini App (initData) по официальному алгоритму:
// secret_key = HMAC_SHA256(key="WebAppData", message=bot_token)
// hash = hex(HMAC_SHA256(key=secret_key, message=data_check_string))

const enc = new TextEncoder();

async function hmac(keyBytes, data) {
  const key = await crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(data)));
}

const hex = (b) => [...b].map((x) => x.toString(16).padStart(2, '0')).join('');

function safeEqual(a, b) {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

export async function signInitData(fields, botToken) {
  // Используется в тестах: формирует корректный initData.
  const entries = Object.entries(fields).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const dcs = entries.map(([k, v]) => `${k}=${v}`).join('\n');
  const secret = await hmac(enc.encode('WebAppData'), botToken);
  const hash = hex(await hmac(secret, dcs));
  const p = new URLSearchParams(fields);
  p.set('hash', hash);
  return p.toString();
}

export async function validateInitData(initData, botToken, maxAgeSec = 86400) {
  if (!initData || !botToken) return null;
  const params = new URLSearchParams(initData);
  const hash = params.get('hash');
  if (!hash) return null;
  params.delete('hash');
  const dcs = [...params.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join('\n');
  const secret = await hmac(enc.encode('WebAppData'), botToken);
  const calc = hex(await hmac(secret, dcs));
  if (!safeEqual(calc, hash)) return null;
  const authDate = Number(params.get('auth_date') || 0);
  if (!authDate || Date.now() / 1000 - authDate > maxAgeSec) return null;
  try {
    const user = JSON.parse(params.get('user') || 'null');
    if (!user || !user.id) return null;
    return { user, startParam: params.get('start_param') || '' };
  } catch {
    return null;
  }
}

export async function webhookSecret(botToken) {
  // Детерминированный секрет вебхука, производный от токена (не хранится отдельно).
  const d = await crypto.subtle.digest('SHA-256', enc.encode('pulsar-webhook:' + botToken));
  return hex(new Uint8Array(d)).slice(0, 48);
}
