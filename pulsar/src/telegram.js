import { botToken, mdToTelegramHtml, splitText, logError } from './util.js';

export class TgError extends Error {
  constructor(method, data) {
    super(`Telegram ${method}: ${data && data.description}`);
    this.data = data;
  }
}

export async function tg(env, method, params = {}, token) {
  const t = token || (await botToken(env));
  if (!t) throw new Error('BOT_TOKEN не настроен');
  const res = await fetch(`https://api.telegram.org/bot${t}/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = await res.json().catch(() => ({ ok: false, description: `HTTP ${res.status}` }));
  if (!data.ok) throw new TgError(method, data);
  return data.result;
}

export async function tgForm(env, method, form) {
  const t = await botToken(env);
  const res = await fetch(`https://api.telegram.org/bot${t}/${method}`, { method: 'POST', body: form });
  const data = await res.json().catch(() => ({ ok: false, description: `HTTP ${res.status}` }));
  if (!data.ok) throw new TgError(method, data);
  return data.result;
}

// Отправка ответа модели: Markdown → HTML, разбиение на части, запасной вариант plain text.
export async function sendRich(env, chatId, text, extra = {}) {
  const chunks = splitText(text || '…');
  let last;
  for (let i = 0; i < chunks.length; i++) {
    const isLast = i === chunks.length - 1;
    const params = { chat_id: chatId, ...(isLast ? extra : {}) };
    try {
      last = await tg(env, 'sendMessage', {
        ...params,
        text: mdToTelegramHtml(chunks[i]),
        parse_mode: 'HTML',
        link_preview_options: { is_disabled: true },
      });
    } catch (e) {
      last = await tg(env, 'sendMessage', { ...params, text: chunks[i] });
    }
  }
  return last;
}

export async function send(env, chatId, text, extra = {}) {
  return tg(env, 'sendMessage', {
    chat_id: chatId,
    text,
    parse_mode: 'HTML',
    link_preview_options: { is_disabled: true },
    ...extra,
  });
}

export async function safeSend(env, chatId, text, extra = {}) {
  try {
    return await send(env, chatId, text, extra);
  } catch (e) {
    await logError(env, 'safeSend', e);
    return null;
  }
}

export async function sendPhotoBytes(env, chatId, bytes, caption, extra = {}) {
  const form = new FormData();
  form.append('chat_id', String(chatId));
  if (caption) form.append('caption', caption.slice(0, 1000));
  for (const [k, v] of Object.entries(extra)) form.append(k, typeof v === 'string' ? v : JSON.stringify(v));
  form.append('photo', new Blob([bytes], { type: 'image/jpeg' }), 'pulsar.jpg');
  return tgForm(env, 'sendPhoto', form);
}

export async function sendDocumentText(env, chatId, filename, content, caption) {
  const form = new FormData();
  form.append('chat_id', String(chatId));
  if (caption) form.append('caption', caption);
  form.append('document', new Blob([content], { type: 'application/json' }), filename);
  return tgForm(env, 'sendDocument', form);
}

export async function downloadFile(env, fileId) {
  const f = await tg(env, 'getFile', { file_id: fileId });
  const t = await botToken(env);
  const res = await fetch(`https://api.telegram.org/file/bot${t}/${f.file_path}`);
  if (!res.ok) throw new Error(`download ${res.status}`);
  return new Uint8Array(await res.arrayBuffer());
}
