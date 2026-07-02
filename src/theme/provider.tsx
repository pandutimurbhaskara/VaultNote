import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { useColorScheme } from 'react-native';

import { themes, type ResolvedTheme, type ThemeMode, type ThemeTokens } from './tokens';

interface ThemeContextValue {
  /** User preference: follows the OS by default (FR-023). */
  mode: ThemeMode;
  /** The concrete theme after resolving 'system' against the OS scheme. */
  resolved: ResolvedTheme;
  tokens: ThemeTokens;
  setMode: (mode: ThemeMode) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

interface ThemeProviderProps {
  children: ReactNode;
  /** Initial preference, e.g. loaded from the settings table at startup. */
  initialMode?: ThemeMode;
  /** Persistence hook; the settings service wires this up (T019). */
  onModeChange?: (mode: ThemeMode) => void;
}

export function ThemeProvider({ children, initialMode = 'system', onModeChange }: ThemeProviderProps) {
  const systemScheme = useColorScheme();
  const [mode, setModeState] = useState<ThemeMode>(initialMode);

  const setMode = useCallback(
    (next: ThemeMode) => {
      setModeState(next);
      onModeChange?.(next);
    },
    [onModeChange]
  );

  const resolved: ResolvedTheme = mode === 'system' ? (systemScheme === 'dark' ? 'dark' : 'light') : mode;

  const value = useMemo<ThemeContextValue>(
    () => ({ mode, resolved, tokens: themes[resolved], setMode }),
    [mode, resolved, setMode]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useAppTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useAppTheme must be used within a ThemeProvider');
  }
  return ctx;
}
