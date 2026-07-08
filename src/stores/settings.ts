/**
 * App settings store — hydrated from / persisted to the SQLite `settings`
 * table (FR-014, FR-023). Defaults mirror migration 001's seed values.
 */
import { create } from 'zustand';

import { getDb } from '@/db';
import type { AppSettings } from '@/types';

const DEFAULTS: AppSettings = {
  currency: 'IDR',
  locale: 'id-ID',
  themeMode: 'system',
  sttLanguage: 'id',
};

interface SettingsState {
  settings: AppSettings;
  hydrated: boolean;
  hydrate: () => Promise<void>;
  update: <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => Promise<void>;
}

export const useSettingsStore = create<SettingsState>((set, get) => ({
  settings: DEFAULTS,
  hydrated: false,

  async hydrate() {
    const db = await getDb();
    const result = await db.execute('SELECT key, value FROM settings');
    const stored: Partial<Record<string, string>> = {};
    for (const row of result.rows ?? []) {
      stored[String(row.key)] = String(row.value);
    }
    set({
      settings: {
        currency: stored.currency ?? DEFAULTS.currency,
        locale: stored.locale ?? DEFAULTS.locale,
        themeMode: isThemeMode(stored.themeMode) ? stored.themeMode : DEFAULTS.themeMode,
        sttLanguage: stored.sttLanguage === 'en' ? 'en' : DEFAULTS.sttLanguage,
      },
      hydrated: true,
    });
  },

  async update(key, value) {
    set({ settings: { ...get().settings, [key]: value } });
    const db = await getDb();
    await db.execute('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', [
      key,
      String(value),
    ]);
  },
}));

function isThemeMode(value: string | undefined): value is AppSettings['themeMode'] {
  return value === 'system' || value === 'light' || value === 'dark';
}
