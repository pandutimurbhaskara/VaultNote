import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';

import * as NoteService from '@/services/note-service';
import { useNotesStore } from '@/stores/notes';
import { useSettingsStore } from '@/stores/settings';
import { useAppTheme } from '@/theme/provider';
import type { PastelKey } from '@/theme/tokens';
import type { NoteMeta, NoteSort } from '@/types';

const PASTEL_KEYS: PastelKey[] = ['rose', 'blue', 'mint', 'peach'];

/** Stable pastel color per tag name. */
export function tagColorKey(tag: string): PastelKey {
  let hash = 0;
  for (let i = 0; i < tag.length; i++) hash = (hash * 31 + tag.charCodeAt(i)) | 0;
  return PASTEL_KEYS[Math.abs(hash) % PASTEL_KEYS.length];
}

const SORTS: NoteSort[] = ['updated', 'created', 'title'];

export default function NotesScreen() {
  const { tokens } = useAppTheme();
  const { t } = useTranslation();
  const locale = useSettingsStore((state) => state.settings.locale);

  const notes = useNotesStore((state) => state.notes);
  const status = useNotesStore((state) => state.status);
  const filter = useNotesStore((state) => state.filter);
  const sort = useNotesStore((state) => state.sort);
  const setFilter = useNotesStore((state) => state.setFilter);
  const setSort = useNotesStore((state) => state.setSort);

  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const store = useNotesStore.getState();
    try {
      store.setStatus('loading');
      store.setNotes(await NoteService.list(store.filter, store.sort));
      setError(null);
    } catch (cause) {
      store.setStatus('error');
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  const allTags = useMemo(() => {
    const tags = new Set<string>();
    for (const note of notes) note.tags.forEach((tag) => tags.add(tag));
    return [...tags].sort();
  }, [notes]);

  const cycleSort = () => {
    const next = SORTS[(SORTS.indexOf(sort) + 1) % SORTS.length];
    setSort(next);
    void load();
  };

  return (
    <View style={[styles.container, { backgroundColor: tokens.background }]}>
      <View style={styles.toolbar}>
        <TextInput
          value={filter.titleQuery ?? ''}
          onChangeText={(text) => {
            setFilter({ ...filter, titleQuery: text || undefined });
            void load();
          }}
          placeholder={t('notes.searchPlaceholder')}
          placeholderTextColor={tokens.textSecondary}
          style={[
            styles.search,
            { backgroundColor: tokens.surface, color: tokens.textPrimary },
          ]}
        />
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={`sort: ${sort}`}
          onPress={cycleSort}
          style={[styles.sortButton, { backgroundColor: tokens.surface }]}>
          <Ionicons name="swap-vertical-outline" size={20} color={tokens.accentText} />
        </TouchableOpacity>
      </View>

      {allTags.length > 0 && (
        <FlatList
          horizontal
          data={allTags}
          keyExtractor={(tag) => tag}
          showsHorizontalScrollIndicator={false}
          style={styles.tagBar}
          contentContainerStyle={styles.tagBarContent}
          renderItem={({ item: tag }) => {
            const active = filter.tag === tag;
            const color = tokens.categoryColors[tagColorKey(tag)];
            return (
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                onPress={() => {
                  setFilter({ ...filter, tag: active ? undefined : tag });
                  void load();
                }}
                style={[
                  styles.tagChip,
                  { backgroundColor: active ? color.fill : tokens.surface },
                ]}>
                <Text style={{ color: active ? tokens.background : color.text, fontSize: 13 }}>
                  #{tag}
                </Text>
              </TouchableOpacity>
            );
          }}
        />
      )}

      {error && (
        <Text style={[styles.error, { color: tokens.categoryColors.rose.text }]}>{error}</Text>
      )}

      <FlatList
        data={notes}
        keyExtractor={(note) => note.id}
        contentContainerStyle={notes.length === 0 ? styles.emptyContainer : styles.listContent}
        ListEmptyComponent={
          status === 'loading' ? null : (
            <View style={styles.empty}>
              <Text style={[styles.emptyTitle, { color: tokens.textPrimary }]}>
                {t('notes.emptyTitle')}
              </Text>
              <Text style={[styles.emptyBody, { color: tokens.textSecondary }]}>
                {t('notes.emptyBody')}
              </Text>
            </View>
          )
        }
        renderItem={({ item }) => (
          <NoteCard note={item} locale={locale} onPress={() => router.push(`/note/${item.id}`)} />
        )}
      />

      <TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel={t('notes.newNote')}
        onPress={() => router.push('/note/new')}
        style={[styles.fab, { backgroundColor: tokens.accent }]}>
        <Ionicons name="add" size={28} color={tokens.onAccent} />
      </TouchableOpacity>
    </View>
  );
}

function NoteCard({
  note,
  locale,
  onPress,
}: {
  note: NoteMeta;
  locale: string;
  onPress: () => void;
}) {
  const { tokens } = useAppTheme();
  const updated = new Date(note.updatedAt);
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        styles.card,
        { backgroundColor: tokens.surface, opacity: pressed ? 0.85 : 1 },
      ]}>
      <Text numberOfLines={1} style={[styles.cardTitle, { color: tokens.textPrimary }]}>
        {note.title}
      </Text>
      <View style={styles.cardMeta}>
        <Text style={{ color: tokens.textSecondary, fontSize: 12 }}>
          {Number.isNaN(updated.getTime()) ? '' : updated.toLocaleDateString(locale)}
        </Text>
        {note.tags.map((tag) => {
          const color = tokens.categoryColors[tagColorKey(tag)];
          return (
            <Text key={tag} style={{ color: color.text, fontSize: 12 }}>
              #{tag}
            </Text>
          );
        })}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  toolbar: { flexDirection: 'row', gap: 8, padding: 16, paddingBottom: 8 },
  search: { flex: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15 },
  sortButton: { borderRadius: 10, alignItems: 'center', justifyContent: 'center', width: 44 },
  tagBar: { flexGrow: 0 },
  tagBarContent: { paddingHorizontal: 16, gap: 8, paddingBottom: 8 },
  tagChip: { borderRadius: 16, paddingHorizontal: 12, paddingVertical: 6 },
  error: { paddingHorizontal: 16, paddingBottom: 8 },
  listContent: { padding: 16, paddingTop: 8, gap: 10 },
  emptyContainer: { flexGrow: 1, justifyContent: 'center' },
  empty: { alignItems: 'center', gap: 8, padding: 24 },
  emptyTitle: { fontSize: 18, fontWeight: '600' },
  emptyBody: { fontSize: 14, textAlign: 'center' },
  card: { borderRadius: 12, padding: 14, gap: 6 },
  cardTitle: { fontSize: 16, fontWeight: '600' },
  cardMeta: { flexDirection: 'row', gap: 10, alignItems: 'center', flexWrap: 'wrap' },
  fab: {
    position: 'absolute',
    right: 20,
    bottom: 24,
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 4,
  },
});
