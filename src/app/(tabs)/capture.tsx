import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';

import { devBootstrapModels } from '@/ai/dev-bootstrap';
import * as AiService from '@/services/ai-service';
import { useProposalStore } from '@/stores/proposal';
import { useSettingsStore } from '@/stores/settings';
import { useAppTheme } from '@/theme/provider';

type CaptureState =
  | { kind: 'idle' }
  | { kind: 'models-missing'; downloading: boolean; progress: string | null }
  | { kind: 'recording'; seconds: number }
  | { kind: 'transcribing' }
  | { kind: 'error'; message: string };

export default function CaptureScreen() {
  const { tokens } = useAppTheme();
  const { t } = useTranslation();
  const sttLanguage = useSettingsStore((store) => store.settings.sttLanguage);
  const updateSetting = useSettingsStore((store) => store.update);
  const [state, setState] = useState<CaptureState>({ kind: 'idle' });
  const [level, setLevel] = useState(0);
  const session = useRef<AiService.RecordingSession | null>(null);
  const ticker = useRef<ReturnType<typeof setInterval> | null>(null);

  const clearTicker = () => {
    if (ticker.current) clearInterval(ticker.current);
    ticker.current = null;
  };

  // Leaving the tab mid-recording discards everything (Principle III).
  useFocusEffect(
    useCallback(() => {
      return () => {
        clearTicker();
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
      session.current = await AiService.startRecording({ onLevel: setLevel });
      setState({ kind: 'recording', seconds: 0 });
      ticker.current = setInterval(() => {
        const active = session.current;
        if (active) setState({ kind: 'recording', seconds: Math.floor(active.durationMs() / 1000) });
      }, 500);
    } catch (error) {
      setState({ kind: 'error', message: error instanceof Error ? error.message : String(error) });
    }
  };

  const stopRecording = async () => {
    const active = session.current;
    if (!active) return;
    session.current = null;
    clearTicker();
    // Requested flow: stop → transcribing progress screen → review screen.
    setState({ kind: 'transcribing' });
    try {
      const recording = await active.stop();
      const proposal = await AiService.transcribeRecording(recording, { language: sttLanguage });
      const store = useProposalStore.getState();
      store.setRecording(recording); // powers re-listen on the review screen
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
    clearTicker();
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
      ) : state.kind === 'recording' ? (
        <View style={styles.recording}>
          <View style={styles.recordingCenter}>
            <View style={[styles.pulse, { backgroundColor: tokens.categoryColors.rose.fill }]}>
              <Ionicons name="mic" size={40} color={tokens.categoryColors.rose.text} />
            </View>
            <Text style={[styles.timer, { color: tokens.textPrimary }]}>
              {formatSeconds(state.seconds)}
            </Text>
            <View style={[styles.levelTrack, { backgroundColor: tokens.surfaceAlt }]}>
              <View
                style={[
                  styles.levelFill,
                  {
                    backgroundColor:
                      level < 0.01 ? tokens.categoryColors.rose.fill : tokens.categoryColors.mint.fill,
                    width: `${Math.min(100, Math.round(Math.sqrt(level) * 120))}%`,
                  },
                ]}
              />
            </View>
            <Text style={{ color: tokens.textSecondary }}>
              {level < 0.01 ? t('capture.noSignal') : t('capture.listening')}
            </Text>
          </View>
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
        </View>
      ) : state.kind === 'transcribing' ? (
        <View style={styles.recordingCenter}>
          <ActivityIndicator size="large" color={tokens.accentText} />
          <Text style={[styles.timer, { color: tokens.textPrimary }]}>
            {t('capture.transcribing')}
          </Text>
          <Text style={{ color: tokens.textSecondary }}>{t('capture.onDeviceHint')}</Text>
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

          <View style={styles.languageRow}>
            {(['id', 'en'] as const).map((language) => {
              const active = sttLanguage === language;
              return (
                <TouchableOpacity
                  key={language}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  onPress={() => void updateSetting('sttLanguage', language)}
                  style={[
                    styles.languageChip,
                    { backgroundColor: active ? tokens.accent : tokens.surface },
                  ]}>
                  <Text
                    style={{
                      color: active ? tokens.onAccent : tokens.textSecondary,
                      fontWeight: '600',
                      fontSize: 13,
                    }}>
                    {language === 'id' ? t('capture.langIndonesian') : t('capture.langEnglish')}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>
      )}
    </View>
  );
}

function formatSeconds(total: number): string {
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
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
  recordingCenter: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16 },
  pulse: {
    width: 96,
    height: 96,
    borderRadius: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  timer: { fontSize: 28, fontWeight: '700', fontVariant: ['tabular-nums'] },
  levelTrack: { width: 200, height: 8, borderRadius: 4, overflow: 'hidden' },
  levelFill: { height: 8, borderRadius: 4 },
  languageRow: { flexDirection: 'row', gap: 8, marginTop: 8 },
  languageChip: { borderRadius: 16, paddingHorizontal: 14, paddingVertical: 7 },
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
