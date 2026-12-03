import { en } from './en';
import { ru } from './ru';

export const SUPPORTED_LANGUAGES = ['en', 'ru'] as const;
export type Language = (typeof SUPPORTED_LANGUAGES)[number];
/** Languages planned next; the architecture (i18next + ICU-like plurals + RTL flag) supports them. */
export const PLANNED_LANGUAGES = ['uk', 'es', 'de', 'fr', 'pt', 'tr', 'pl', 'ar'] as const;
export const RTL_LANGUAGES = new Set(['ar', 'he', 'fa']);

export const resources = { en: { translation: en }, ru: { translation: ru } } as const;
export { en, ru };

export function detectLanguage(code: string | undefined | null): Language {
  const c = (code ?? '').toLowerCase();
  if (c.startsWith('ru') || c.startsWith('be') || c.startsWith('uk') || c.startsWith('kk')) return 'ru';
  return 'en';
}
