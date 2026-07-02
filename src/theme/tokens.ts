/**
 * VaultNote pastel theme tokens (FR-023/FR-024).
 *
 * Values are the WCAG-AA-validated palette from
 * specs/001-offline-ai-notes/research-inputs.md §5 (Color Hunt pastel
 * candidates, verified 2026-07-23). Every text/background pairing listed
 * there meets AA; tests/unit/theme-contrast.test.ts re-asserts this (T061).
 *
 * Semantics:
 * - `accent`      primary accent FILL (buttons, highlights, active tab)
 * - `onAccent`    text/icon color on top of `accent` fills
 * - `accentText`  accent-toned text placed directly on `background`/`surface`
 * - category `fill` is the chip/badge fill; category `text` is readable on
 *   `background` (light: darkened variants; dark: the pastel itself)
 */

export type ThemeMode = 'system' | 'light' | 'dark';
export type ResolvedTheme = 'light' | 'dark';

export type PastelKey = 'rose' | 'blue' | 'mint' | 'peach';

export interface CategoryColor {
  fill: string;
  text: string;
}

export interface ThemeTokens {
  background: string;
  surface: string;
  surfaceAlt: string;
  textPrimary: string;
  textSecondary: string;
  accent: string;
  onAccent: string;
  accentText: string;
  categoryColors: Record<PastelKey, CategoryColor>;
}

export const lightTokens: ThemeTokens = {
  background: '#FCF8F8',
  surface: '#FFFFFF',
  surfaceAlt: '#FBEFEF',
  textPrimary: '#3A3444', // 11.35:1 on background
  textSecondary: '#6B6577', // 5.31:1 on background
  accent: '#9B8EC7',
  onAccent: '#FFFFFF', // pair with accentText-strength fills for small text
  accentText: '#6F5DAE', // 5.17:1 on background; white on it 5.45:1
  categoryColors: {
    rose: { fill: '#F5AFAF', text: '#B04F4F' }, // text 4.89:1
    blue: { fill: '#8CC0EB', text: '#33719F' }, // text 4.98:1
    mint: { fill: '#A8D8B9', text: '#3F7A50' }, // text 4.85:1
    peach: { fill: '#FFD6A6', text: '#8F5E12' }, // text 5.27:1
  },
};

export const darkTokens: ThemeTokens = {
  background: '#1C1B22',
  surface: '#262430',
  surfaceAlt: '#2F2C3A',
  textPrimary: '#ECEAF2', // 14.33:1 on background
  textSecondary: '#A9A5B8', // 7.13:1 on background
  accent: '#B7A9E3', // 7.97:1 on background
  onAccent: '#1C1B22', // 7.97:1 on accent
  accentText: '#B7A9E3',
  categoryColors: {
    // In dark mode the pastels themselves are AA on background (8.8–12.6:1)
    rose: { fill: '#F5AFAF', text: '#F5AFAF' },
    blue: { fill: '#8CC0EB', text: '#8CC0EB' },
    mint: { fill: '#A8D8B9', text: '#A8D8B9' },
    peach: { fill: '#FFD6A6', text: '#FFD6A6' },
  },
};

export const themes: Record<ResolvedTheme, ThemeTokens> = {
  light: lightTokens,
  dark: darkTokens,
};
