import { Ionicons } from '@expo/vector-icons';
import { Link, Tabs } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Pressable, type ColorValue } from 'react-native';

import { useAppTheme } from '@/theme/provider';

type IoniconName = keyof typeof Ionicons.glyphMap;

function tabIcon(name: IoniconName) {
  return function TabIcon({ color, size }: { color: ColorValue; size: number }) {
    return <Ionicons name={name} color={color} size={size} />;
  };
}

export default function TabsLayout() {
  const { tokens } = useAppTheme();
  const { t } = useTranslation();

  return (
    <Tabs
      screenOptions={{
        headerStyle: { backgroundColor: tokens.surface },
        headerTintColor: tokens.textPrimary,
        tabBarStyle: { backgroundColor: tokens.surface },
        tabBarActiveTintColor: tokens.accentText,
        tabBarInactiveTintColor: tokens.textSecondary,
        sceneStyle: { backgroundColor: tokens.background },
        headerRight: () => (
          <Link href="/settings" asChild>
            <Pressable hitSlop={8} style={{ paddingHorizontal: 16 }}>
              <Ionicons name="settings-outline" size={22} color={tokens.textSecondary} />
            </Pressable>
          </Link>
        ),
      }}>
      <Tabs.Screen
        name="index"
        options={{ title: t('tabs.notes'), tabBarIcon: tabIcon('document-text-outline') }}
      />
      <Tabs.Screen
        name="capture"
        options={{ title: t('tabs.capture'), tabBarIcon: tabIcon('mic-outline') }}
      />
      <Tabs.Screen
        name="expenses"
        options={{ title: t('tabs.expenses'), tabBarIcon: tabIcon('wallet-outline') }}
      />
      <Tabs.Screen
        name="search"
        options={{ title: t('tabs.search'), tabBarIcon: tabIcon('search-outline') }}
      />
    </Tabs>
  );
}
