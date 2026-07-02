/**
 * i18n bootstrap (clarification 2026-07-23: English-only UI in v1, built
 * i18n-ready — all user-facing strings live in JSON resources so additional
 * languages, Indonesian first, can be added without code changes).
 */
import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';

import en from './en.json';

export const defaultNS = 'translation';

export const resources = {
  en: { [defaultNS]: en },
} as const;

// eslint-disable-next-line import/no-named-as-default-member -- i18n.use() is the canonical i18next chain API
void i18n.use(initReactI18next).init({
  resources,
  lng: 'en',
  fallbackLng: 'en',
  defaultNS,
  interpolation: {
    // React already escapes rendered strings
    escapeValue: false,
  },
  returnNull: false,
});

export default i18n;
