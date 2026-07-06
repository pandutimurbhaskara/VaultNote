import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';

import * as NoteService from '@/services/note-service';
import { useProposalStore } from '@/stores/proposal';
import { useAppTheme } from '@/theme/provider';

const LOW_CONFIDENCE = 0.6;

/**
 * Transcript review gate (FR-007, Principle III): the ONLY path from a voice
 * transcript to storage. Confirm → NoteService.create; Cancel → discard.
 * After the note is saved, T034 continues into expense detection.
 */
export default function TranscriptReviewScreen() {
  const { tokens } = useAppTheme();
  const { t } = useTranslation();
  const transcript = useProposalStore((store) => store.transcript);
  const [text, setText] = useState(transcript?.text ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!transcript) {
    // Deep link / stale navigation: nothing to review.
    router.back();
    return null;
  }

  const cancel = () => {
    useProposalStore.getState().reset();
    router.back();
  };

  const confirm = async () => {
    if (saving) return;
    setSaving(true);
    try {
      const note = await NoteService.create({ body: text, source: 'voice' });
      const store = useProposalStore.getState();
      store.setLinkedNoteId(note.id);
      store.setTranscript(null);
      // TODO(T034): run AiService.detectExpense(text) here and route to
      // /review/expense when a spending mention is found. Until then the
      // flow ends with the saved note.
      store.reset();
      router.dismissAll();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
      setSaving(false);
    }
  };

  return (
    <View style={[styles.container, { backgroundColor: tokens.background }]}>
      <Text style={[styles.hint, { color: tokens.textSecondary }]}>
        {t('review.transcriptHint')}
      </Text>

      {transcript.confidence < LOW_CONFIDENCE && (
        <View style={[styles.banner, { backgroundColor: tokens.categoryColors.peach.fill }]}>
          <Text style={{ color: tokens.background === '#1C1B22' ? tokens.background : '#8F5E12' }}>
            {t('review.lowConfidence')}
          </Text>
        </View>
      )}

      <ScrollView style={styles.editorWrap}>
        <TextInput
          value={text}
          onChangeText={setText}
          multiline
          autoFocus
          textAlignVertical="top"
          style={[styles.editor, { backgroundColor: tokens.surface, color: tokens.textPrimary }]}
        />
      </ScrollView>

      {error && <Text style={{ color: tokens.categoryColors.rose.text }}>{error}</Text>}

      <View style={styles.actions}>
        <TouchableOpacity
          accessibilityRole="button"
          onPress={cancel}
          disabled={saving}
          style={[styles.button, { backgroundColor: tokens.surfaceAlt }]}>
          <Text style={{ color: tokens.textPrimary, fontWeight: '600' }}>{t('common.cancel')}</Text>
        </TouchableOpacity>
        <TouchableOpacity
          accessibilityRole="button"
          onPress={confirm}
          disabled={saving || text.trim().length === 0}
          style={[styles.button, styles.confirm, { backgroundColor: tokens.accent }]}>
          <Text style={{ color: tokens.onAccent, fontWeight: '600' }}>
            {saving ? t('common.loading') : t('common.confirm')}
          </Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 16, gap: 12 },
  hint: { fontSize: 13, lineHeight: 18 },
  banner: { borderRadius: 10, padding: 12 },
  editorWrap: { flex: 1 },
  editor: {
    borderRadius: 12,
    padding: 16,
    fontSize: 16,
    lineHeight: 24,
    minHeight: 220,
  },
  actions: { flexDirection: 'row', gap: 12 },
  button: {
    flex: 1,
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
  },
  confirm: { flex: 2 },
});
