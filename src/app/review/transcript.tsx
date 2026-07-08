import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';

import { playWaveform, type Playback } from '@/ai/audio-playback';
import * as AiService from '@/services/ai-service';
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
  const recording = useProposalStore((store) => store.recording);
  const [text, setText] = useState(transcript?.text ?? '');
  const [saving, setSaving] = useState(false);
  const [detecting, setDetecting] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [positionMs, setPositionMs] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const playback = useRef<Playback | null>(null);
  const positionTicker = useRef<ReturnType<typeof setInterval> | null>(null);

  const clearPositionTicker = () => {
    if (positionTicker.current) clearInterval(positionTicker.current);
    positionTicker.current = null;
  };

  // Stop audio when leaving the screen.
  useEffect(() => {
    return () => {
      clearPositionTicker();
      playback.current?.stop();
    };
  }, []);

  const togglePlayback = () => {
    if (playing) {
      playback.current?.stop();
      return;
    }
    if (!recording) return;
    setPlaying(true);
    setPositionMs(0);
    const startedAt = Date.now();
    positionTicker.current = setInterval(
      () => setPositionMs(Math.min(Date.now() - startedAt, recording.durationMs)),
      100
    );
    const player = playWaveform(recording.waveform, recording.sampleRate);
    playback.current = player;
    void player.done.then(() => {
      playback.current = null;
      clearPositionTicker();
      setPlaying(false);
      setPositionMs(0);
    });
  };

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
    setError(null);

    // 1. The user-approved transcript becomes a note (FR-007).
    let noteId: string;
    try {
      const note = await NoteService.create({ body: text, source: 'voice' });
      noteId = note.id;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
      setSaving(false);
      return;
    }

    // 2. FR-026: detect a spending mention and propose an expense through the
    //    same review gate. The note is already safe — extraction failure or
    //    "no expense found" both end the flow with just the note.
    const store = useProposalStore.getState();
    store.setLinkedNoteId(noteId);
    store.setTranscript(null);
    store.setStage('expense_detecting');
    setDetecting(true);
    try {
      const proposal = await AiService.detectExpense(text);
      if (proposal) {
        store.setExpense(proposal);
        store.setStage('expense_review');
        router.replace('/review/expense');
        return;
      }
    } catch {
      // Extraction is best-effort here; the confirmed note is untouched.
    }
    store.reset();
    router.dismissAll();
  };

  return (
    <View style={[styles.container, { backgroundColor: tokens.background }]}>
      <Text style={[styles.hint, { color: tokens.textSecondary }]}>
        {t('review.transcriptHint')}
      </Text>

      {transcript.confidence < LOW_CONFIDENCE && (
        <View style={[styles.banner, { backgroundColor: tokens.categoryColors.peach.fill }]}>
          <Text style={{ color: '#8F5E12' }}>{t('review.lowConfidence')}</Text>
        </View>
      )}

      {recording && (
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={playing ? t('review.stopListening') : t('review.reListen')}
          onPress={togglePlayback}
          style={[styles.playRow, { backgroundColor: tokens.surface }]}>
          <View style={styles.playHeader}>
            <Ionicons
              name={playing ? 'stop-circle' : 'play-circle'}
              size={28}
              color={tokens.accentText}
            />
            <Text style={{ color: tokens.textPrimary, fontWeight: '500' }}>
              {playing ? t('review.stopListening') : t('review.reListen')}
            </Text>
            <Text
              style={{
                color: tokens.textSecondary,
                marginLeft: 'auto',
                fontVariant: ['tabular-nums'],
              }}>
              {formatMs(playing ? positionMs : 0)} / {formatMs(recording.durationMs)}
            </Text>
          </View>
          <View style={[styles.progressTrack, { backgroundColor: tokens.surfaceAlt }]}>
            <View
              style={[
                styles.progressFill,
                {
                  backgroundColor: tokens.accent,
                  width: `${recording.durationMs > 0 ? Math.min(100, (positionMs / recording.durationMs) * 100) : 0}%`,
                },
              ]}
            />
          </View>
        </TouchableOpacity>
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
            {detecting ? t('review.detectingExpense') : saving ? t('common.loading') : t('common.confirm')}
          </Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

function formatMs(ms: number): string {
  const totalSeconds = Math.round(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 16, gap: 12 },
  hint: { fontSize: 13, lineHeight: 18 },
  banner: { borderRadius: 10, padding: 12 },
  playRow: {
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 8,
  },
  playHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  progressTrack: { height: 6, borderRadius: 3, overflow: 'hidden' },
  progressFill: { height: 6, borderRadius: 3 },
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
