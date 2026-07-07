/**
 * AiService (US2/US3/US5) — on-device inference behind the contract in
 * contracts/service-contracts.md. All models run through the
 * ModelOrchestrator (Principle IV memory rules); NOTHING here persists —
 * every result is a transient proposal for a review screen (Principle III).
 */
import {
  LLMModule,
  SpeechToTextModule,
  fixAndValidateStructuredOutput,
  type SpeechToTextModelConfig,
  type VADConfig,
} from 'react-native-executorch';

import { ExpoResourceFetcher } from 'react-native-executorch-expo-resource-fetcher';

import { startAudioCapture, type AudioCaptureSession } from '@/ai/audio-capture';
import { MODEL_MANIFEST, manifestEntry } from '@/ai/model-manifest';
import { orchestrator } from '@/ai/orchestrator';
import { buildExpenseExtractionMessages } from '@/ai/prompts';
import {
  expenseExtractionSchema,
  toExpenseProposal,
  type ExtractionContext,
} from '@/ai/schemas';
import { getDb } from '@/db';
import { VaultNoteError } from '@/lib/errors';
import { useSettingsStore } from '@/stores/settings';
import type { Category, ExpenseProposal, ModelKey, TranscriptProposal } from '@/types';

// ---------------------------------------------------------------------------
// Readiness (gates AI entry points — FR-019/FR-021)
// ---------------------------------------------------------------------------

function fileNameOf(url: string): string {
  return url.split('/').pop() ?? url;
}

/**
 * True when every resource of each listed model is already on disk. MUST be
 * checked before loading a module: ExecuTorch module loaders auto-download
 * missing resources, which would bypass the network-consent gate.
 */
export async function modelsReady(keys: ModelKey[]): Promise<boolean> {
  let downloaded: string[];
  try {
    downloaded = await ExpoResourceFetcher.listDownloadedFiles();
  } catch {
    // Fresh install: the react-native-executorch/ downloads directory is only
    // created by the first fetch — its absence simply means nothing is
    // installed yet.
    return false;
  }
  return keys.every((key) => {
    const entry = MODEL_MANIFEST.find((candidate) => candidate.key === key);
    if (!entry) return false;
    return entry.sources.every((source) =>
      downloaded.some((file) => file.endsWith(fileNameOf(source)))
    );
  });
}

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
  // Full-session copy for the non-streaming fallback (16 kHz mono f32 ≈ 64 KB/s).
  const recordedChunks: Float32Array[] = [];

  const consumer = (async () => {
    try {
      for await (const update of module.stream({ language: options.language, useVAD: true })) {
        const next = update.committed.text;
        // The native side may report committed text cumulatively or as
        // finalized segments — support both.
        if (next.startsWith(committedText)) {
          committedText = next;
        } else if (next.trim()) {
          committedText = `${committedText} ${next}`.trim();
        }
        lastNonCommitted = update.nonCommitted.text;
        options.onPartial?.(committedText, lastNonCommitted);
      }
    } catch (error) {
      streamError = error;
    }
  })();

  let capture: AudioCaptureSession;
  try {
    capture = await startAudioCapture((chunk) => {
      recordedChunks.push(new Float32Array(chunk)); // copy: native reuses buffers
      module.streamInsert(chunk);
    });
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
      let text = [committedText, lastNonCommitted].join(' ').replace(/\s+/g, ' ').trim();

      if (!text && recordedChunks.length > 0) {
        // Streaming/VAD yielded nothing (common for short clips): fall back
        // to one-shot transcription over the buffered waveform.
        const total = recordedChunks.reduce((sum, chunk) => sum + chunk.length, 0);
        const waveform = new Float32Array(total);
        let offset = 0;
        for (const chunk of recordedChunks) {
          waveform.set(chunk, offset);
          offset += chunk.length;
        }
        sttBusy = true;
        try {
          const result = await module.transcribe(waveform, { language: options.language });
          text = result.text.trim();
        } catch {
          // fall through with empty text; confidence 0 flags it in review
        } finally {
          sttBusy = false;
        }
      }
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

// ---------------------------------------------------------------------------
// Expense extraction LLM (T029, FR-026; parseReceipt reuses this in T038)
// ---------------------------------------------------------------------------

type LlmNamedSources = Parameters<typeof LLMModule.fromModelName>[0];

let llm: LLMModule | null = null;
let llmBusy = false;
let llmRegistered = false;

function registerLlm(): void {
  if (llmRegistered) return;
  llmRegistered = true;
  orchestrator.register({
    key: 'llm',
    weight: 'heavy', // sub-1B quantized, but peak RAM unpublished (R3 gate)
    isBusy: () => llmBusy,
    async load() {
      llm = await LLMModule.fromModelName(manifestEntry('llm').config as LlmNamedSources);
    },
    async unload() {
      llm?.delete();
      llm = null;
    },
  });
}

async function extractionContext(sourceKind: 'voice' | 'receipt'): Promise<ExtractionContext> {
  const { currency, locale } = useSettingsStore.getState().settings;
  const db = await getDb();
  const result = await db.execute(
    'SELECT id, name, color_key, is_default, sort_order FROM categories ORDER BY sort_order'
  );
  const categories: Category[] = (result.rows ?? []).map((row) => ({
    id: String(row.id),
    name: String(row.name),
    colorKey: String(row.color_key),
    isDefault: Number(row.is_default) === 1,
    sortOrder: Number(row.sort_order),
  }));
  return {
    currency,
    locale,
    today: new Date().toISOString().slice(0, 10),
    categories,
    sourceKind,
  };
}

/** Run the LLM once and validate/repair its output against the schema. */
async function runExtraction(
  sourceText: string,
  context: ExtractionContext
): Promise<ExpenseProposal | null> {
  const module = llm;
  if (!module) {
    throw new VaultNoteError('MODEL_MISSING', 'Extraction model failed to load');
  }
  const messages = buildExpenseExtractionMessages(sourceText, context);
  llmBusy = true;
  try {
    const raw = await module.generate(messages);
    const extraction = fixAndValidateStructuredOutput(raw, expenseExtractionSchema);
    return toExpenseProposal(extraction, sourceText, context);
  } finally {
    llmBusy = false;
  }
}

/**
 * Detect a spending mention in a confirmed transcript and propose a
 * structured expense (FR-026). Returns null when the text contains no
 * spending event. Structured output is prompt-based → retry once before
 * failing (research.md R2).
 */
export async function detectExpense(transcript: string): Promise<ExpenseProposal | null> {
  if (!transcript.trim()) return null;
  registerLlm();
  const context = await extractionContext('voice');

  return orchestrator.withModel('llm', async () => {
    try {
      return await runExtraction(transcript, context);
    } catch (firstError) {
      try {
        return await runExtraction(transcript, context);
      } catch {
        throw VaultNoteError.wrap(
          firstError,
          'INFERENCE_FAILED',
          'Expense extraction produced no valid result'
        );
      }
    }
  });
}
