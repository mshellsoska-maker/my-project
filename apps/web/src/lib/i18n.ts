import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import { RTL_LANGUAGES, detectLanguage, resources } from '@parallel/localization';
import { telegramLanguage } from './telegram';

void i18n.use(initReactI18next).init({
  resources,
  lng: detectLanguage(localStorage.getItem('parallel.lang') ?? telegramLanguage() ?? navigator.language),
  fallbackLng: 'en',
  interpolation: { escapeValue: false },
  returnNull: false,
});

export function setLanguage(l: string) {
  localStorage.setItem('parallel.lang', l);
  void i18n.changeLanguage(l);
  document.documentElement.lang = l;
  document.documentElement.dir = RTL_LANGUAGES.has(l) ? 'rtl' : 'ltr';
}

export default i18n;
