/**
 * Microphone capture for on-device transcription (T026, US2).
 *
 * Streams mono 16 kHz Float32Array chunks — exactly what Whisper's
 * streamInsert expects — via react-native-audio-api's AudioRecorder.
 * Runtime mic permission is requested on Android (the manifest permission
 * and iOS usage string come from T006's app.json config).
 */
import { PermissionsAndroid, Platform } from 'react-native';
import { AudioRecorder, FileDirectory, FileFormat, FilePreset } from 'react-native-audio-api';

import { VaultNoteError } from '@/lib/errors';

export const CAPTURE_SAMPLE_RATE = 16_000;
/** ~100 ms chunks: fine-grained enough for live partials without JS spam. */
const BUFFER_LENGTH = 1_600;

export interface CapturedFile {
  /** Absolute path of the recorded WAV (caller MUST delete it when done). */
  path: string | null;
  /** Duration in seconds as reported by the recorder. */
  durationSeconds: number;
}

export interface AudioCaptureSession {
  /** Stop recording, release the mic, return the native file (if any). */
  stop: () => Promise<CapturedFile>;
  /** Recorded duration in ms at the time of the call. */
  durationMs: () => number;
}

/** Linear resampler (mono) for rate-mismatch repair before Whisper. */
export function resampleLinear(
  input: Float32Array,
  fromRate: number,
  toRate: number
): Float32Array {
  if (fromRate === toRate || input.length === 0) return input;
  const outLength = Math.floor((input.length * toRate) / fromRate);
  const output = new Float32Array(outLength);
  const ratio = fromRate / toRate;
  for (let i = 0; i < outLength; i++) {
    const position = i * ratio;
    const index = Math.floor(position);
    const fraction = position - index;
    const a = input[index] ?? 0;
    const b = input[index + 1] ?? a;
    output[i] = a + (b - a) * fraction;
  }
  return output;
}

export async function requestMicPermission(): Promise<boolean> {
  if (Platform.OS !== 'android') return true; // iOS prompts via usage string
  const status = await PermissionsAndroid.request(
    PermissionsAndroid.PERMISSIONS.RECORD_AUDIO
  );
  return status === PermissionsAndroid.RESULTS.GRANTED;
}

/**
 * Record the mic to a NATIVE WAV file (gapless — the RN event bridge drops
 * chunks under load, so JS-assembled waveforms lose audio). The onChunk
 * callback is used ONLY for the live level meter; the file is the source of
 * truth for the recorded audio.
 */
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

  recorder.enableFileOutput({
    format: FileFormat.Wav,
    preset: FilePreset.Medium,
    directory: FileDirectory.Cache,
    fileNamePrefix: 'vaultnote-rec',
  });

  recorder.onAudioReady(
    { sampleRate: CAPTURE_SAMPLE_RATE, bufferLength: BUFFER_LENGTH, channelCount: 1 },
    (event) => {
      try {
        // Only numFrames samples are valid in the fixed-size buffer.
        const data = event.buffer.getChannelData(0);
        onChunk(event.numFrames < data.length ? data.subarray(0, event.numFrames) : data);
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
    async stop(): Promise<CapturedFile> {
      if (stopped) return { path: null, durationSeconds: 0 };
      stopped = true;
      recorder.clearOnAudioReady();
      recorder.clearOnError();
      const result = await recorder.stop();
      if (result.status !== 'success') {
        throw new VaultNoteError('INFERENCE_FAILED', `Recorder failed: ${result.message}`);
      }
      return { path: result.paths?.[0] ?? null, durationSeconds: result.duration ?? 0 };
    },
    durationMs: () => Date.now() - startedAt,
  };
}
