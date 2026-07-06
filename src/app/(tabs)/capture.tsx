import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';

import { devBootstrapModels } from '@/ai/dev-bootstrap';
import * as AiService from '@/services/ai-service';
import { useProposalStore } from '@/stores/proposal';
import { useSettingsStore } from '@/stores/settings';
import { useAppTheme } from '@/theme/provider';

type CaptureState =
  | { kind: 'idle' }
  | { kind: 'models-missing'; downloading: boolean; progress: string | null }
  | { kind: 'recording'; committed: string; nonCommitted: string }
  | { kind: 'finishing' }
  | { kind: 'error'; message: string };

export default function CaptureScreen() {
  const { tokens } = useAppTheme();
  const { t } = useTranslation();
  const locale = useSettingsStore((store) => store.settings.locale);
  const [state, setState] = useState<CaptureState>({ kind: 'idle' });
  const session = useRef<AiService.LiveTranscription | null>(null);

  // Leaving the tab mid-recording discards everything (Principle III).
  useFocusEffect(
    useCallback(() => {
      return () => {
        void session.current?.cancel();
        session.current = null;
      };
    }, [])
  );

  const startRecording = async () => {
    try {
      if (!(await AiService.modelsReady(['stt', 'vad']))) {
        setState({ kind: 'models-missing', downloading: false, progress: null });
        return;
      }
      setState({ kind: 'recording', committed: '', nonCommitted: '' });
      session.current = await AiService.startTranscription({
        language: locale.startsWith('id') ? 'id' : 'en',
        onPartial: (committed, nonCommitted) =>
          setState({ kind: 'recording', committed, nonCommitted }),
      });
    } catch (error) {
      setState({ kind: 'error', message: error instanceof Error ? error.message : String(error) });
    }
  };

  const stopRecording = async () => {
    const active = session.current;
    if (!active) return;
    session.current = null;
    setState({ kind: 'finishing' });
    try {
      const proposal = await active.stop();
      const store = useProposalStore.getState();
      store.setTranscript(proposal);
      store.setStage('transcript_review');
      setState({ kind: 'idle' });
      router.push('/review/transcript');
    } catch (error) {
      setState({ kind: 'error', message: error instanceof Error ? error.message : String(error) });
    }
  };

  const cancelRecording = async () => {
    const active = session.current;
    session.current = null;
    setState({ kind: 'idle' });
    useProposalStore.getState().reset();
    await active?.cancel();
  };

  const downloadModels = async () => {
    setState({ kind: 'models-missing', downloading: true, progress: null });
    try {
      await devBootstrapModels(({ entry, progress, index, total }) =>
        setState({
          kind: 'models-missing',
          downloading: true,
          progress: `${index + 1}/${total} ${entry.name} ${(progress * 100).toFixed(0)}%`,
        })
      );
      setState({ kind: 'idle' });
    } catch (error) {
      setState({ kind: 'error', message: error instanceof Error ? error.message : String(error) });
    }
  };

  return (
    <View style={[styles.container, { backgroundColor: tokens.background }]}>
      {state.kind === 'models-missing' ? (
        <View style={[styles.card, { backgroundColor: tokens.surface }]}>
          <Text style={[styles.cardTitle, { color: tokens.textPrimary }]}>
            {t('capture.modelRequiredTitle')}
          </Text>
          <Text style={[styles.cardBody, { color: tokens.textSecondary }]}>
            {t('capture.modelRequiredBody')}
          </Text>
          <Text style={[styles.cardBody, { color: tokens.textSecondary }]}>
            {t('settings.downloadConsent')}
          </Text>
          {state.downloading ? (
            <Text style={{ color: tokens.accentText }}>{state.progress ?? t('common.loading')}</Text>
          ) : (
            <TouchableOpacity
              accessibilityRole="button"
              onPress={downloadModels}
              style={[styles.primaryButton, { backgroundColor: tokens.accent }]}>
              <Text style={{ color: tokens.onAccent, fontWeight: '600' }}>
                {t('capture.downloadModel')}
              </Text>
            </TouchableOpacity>
          )}
        </View>
      ) : state.kind === 'recording' || state.kind === 'finishing' ? (
        <View style={styles.recording}>
          <Text style={[styles.status, { color: tokens.accentText }]}>
            {state.kind === 'finishing' ? t('capture.transcribing') : t('capture.listening')}
          </Text>
          <ScrollView style={[styles.transcript, { backgroundColor: tokens.surface }]}>
            <Text style={{ color: tokens.textPrimary, fontSize: 16, lineHeight: 24 }}>
              {state.kind === 'recording' ? state.committed : ''}
              {state.kind === 'recording' && state.nonCommitted ? (
                <Text style={{ color: tokens.textSecondary }}> {state.nonCommitted}</Text>
              ) : null}
            </Text>
          </ScrollView>
          {state.kind === 'recording' && (
            <View style={styles.recordingActions}>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel={t('common.cancel')}
                onPress={cancelRecording}
                style={[styles.secondaryButton, { backgroundColor: tokens.surfaceAlt }]}>
                <Text style={{ color: tokens.textPrimary }}>{t('common.cancel')}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel={t('capture.stop')}
                onPress={stopRecording}
                style={[styles.stopButton, { backgroundColor: tokens.categoryColors.rose.fill }]}>
                <Ionicons name="stop" size={30} color={tokens.categoryColors.rose.text} />
              </TouchableOpacity>
            </View>
          )}
        </View>
      ) : (
        <View style={styles.idle}>
          {state.kind === 'error' && (
            <Text style={[styles.error, { color: tokens.categoryColors.rose.text }]}>
              {state.message}
            </Text>
          )}
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={t('capture.record')}
            onPress={startRecording}
            style={[styles.micButton, { backgroundColor: tokens.accent }]}>
            <Ionicons name="mic" size={44} color={tokens.onAccent} />
          </TouchableOpacity>
          <Text style={{ color: tokens.textSecondary }}>{t('capture.record')}</Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 16 },
  idle: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16 },
  micButton: {
    width: 96,
    height: 96,
    borderRadius: 48,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 4,
  },
  error: { textAlign: 'center', paddingHorizontal: 16 },
  recording: { flex: 1, gap: 16 },
  status: { fontSize: 16, fontWeight: '600', textAlign: 'center', marginTop: 8 },
  transcript: { flex: 1, borderRadius: 12, padding: 16 },
  recordingActions: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 24,
    paddingBottom: 12,
  },
  secondaryButton: { borderRadius: 24, paddingHorizontal: 20, paddingVertical: 12 },
  stopButton: {
    width: 72,
    height: 72,
    borderRadius: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  card: { borderRadius: 16, padding: 20, gap: 12, marginTop: 24 },
  cardTitle: { fontSize: 18, fontWeight: '600' },
  cardBody: { fontSize: 14, lineHeight: 20 },
  primaryButton: {
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
    marginTop: 4,
  },
});
