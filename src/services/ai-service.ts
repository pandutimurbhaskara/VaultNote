/**
 * AiService (US2/US3/US5) — on-device inference behind the contract in
 * contracts/service-contracts.md. All models run through the
 * ModelOrchestrator (Principle IV memory rules); NOTHING here persists —
 * every result is a transient proposal for a review screen (Principle III).
 */
import {
  LLMModule,
  OCRModule,
  SpeechToTextModule,
  fixAndValidateStructuredOutput,
  type SpeechToTextModelConfig,
  type VADConfig,
} from 'react-native-executorch';

import { ExpoResourceFetcher } from 'react-native-executorch-expo-resource-fetcher';

import { File as FsFile } from 'expo-file-system';

import { CAPTURE_SAMPLE_RATE, resampleLinear, startAudioCapture } from '@/ai/audio-capture';
import { decodeAudioFile } from '@/ai/audio-playback';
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
import type {
  Category,
  ExpenseProposal,
  ModelKey,
  OcrResult,
  TranscriptProposal,
} from '@/types';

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

/**
 * A finished mic recording, held IN MEMORY ONLY (proposal store) until the
 * flow ends — powers both transcription and the review screen's re-listen.
 * 16 kHz mono f32 ≈ 64 KB/s, so even minutes-long memos are small.
 */
export interface Recording {
  waveform: Float32Array;
  durationMs: number;
  /** ACTUAL capture rate; playback uses this, Whisper gets 16 kHz. */
  sampleRate: number;
  /** Max |sample| across the session; ~0 means the mic delivered silence. */
  peakLevel: number;
}

export interface RecordingSession {
  stop: () => Promise<Recording>;
  cancel: () => Promise<void>;
  durationMs: () => number;
}

/**
 * Record the mic (FR-006). The audio is written to a native WAV (gapless;
 * the JS event bridge drops chunks under load) and decoded straight back
 * into memory on stop — the temp file is deleted immediately, so the audio
 * only ever LIVES in memory once the session ends (Principle III).
 */
export async function startRecording(options?: {
  /** Live input level 0–1 per chunk (~10×/s) — drives the mic meter. */
  onLevel?: (level: number) => void;
}): Promise<RecordingSession> {
  let peakLevel = 0;

  const capture = await startAudioCapture((chunk) => {
    let chunkPeak = 0;
    for (let i = 0; i < chunk.length; i++) {
      const magnitude = Math.abs(chunk[i]);
      if (magnitude > chunkPeak) chunkPeak = magnitude;
    }
    if (chunkPeak > peakLevel) peakLevel = chunkPeak;
    options?.onLevel?.(chunkPeak);
  });

  return {
    durationMs: () => capture.durationMs(),
    async stop(): Promise<Recording> {
      const file = await capture.stop();
      if (!file.path) {
        throw new VaultNoteError('INFERENCE_FAILED', 'The recorder produced no audio file');
      }
      try {
        const decoded = await decodeAudioFile(file.path);
        return {
          waveform: decoded.waveform,
          durationMs: Math.round(decoded.durationMs),
          sampleRate: decoded.sampleRate,
          peakLevel,
        };
      } finally {
        deleteRecordingFile(file.path);
      }
    },
    async cancel(): Promise<void> {
      const file = await capture.stop();
      if (file.path) deleteRecordingFile(file.path);
    },
  };
}

function deleteRecordingFile(path: string): void {
  try {
    const file = new FsFile(path.startsWith('file://') ? path : `file://${path}`);
    if (file.exists) file.delete();
  } catch {
    // Cache-directory temp file; the OS reclaims it eventually.
  }
}

const SILENCE_PEAK = 0.003;

/**
 * Acquire a model and return its module, self-healing when the orchestrator
 * believes the model is loaded but the JS-side reference is gone (happens
 * after Metro Fast Refresh re-evaluates this module): force one
 * release+reload cycle before giving up.
 */
async function ensureModel<T>(key: ModelKey, get: () => T | null, label: string): Promise<T> {
  await orchestrator.acquire(key);
  let module = get();
  if (!module) {
    await orchestrator.release(key);
    await orchestrator.acquire(key);
    module = get();
  }
  if (!module) {
    throw new VaultNoteError('MODEL_MISSING', `${label} model failed to load`);
  }
  return module;
}

/**
 * One-shot Whisper transcription over a finished recording (FR-006) — the
 * library's primary, most reliable decode path. The caller shows a
 * "transcribing" screen while this runs; the result goes to the review gate
 * (FR-007). Nothing is persisted here.
 */
export async function transcribeRecording(
  recording: Recording,
  options: { language: 'en' | 'id' }
): Promise<TranscriptProposal> {
  if (recording.waveform.length === 0 || recording.peakLevel < SILENCE_PEAK) {
    throw new VaultNoteError(
      'VALIDATION',
      'No audio was captured — check that the microphone works and try again'
    );
  }

  registerStt();
  const module = await ensureModel('stt', () => stt, 'Speech-to-text');

  sttBusy = true;
  try {
    // Whisper strictly expects 16 kHz; repair any device-rate mismatch.
    const waveform = resampleLinear(recording.waveform, recording.sampleRate, CAPTURE_SAMPLE_RATE);
    const result = await module.transcribe(waveform, { language: options.language });
    const text = result.text.replace(/\s+/g, ' ').trim();
    return {
      text,
      language: options.language,
      // Whisper exposes no calibrated confidence; empty/very short output for
      // a non-trivial recording is the observable low-quality signal.
      confidence:
        text.length === 0 ? 0 : recording.durationMs > 3_000 && text.length < 5 ? 0.3 : 0.9,
      durationMs: recording.durationMs,
    };
  } catch (error) {
    throw VaultNoteError.wrap(error, 'INFERENCE_FAILED', 'Transcription failed');
  } finally {
    sttBusy = false;
  }
}

// ---------------------------------------------------------------------------
// Receipt OCR (T037, FR-009) — HEAVY: ~1.4 GB peak on Android (research R3);
// the orchestrator's exclusive slot guarantees it never co-resides with the
// LLM.
// ---------------------------------------------------------------------------

type OcrNamedSources = Parameters<typeof OCRModule.fromModelName>[0];

let ocrModule: OCRModule | null = null;
let ocrBusy = false;
let ocrRegistered = false;

function registerOcr(): void {
  if (ocrRegistered) return;
  ocrRegistered = true;
  orchestrator.register({
    key: 'ocr-detector',
    weight: 'heavy',
    isBusy: () => ocrBusy,
    async load() {
      ocrModule = await OCRModule.fromModelName(
        manifestEntry('ocr-detector').config as OcrNamedSources
      );
    },
    async unload() {
      ocrModule?.delete();
      ocrModule = null;
    },
  });
}

/**
 * On-device text extraction from a receipt image. Acquires the exclusive
 * heavy slot and RELEASES it immediately after — the LLM parse that usually
 * follows needs the memory (sequential pipeline, research.md R3).
 */
export async function ocr(imageUri: string): Promise<OcrResult> {
  registerOcr();
  try {
    return await orchestrator.withModel('ocr-detector', async () => {
      const module = await ensureModel('ocr-detector', () => ocrModule, 'Receipt OCR');
      ocrBusy = true;
      try {
        const detections = await module.forward(imageUri);
        // Reading order: top-to-bottom, then left-to-right.
        const ordered = [...detections].sort(
          (a, b) => a.bbox.y1 - b.bbox.y1 || a.bbox.x1 - b.bbox.x1
        );
        return {
          text: ordered.map((detection) => detection.text).join('\n'),
          blocks: ordered.map(({ text, score }) => ({ text, score })),
        };
      } finally {
        ocrBusy = false;
      }
    });
  } catch (error) {
    throw VaultNoteError.wrap(error, 'INFERENCE_FAILED', 'Receipt text extraction failed');
  }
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
  const module = await ensureModel('llm', () => llm, 'Extraction');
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

/** Structured output is prompt-based → retry once before failing (R2). */
async function extractWithRetry(
  sourceText: string,
  context: ExtractionContext
): Promise<ExpenseProposal | null> {
  return orchestrator.withModel('llm', async () => {
    try {
      return await runExtraction(sourceText, context);
    } catch (firstError) {
      try {
        return await runExtraction(sourceText, context);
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

/**
 * Detect a spending mention in a confirmed transcript and propose a
 * structured expense (FR-026). Returns null when the text contains no
 * spending event.
 */
export async function detectExpense(transcript: string): Promise<ExpenseProposal | null> {
  if (!transcript.trim()) return null;
  registerLlm();
  const context = await extractionContext('voice');
  return extractWithRetry(transcript, context);
}

const MIN_RECEIPT_TEXT_CHARS = 12;

/**
 * Receipt image → structured expense proposal (T038, FR-010): sequential
 * OCR → (heavy slot released) → LLM parse, per research.md R3 — the two
 * heavy models never co-reside. Throws VALIDATION on unreadable images so
 * the UI can offer manual entry (spec edge case).
 */
export async function parseReceipt(imageUri: string): Promise<ExpenseProposal> {
  const ocrResult = await ocr(imageUri); // exclusive slot, auto-released

  const text = ocrResult.text.trim();
  if (text.length < MIN_RECEIPT_TEXT_CHARS) {
    throw new VaultNoteError(
      'VALIDATION',
      'Could not read enough text from this image — try a clearer photo or enter the expense manually'
    );
  }

  registerLlm();
  const context = await extractionContext('receipt');
  const proposal = await extractWithRetry(text, context);
  if (!proposal) {
    // A receipt IS a spending record; "no expense found" means the model
    // failed to understand the OCR text.
    throw new VaultNoteError(
      'INFERENCE_FAILED',
      'Could not extract an expense from this receipt — you can enter it manually'
    );
  }
  return proposal;
}
