/**
 * Microphone capture for on-device transcription (T026, US2).
 *
 * Streams mono 16 kHz Float32Array chunks — exactly what Whisper's
 * streamInsert expects — via react-native-audio-api's AudioRecorder.
 * Runtime mic permission is requested on Android (the manifest permission
 * and iOS usage string come from T006's app.json config).
 */
import { PermissionsAndroid, Platform } from 'react-native';
import { AudioRecorder } from 'react-native-audio-api';

import { VaultNoteError } from '@/lib/errors';

export const CAPTURE_SAMPLE_RATE = 16_000;
/** ~100 ms chunks: fine-grained enough for live partials without JS spam. */
const BUFFER_LENGTH = 1_600;

export interface AudioCaptureSession {
  /** Stop recording and release the mic. Safe to call more than once. */
  stop: () => Promise<void>;
  /** Recorded duration in ms at the time of the call. */
  durationMs: () => number;
}

export async function requestMicPermission(): Promise<boolean> {
  if (Platform.OS !== 'android') return true; // iOS prompts via usage string
  const status = await PermissionsAndroid.request(
    PermissionsAndroid.PERMISSIONS.RECORD_AUDIO
  );
  return status === PermissionsAndroid.RESULTS.GRANTED;
}

export async function startAudioCapture(
  onChunk: (chunk: Float32Array) => void,
  onError?: (error: Error) => void
): Promise<AudioCaptureSession> {
  if (!(await requestMicPermission())) {
    throw new VaultNoteError('VALIDATION', 'Microphone permission denied');
  }

  const recorder = new AudioRecorder();
  const startedAt = Date.now();
  let stopped = false;

  recorder.onAudioReady(
    { sampleRate: CAPTURE_SAMPLE_RATE, bufferLength: BUFFER_LENGTH, channelCount: 1 },
    (event) => {
      try {
        onChunk(event.buffer.getChannelData(0));
      } catch (error) {
        onError?.(error instanceof Error ? error : new Error(String(error)));
      }
    }
  );
  recorder.onError((error) => {
    onError?.(new Error(`audio recorder: ${JSON.stringify(error)}`));
  });

  await recorder.start();

  return {
    async stop() {
      if (stopped) return;
      stopped = true;
      recorder.clearOnAudioReady();
      recorder.clearOnError();
      await recorder.stop();
    },
    durationMs: () => Date.now() - startedAt,
  };
}
