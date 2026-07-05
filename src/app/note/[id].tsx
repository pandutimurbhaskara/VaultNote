import { Ionicons } from '@expo/vector-icons';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';

import { NoteEditor } from '@/components/NoteEditor';
import * as NoteService from '@/services/note-service';
import { useAppTheme } from '@/theme/provider';
import type { Note } from '@/types';

export default function NoteEditorScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const isNew = id === 'new';
  const { tokens } = useAppTheme();
  const { t } = useTranslation();

  const [note, setNote] = useState<Note | null>(null);
  const [title, setTitle] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [tagDraft, setTagDraft] = useState('');
  const [loading, setLoading] = useState(!isNew);
  const [error, setError] = useState<string | null>(null);

  const markdown = useRef('');
  const dirty = useRef(false);
  const saving = useRef(false);

  useEffect(() => {
    if (isNew) return;
    let cancelled = false;
    NoteService.read(id)
      .then((loaded) => {
        if (cancelled) return;
        setNote(loaded);
        setTitle(loaded.title);
        setTags(loaded.tags);
        markdown.current = loaded.body;
        setLoading(false);
      })
      .catch((cause) => {
        if (cancelled) return;
        setError(cause instanceof Error ? cause.message : String(cause));
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [id, isNew]);

  const save = useCallback(async (): Promise<boolean> => {
    if (saving.current) return false;
    saving.current = true;
    try {
      if (isNew) {
        if (!markdown.current.trim() && !title.trim()) return false; // nothing to save
        await NoteService.create({
          title: title.trim() || undefined,
          body: markdown.current,
          tags,
          source: 'manual',
        });
      } else if (note) {
        await NoteService.update(note.id, {
          title: title.trim() || undefined,
          body: markdown.current,
          tags,
        });
      }
      dirty.current = false;
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
      return false;
    } finally {
      saving.current = false;
    }
  }, [isNew, note, title, tags]);

  // Autosave on leave for EXISTING notes (FR-001 "autosave-on-blur");
  // new notes save only via the explicit button to avoid empty-note spam.
  useEffect(() => {
    return () => {
      if (!isNew && dirty.current) {
        void save();
      }
    };
  }, [isNew, save]);

  const onSavePress = async () => {
    if (await save()) router.back();
  };

  const onDeletePress = () => {
    if (!note) return;
    Alert.alert(t('common.delete'), t('notes.deleteConfirm'), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('common.delete'),
        style: 'destructive',
        onPress: () => {
          dirty.current = false;
          void NoteService.remove(note.id).then(() => router.back());
        },
      },
    ]);
  };

  const addTag = () => {
    const normalized = NoteService.normalizeTag(tagDraft);
    if (normalized && !tags.includes(normalized)) {
      setTags([...tags, normalized]);
      dirty.current = true;
    }
    setTagDraft('');
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={[styles.container, { backgroundColor: tokens.background }]}>
      <Stack.Screen
        options={{
          title: isNew ? t('notes.newNote') : note?.title || t('notes.untitled'),
          headerRight: () => (
            <View style={styles.headerActions}>
              {!isNew && note && (
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityLabel={t('common.delete')}
                  onPress={onDeletePress}
                  hitSlop={8}>
                  <Ionicons name="trash-outline" size={22} color={tokens.categoryColors.rose.text} />
                </TouchableOpacity>
              )}
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel={t('common.save')}
                onPress={onSavePress}
                hitSlop={8}>
                <Ionicons name="checkmark" size={26} color={tokens.accentText} />
              </TouchableOpacity>
            </View>
          ),
        }}
      />

      {error && (
        <Text style={[styles.error, { color: tokens.categoryColors.rose.text }]}>{error}</Text>
      )}

      {!loading && (
        <>
          <TextInput
            value={title}
            onChangeText={(text) => {
              setTitle(text);
              dirty.current = true;
            }}
            placeholder={t('notes.untitled')}
            placeholderTextColor={tokens.textSecondary}
            style={[styles.title, { color: tokens.textPrimary }]}
          />

          <View style={styles.tagRow}>
            {tags.map((tag) => (
              <TouchableOpacity
                key={tag}
                accessibilityRole="button"
                accessibilityLabel={`remove tag ${tag}`}
                onPress={() => {
                  setTags(tags.filter((existing) => existing !== tag));
                  dirty.current = true;
                }}
                style={[styles.tag, { backgroundColor: tokens.surfaceAlt }]}>
                <Text style={{ color: tokens.textPrimary, fontSize: 13 }}>#{tag} ×</Text>
              </TouchableOpacity>
            ))}
            <TextInput
              value={tagDraft}
              onChangeText={setTagDraft}
              onSubmitEditing={addTag}
              placeholder={`+ ${t('notes.tags').toLowerCase()}`}
              placeholderTextColor={tokens.textSecondary}
              submitBehavior="submit"
              style={[styles.tagInput, { color: tokens.textPrimary }]}
            />
          </View>

          <NoteEditor
            initialMarkdown={note?.body ?? ''}
            autoFocus={isNew}
            onChangeMarkdown={(value) => {
              markdown.current = value;
              dirty.current = true;
            }}
          />
        </>
      )}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  headerActions: { flexDirection: 'row', gap: 18, paddingHorizontal: 8, alignItems: 'center' },
  error: { paddingHorizontal: 16, paddingTop: 8 },
  title: { fontSize: 22, fontWeight: '700', paddingHorizontal: 16, paddingTop: 12 },
  tagRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 8,
    alignItems: 'center',
  },
  tag: { borderRadius: 14, paddingHorizontal: 10, paddingVertical: 4 },
  tagInput: { minWidth: 90, fontSize: 13, paddingVertical: 4 },
});
