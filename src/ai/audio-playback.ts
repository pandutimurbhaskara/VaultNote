/**
 * In-memory waveform playback (re-listen on the transcript review screen).
 * The recording never touches disk — it lives only in the proposal store
 * until confirm/cancel (Principle III).
 */
import { AudioContext } from 'react-native-audio-api';

import { CAPTURE_SAMPLE_RATE } from './audio-capture';

export interface Playback {
  stop: () => void;
  /** Resolves when playback finishes or is stopped. */
  done: Promise<void>;
}

/** Decode a recorded audio file into a mono waveform (then delete the file). */
export async function decodeAudioFile(
  path: string
): Promise<{ waveform: Float32Array; sampleRate: number; durationMs: number }> {
  const context = new AudioContext();
  try {
    const buffer = await context.decodeAudioData(path);
    // Copy out of the native buffer so it can be released.
    const waveform = new Float32Array(buffer.getChannelData(0));
    return { waveform, sampleRate: buffer.sampleRate, durationMs: buffer.duration * 1000 };
  } finally {
    void context.close().catch(() => undefined);
  }
}

export function playWaveform(waveform: Float32Array, sampleRate = CAPTURE_SAMPLE_RATE): Playback {
  const context = new AudioContext();
  const buffer = context.createBuffer(1, waveform.length, sampleRate);
  buffer.copyToChannel(waveform as Float32Array<ArrayBuffer>, 0);

  const source = context.createBufferSource();
  source.buffer = buffer;
  source.connect(context.destination);

  let finished: () => void;
  const done = new Promise<void>((resolve) => {
    finished = resolve;
  });

  source.onEnded = () => {
    finished();
    void context.close().catch(() => undefined);
  };
  source.start();

  return {
    stop: () => {
      try {
        source.stop();
      } catch {
        // already stopped
      }
    },
    done,
  };
}
