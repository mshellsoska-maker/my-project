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
