/**
 * Safety checks for player-written public text (organization profiles). Free text is visible to everyone, so it
 * must not carry links, contacts or abuse. This is an automatic first line; players can report text and moderators
 * can hide it (docs/MODERATION.md).
 */

export type TextIssue = 'link' | 'contact' | 'profanity' | 'spam';

/** Strips control characters, trims lines, collapses blank runs and caps the number of lines. */
export function normalizePublicText(s: string, maxLines = 12): string {
  const lines = s
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '')
    .split('\n')
    .map((l) => l.replace(/\s+/g, ' ').trim());
  const out: string[] = [];
  for (const l of lines) {
    if (!l && (out.length === 0 || out[out.length - 1] === '')) continue;
    out.push(l);
  }
  while (out.length && out[out.length - 1] === '') out.pop();
  return out.slice(0, maxLines).join('\n');
}

// Lookalike letters folded to Latin so "ѕсаm"-style tricks still match.
const FOLD: Record<string, string> = { а: 'a', е: 'e', о: 'o', р: 'p', с: 'c', у: 'y', х: 'x', к: 'k', м: 'm', т: 't', н: 'h', в: 'b', і: 'i', ѕ: 's', '0': 'o', '@': 'a', $: 's' };
const fold = (s: string) => s.toLowerCase().replace(/[аеорсухкмтнвіѕ0@$]/g, (ch) => FOLD[ch] ?? ch);

const LINK = /(https?:\/\/|www\.|t\.me\b|telegram\.(me|dog)|discord\.(gg|com)|wa\.me|vk\.com|\b[a-z0-9-]{2,}\s*(\.|\(dot\)|\[dot\])\s*(com|ru|net|org|io|me|gg|xyz|info|рф|su|ua|app|site|online|link)\b)/i;
const CONTACT = /(@[a-z0-9_]{4,}|[\w.+-]+@[\w-]+\.[a-z]{2,}|(\+?\d[\s\-()]*){9,})/i;
// Roots of common abuse words (ru/en). Matched on folded text so mixed alphabets do not slip through.
const ABUSE_RU = ['хуй', 'хуе', 'хуё', 'пизд', 'ебат', 'ебан', 'ёбан', 'еблан', 'бляд', 'блят', 'сука', 'суки', 'мудак', 'мудил', 'гандон', 'пидор', 'пидар', 'шлюх', 'залуп', 'дрочи'];
const ABUSE_EN = ['fuck', 'shit', 'cunt', 'bitch', 'nigger', 'nigga', 'faggot', 'whore', 'slut', 'retard'];
const ABUSE = [...ABUSE_RU.map(fold), ...ABUSE_EN];

/** First problem found in a public text, or null when it is fine. */
export function publicTextIssue(s: string): TextIssue | null {
  if (!s) return null;
  if (LINK.test(s)) return 'link';
  if (CONTACT.test(s)) return 'contact';
  const f = fold(s).replace(/[\s._\-*]+/g, '');
  if (ABUSE.some((w) => f.includes(w))) return 'profanity';
  // the same character 8+ times in a row, or mostly capitals in a long text
  if (/(.)\1{7,}/u.test(s)) return 'spam';
  const letters = s.replace(/[^A-Za-zА-Яа-яЁё]/g, '');
  if (letters.length > 24 && letters.replace(/[^A-ZА-ЯЁ]/g, '').length / letters.length > 0.7) return 'spam';
  return null;
}

// ======================= Private chat (stricter) =======================
// Private messages are seen by one person, which is exactly where grooming and scams start: the filter refuses
// anything that moves the conversation off the game (links, phone numbers, e-mails, @handles, messenger names),
// abuse (ru + en, including spaced-out or look-alike letters) and shouting / repeated spam (docs/SECURITY.md).

export const CHAT_MAX_LEN = 500;

/** Same clean-up as public text, at most 10 lines. */
export const normalizeChatText = (s: string) => normalizePublicText(s, 10);

const NOT_WORD_BEFORE = '(?<![\\p{L}\\p{N}_])';
const NOT_WORD_AFTER = '(?![\\p{L}\\p{N}_])';
const CHAT_LINK = new RegExp(
  `(https?:|www\\.|t\\.me|telegram\\.(me|dog)|discord\\.(gg|com)|wa\\.me|vk\\.(com|me)` +
    // "site.me" written together: any common top-level domain
    `|${NOT_WORD_BEFORE}[\\p{L}\\p{N}-]{2,}\\.(com|ru|net|org|io|me|gg|xyz|info|рф|su|ua|by|kz|app|site|online|link|ly|co|tv|cc|biz|pro|store|shop|top|club)${NOT_WORD_AFTER}` +
    // "site . com", "site dot com": only domains that are not also everyday words at the start of a sentence
    `|${NOT_WORD_BEFORE}[\\p{L}\\p{N}-]{2,}\\s*(\\.|\\(dot\\)|\\[dot\\]|\\sdot\\s|\\sточка\\s)\\s*(com|ru|рф|xyz|su|ua|kz|biz|ру|ком)${NOT_WORD_AFTER})`,
  'iu',
);
/** Strong link markers that survive "t . me / name"-style spacing. */
const CHAT_LINK_SPACED = /(https?:|www\.|t\.me\/|wa\.me|vk\.com|discord\.gg|telegram\.me)/i;
const CHAT_EMAIL = /[\p{L}\p{N}._%+-]+\s*(@|\(at\)|\[at\]|собака)\s*[\p{L}\p{N}-]+\s*(\.|\sdot\s)\s*[a-z]{2,}/iu;
const CHAT_HANDLE = /@\s?[a-z0-9_]{3,}/i;
/**
 * Phone numbers: nine or more digits in one run whatever separates them ("+7 (999) 123-45-67", "8 9 9 9 …"), or a
 * local "123-45-67". Prices like "1 000 000" (seven digits) stay allowed.
 */
const CHAT_PHONE = /(\+?\d[\s\-()./\\_*,]*){9,}|(?<!\d)\d{3}[\s-]\d{2}[\s-]\d{2}(?!\d)/;
const MESSENGERS_LATIN = ['telegram', 'telega', 'tg', 'tlg', 'whatsapp', 'whats app', 'viber', 'insta', 'instagram', 'discord', 'snapchat', 'skype', 'vk', 'vkontakte', 'facebook', 'fb', 'tiktok', 'wechat', 'kik', 'email', 'e-mail', 'gmail', 'phone number'];
const MESSENGERS_RU = ['телеграм\\p{L}*', 'телег[аеиуо]\\p{L}*', 'тг', 'тгк', 'тлг', 'ват?сап\\p{L}*', 'вотсап\\p{L}*', 'вацап\\p{L}*', 'вайбер\\p{L}*', 'инст[аы]\\p{L}*', 'дискорд\\p{L}*', 'скайп\\p{L}*', 'вк', 'вконтакт\\p{L}*', 'фейсбук\\p{L}*', 'тикток\\p{L}*', 'номер телефона', 'номер тел', 'мою почту', 'электронн\\p{L}* почт\\p{L}*'];
const CHAT_MESSENGER = new RegExp(`${NOT_WORD_BEFORE}(${[...MESSENGERS_LATIN.map((w) => w.replace(' ', '\\s*')), ...MESSENGERS_RU].join('|')})${NOT_WORD_AFTER}`, 'iu');
/** Long messenger names spelled out with spaces or dots ("t e l e g r a m"). */
const MESSENGERS_SPACED = ['telegram', 'whatsapp', 'instagram', 'discord', 'viber', 'snapchat', 'skype', 'vkontakte', 'телеграм', 'ватсап', 'вотсап', 'вацап', 'инстаграм', 'дискорд', 'вайбер', 'скайп', 'вконтакте'];
const ABUSE_CHAT_EXTRA = ['долбоеб', 'уебан', 'уебок', 'выебл', 'пидр', 'шалав', 'ебло', 'ебал', 'asshole', 'dickhead', 'pussy', 'wanker', 'twat', 'motherf'];
const ABUSE_CHAT = [...ABUSE, ...ABUSE_CHAT_EXTRA.map(fold)];
const squeeze = (s: string) => s.replace(/(\p{L})\1+/gu, '$1');
const ABUSE_CHAT_SQUEEZED = ABUSE_CHAT.map(squeeze);
/** Innocent words that contain an abuse root ("страхует", "колебаться", "хлебать", "скипидар"). */
const ABUSE_ALLOW = ['страху', 'колеба', 'хлеба', 'греба', 'скипидар'].map(fold);

/** Words of a message, plus words spelled out letter by letter ("t e l e g r a m" → "telegram"). */
function chatWords(text: string): string[] {
  const words = text
    .replace(/(?<=\p{L})[._\-*+'"`~|/\\]+(?=\p{L})/gu, '')
    .split(/[^\p{L}]+/u)
    .filter(Boolean);
  const out = [...words];
  let run = '';
  for (const w of [...words, '..']) {
    if (w.length === 1) run += w;
    else {
      if (run.length > 1) out.push(run);
      run = '';
    }
  }
  return out;
}

function abusive(word: string): boolean {
  const w = ABUSE_ALLOW.reduce((x, a) => x.split(a).join(' '), word);
  const sq = squeeze(w);
  return ABUSE_CHAT.some((a) => w.includes(a)) || ABUSE_CHAT_SQUEEZED.some((a) => sq.includes(a));
}

/** First problem found in a private chat message, or null when it may be sent. */
export function chatTextIssue(raw: string): TextIssue | null {
  if (!raw) return null;
  const s = raw.toLowerCase().replace(/ё/g, 'е');
  const collapsed = s.replace(/\s+/g, '');
  if (CHAT_LINK.test(s) || CHAT_LINK_SPACED.test(collapsed)) return 'link';
  if (CHAT_EMAIL.test(s) || CHAT_HANDLE.test(s) || CHAT_PHONE.test(s)) return 'contact';
  // messenger names: as written, with look-alike letters folded, and spelled out letter by letter
  if (CHAT_MESSENGER.test(s) || CHAT_MESSENGER.test(fold(s))) return 'contact';
  const spelled = chatWords(s);
  if (spelled.some((x) => MESSENGERS_SPACED.some((w) => x.includes(w) || fold(x).includes(fold(w))))) return 'contact';
  // abuse: look-alikes folded, punctuation inside a word dropped ("f.u.c.k", "fu*ck"), letters spelled one by one
  // joined ("с у к а"), stretched letters squeezed ("fuuuck"). Words are checked one by one so "push it" stays fine.
  if (chatWords(fold(s)).some(abusive)) return 'profanity';
  // spam: one character 8+ times, shouting (mostly capitals), or one word repeated over and over
  if (/(.)\1{7,}/u.test(raw)) return 'spam';
  const lettersRaw = raw.replace(/[^\p{L}]/gu, '');
  if (lettersRaw.length >= 12 && lettersRaw.replace(/[^\p{Lu}]/gu, '').length / lettersRaw.length > 0.7) return 'spam';
  const words = s.split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 1);
  if (words.length >= 4) {
    const freq = new Map<string, number>();
    for (const w of words) freq.set(w, (freq.get(w) ?? 0) + 1);
    const top = Math.max(...freq.values());
    if (top >= 4 && top / words.length > 0.5) return 'spam';
  }
  return null;
}
