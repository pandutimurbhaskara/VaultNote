import { StyleSheet, Text, View } from 'react-native';

import { useAppTheme } from '@/theme/provider';

/** Temporary stand-in for screens delivered by later user-story tasks. */
export function PlaceholderScreen({ title, body }: { title: string; body: string }) {
  const { tokens } = useAppTheme();
  return (
    <View style={[styles.container, { backgroundColor: tokens.background }]}>
      <Text style={[styles.title, { color: tokens.textPrimary }]}>{title}</Text>
      <Text style={[styles.body, { color: tokens.textSecondary }]}>{body}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 8 },
  title: { fontSize: 20, fontWeight: '600' },
  body: { fontSize: 14, textAlign: 'center' },
});
