import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { useSettingsStore } from '@/stores/settings';
import { useAppTheme } from '@/theme/provider';
import type { ThemeMode } from '@/theme/tokens';

const THEME_MODES: { mode: ThemeMode; labelKey: string }[] = [
  { mode: 'system', labelKey: 'settings.themeSystem' },
  { mode: 'light', labelKey: 'settings.themeLight' },
  { mode: 'dark', labelKey: 'settings.themeDark' },
];

const CURRENCIES = ['IDR', 'USD', 'EUR', 'SGD'];
const LOCALES = ['id-ID', 'en-US'];

export default function SettingsScreen() {
  const { tokens, mode, setMode } = useAppTheme();
  const { t } = useTranslation();
  const settings = useSettingsStore((state) => state.settings);
  const update = useSettingsStore((state) => state.update);

  return (
    <ScrollView
      style={{ backgroundColor: tokens.background }}
      contentContainerStyle={styles.content}>
      <Section title={t('settings.theme')} tokens={tokens}>
        <OptionRow
          tokens={tokens}
          options={THEME_MODES.map(({ mode: value, labelKey }) => ({ value, label: t(labelKey) }))}
          selected={mode}
          onSelect={(value) => setMode(value as ThemeMode)}
        />
      </Section>

      <Section title={t('settings.currency')} tokens={tokens}>
        <OptionRow
          tokens={tokens}
          options={CURRENCIES.map((value) => ({ value, label: value }))}
          selected={settings.currency}
          onSelect={(value) => void update('currency', value)}
        />
      </Section>

      <Section title={t('settings.locale')} tokens={tokens}>
        <OptionRow
          tokens={tokens}
          options={LOCALES.map((value) => ({ value, label: value }))}
          selected={settings.locale}
          onSelect={(value) => void update('locale', value)}
        />
      </Section>
    </ScrollView>
  );
}

type Tokens = ReturnType<typeof useAppTheme>['tokens'];

function Section({
  title,
  tokens,
  children,
}: {
  title: string;
  tokens: Tokens;
  children: React.ReactNode;
}) {
  return (
    <View style={[styles.section, { backgroundColor: tokens.surface }]}>
      <Text style={[styles.sectionTitle, { color: tokens.textSecondary }]}>{title}</Text>
      {children}
    </View>
  );
}

function OptionRow({
  tokens,
  options,
  selected,
  onSelect,
}: {
  tokens: Tokens;
  options: { value: string; label: string }[];
  selected: string;
  onSelect: (value: string) => void;
}) {
  return (
    <View style={styles.optionRow}>
      {options.map(({ value, label }) => {
        const active = value === selected;
        return (
          <TouchableOpacity
            key={value}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
            onPress={() => onSelect(value)}
            style={[
              styles.option,
              {
                backgroundColor: active ? tokens.accent : tokens.surfaceAlt,
              },
            ]}>
            <Text style={{ color: active ? tokens.onAccent : tokens.textPrimary, fontWeight: '500' }}>
              {label}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 16 },
  section: { borderRadius: 12, padding: 16, gap: 12 },
  sectionTitle: { fontSize: 13, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.5 },
  optionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  option: { paddingVertical: 8, paddingHorizontal: 16, borderRadius: 20 },
});
