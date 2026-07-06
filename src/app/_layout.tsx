import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import '@/i18n';

import { initAi } from '@/ai/orchestrator';
import { getDb } from '@/db';
import { useSettingsStore } from '@/stores/settings';
import { ThemeProvider, useAppTheme } from '@/theme/provider';
import { useVaultReconciler } from '@/vault/use-reconciler';

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const hydrated = useSettingsStore((state) => state.hydrated);
  const settings = useSettingsStore((state) => state.settings);
  const [bootError, setBootError] = useState<Error | null>(null);

  useEffect(() => {
    async function bootstrap() {
      try {
        initAi();
        await getDb(); // opens + migrates
        await useSettingsStore.getState().hydrate();
      } catch (error) {
        setBootError(error instanceof Error ? error : new Error(String(error)));
      } finally {
        SplashScreen.hideAsync();
      }
    }
    void bootstrap();
  }, []);

  if (bootError) {
    // Deliberately minimal: boot failures are unrecoverable programming or
    // storage errors; surface the message rather than a dead splash screen.
    throw bootError;
  }

  if (!hydrated) {
    return null; // splash screen still visible
  }

  return (
    <ThemeProvider
      initialMode={settings.themeMode}
      onModeChange={(mode) => void useSettingsStore.getState().update('themeMode', mode)}>
      <RootStack />
    </ThemeProvider>
  );
}

function RootStack() {
  const { tokens } = useAppTheme();
  const { t } = useTranslation();
  // Launch + foreground vault↔db reconciliation (FR-003); mounted only after
  // bootstrap completes, so the DB is guaranteed ready.
  useVaultReconciler();

  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: tokens.surface },
        headerTintColor: tokens.textPrimary,
        contentStyle: { backgroundColor: tokens.background },
      }}>
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      <Stack.Screen name="note/[id]" options={{ title: '' }} />
      <Stack.Screen
        name="review/transcript"
        options={{ title: t('review.transcriptTitle'), gestureEnabled: false }}
      />
      <Stack.Screen
        name="review/expense"
        options={{ title: t('review.expenseTitle'), gestureEnabled: false }}
      />
      <Stack.Screen name="settings/index" options={{ title: t('settings.title') }} />
    </Stack>
  );
}
