/**
 * AiService (US2/US3/US5) — on-device inference behind the contract in
 * contracts/service-contracts.md. All models run through the
 * ModelOrchestrator (Principle IV memory rules); NOTHING here persists —
 * every result is a transient proposal for a review screen (Principle III).
 */
import {
  SpeechToTextModule,
  type SpeechToTextModelConfig,
  type VADConfig,
} from 'react-native-executorch';

import { startAudioCapture, type AudioCaptureSession } from '@/ai/audio-capture';
import { manifestEntry } from '@/ai/model-manifest';
import { orchestrator } from '@/ai/orchestrator';
import { VaultNoteError } from '@/lib/errors';
import type { TranscriptProposal } from '@/types';

// ---------------------------------------------------------------------------
// Speech-to-text (T027)
// ---------------------------------------------------------------------------

let stt: SpeechToTextModule | null = null;
let sttBusy = false;
let sttRegistered = false;

function registerStt(): void {
  if (sttRegistered) return;
  sttRegistered = true;
  orchestrator.register({
    key: 'stt',
    weight: 'light', // whisper-tiny peaks ~410 MB (research.md R2)
    isBusy: () => sttBusy,
    async load() {
      const whisper = manifestEntry('stt').config as SpeechToTextModelConfig;
      const vad = manifestEntry('vad').config as VADConfig;
      stt = await SpeechToTextModule.fromModelName(whisper, vad);
    },
    async unload() {
      stt?.delete();
      stt = null;
    },
  });
}

export interface LiveTranscription {
  /** Finish: stop the mic, flush the stream, resolve the final proposal. */
  stop: () => Promise<TranscriptProposal>;
  /** Abort: stop everything and discard all audio/text (Principle III). */
  cancel: () => Promise<void>;
}

export interface TranscribeOptions {
  language: 'en' | 'id';
  /** Live partial results: stable prefix + in-flight tail. */
  onPartial?: (committed: string, nonCommitted: string) => void;
}

/**
 * Start a live mic → Whisper streaming session (FR-006). The returned
 * handle's stop() resolves with the final transcript proposal for the
 * review screen (FR-007); nothing is persisted here.
 */
export async function startTranscription(options: TranscribeOptions): Promise<LiveTranscription> {
  registerStt();
  await orchestrator.acquire('stt');
  const module = stt;
  if (!module) {
    throw new VaultNoteError('MODEL_MISSING', 'Speech-to-text model failed to load');
  }

  sttBusy = true;
  let committedText = '';
  let lastNonCommitted = '';
  let streamError: unknown = null;

  const consumer = (async () => {
    try {
      for await (const update of module.stream({ language: options.language, useVAD: true })) {
        committedText = update.committed.text;
        lastNonCommitted = update.nonCommitted.text;
        options.onPartial?.(committedText, lastNonCommitted);
      }
    } catch (error) {
      streamError = error;
    }
  })();

  let capture: AudioCaptureSession;
  try {
    capture = await startAudioCapture((chunk) => module.streamInsert(chunk));
  } catch (error) {
    module.streamStop();
    await consumer;
    sttBusy = false;
    throw error;
  }

  const finish = async (): Promise<void> => {
    await capture.stop();
    module.streamStop();
    await consumer;
    sttBusy = false;
  };

  return {
    async stop(): Promise<TranscriptProposal> {
      const durationMs = capture.durationMs();
      await finish();
      if (streamError) {
        throw VaultNoteError.wrap(streamError, 'INFERENCE_FAILED', 'Transcription failed');
      }
      const text = [committedText, lastNonCommitted].join(' ').replace(/\s+/g, ' ').trim();
      return {
        text,
        language: options.language,
        // Whisper exposes no calibrated confidence; empty/very short output
        // for a non-trivial recording is the observable low-quality signal.
        confidence: text.length === 0 ? 0 : durationMs > 3_000 && text.length < 5 ? 0.3 : 0.9,
        durationMs,
      };
    },
    async cancel(): Promise<void> {
      await finish();
    },
  };
}
