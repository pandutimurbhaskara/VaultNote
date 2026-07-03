/**
 * AI model manifest (research.md R2/R6, US6).
 *
 * Entries are derived from react-native-executorch's typed model registry, so
 * every URL is pinned to the library's release tag (`resolve/v0.9.0/...`) on
 * Software Mansion's HuggingFace — immutable and reproducible (FR-020).
 *
 * sha256 values are recorded into the ai_models table at first VERIFIED
 * download (T055, trust-on-first-download against the pinned revision);
 * `expectedSha256: null` here means "not yet pinned in code".
 *
 * Sizes are the documented model sizes (research-inputs.md / executorch docs
 * benchmarks) — used for the consent screen estimate; exact byte counts come
 * from ResourceFetcher.getFilesTotalSize at download time.
 */
import { models } from 'react-native-executorch';

import type { ModelKey } from '@/types';

export interface ModelManifestEntry {
  key: ModelKey;
  /** Human-readable name for the consent/management UI. */
  name: string;
  /** Purpose shown in the management screen. */
  purpose: 'transcription' | 'extraction' | 'search' | 'receipt-ocr';
  /** Library registry config — pass straight to the hook/module. */
  config: object;
  /** Remote resources this model needs (model + tokenizer files). */
  sources: string[];
  /** Registry pin (library release tag embedded in the URLs). */
  version: string;
  /** Documented approximate download size in bytes (consent estimate). */
  approxSizeBytes: number;
  expectedSha256: string | null;
  weight: 'heavy' | 'light';
}

const REGISTRY_VERSION = 'v0.9.0';

/** Extract every remote URL from a registry config object. */
function urlsOf(config: object): string[] {
  return Object.values(config).filter(
    (value): value is string => typeof value === 'string' && value.startsWith('https://')
  );
}

function entry(
  key: ModelKey,
  name: string,
  purpose: ModelManifestEntry['purpose'],
  config: object,
  approxSizeBytes: number,
  weight: 'heavy' | 'light'
): ModelManifestEntry {
  return {
    key,
    name,
    purpose,
    config,
    sources: urlsOf(config),
    version: REGISTRY_VERSION,
    approxSizeBytes,
    expectedSha256: null,
    weight,
  };
}

// Multilingual Whisper (language: 'en' | 'id' at transcribe time) + VAD.
const whisperTiny = models.speech_to_text.whisper_tiny({ backend: 'xnnpack' });
const fsmnVad = models.vad.fsmn_vad();
// Function-calling-specialized sub-1B LLM, 8da4w-quantized (~390 MB file).
const hammerQuantized = models.llm.hammer2_1_0_5b({ quant: true });
// 384-dim multilingual sentence embeddings (Indonesian covered), 126-token cap.
const miniLmMultilingual = models.text_embedding.paraphrase_multilingual_minilm_l12_v2();
// CRAFT detector + Latin CRNN recognizer (English/Indonesian receipts).
const craftLatin = models.ocr.craft({ language: 'en' });

export const MODEL_MANIFEST: ModelManifestEntry[] = [
  entry('stt', 'Whisper Tiny (multilingual)', 'transcription', whisperTiny, 151_000_000, 'light'),
  entry('vad', 'FSMN voice activity detector', 'transcription', fsmnVad, 2_000_000, 'light'),
  entry('llm', 'Hammer 2.1 0.5B (quantized)', 'extraction', hammerQuantized, 390_000_000, 'heavy'),
  entry(
    'embedding',
    'MiniLM multilingual embeddings',
    'search',
    miniLmMultilingual,
    397_000_000,
    'light'
  ),
  // The craft() config bundles detector + recognizer resources; we track it
  // under one user-facing "Receipt OCR" unit split across two ModelKeys is
  // unnecessary — detector key doubles as the unit key.
  entry('ocr-detector', 'Receipt OCR (CRAFT + CRNN Latin)', 'receipt-ocr', craftLatin, 46_000_000, 'heavy'),
];

export function manifestEntry(key: ModelKey): ModelManifestEntry {
  const found = MODEL_MANIFEST.find((item) => item.key === key);
  if (!found) {
    throw new Error(`No manifest entry for model key ${key}`);
  }
  return found;
}

/** Total documented size of everything (first-run consent screen). */
export function totalManifestSizeBytes(): number {
  return MODEL_MANIFEST.reduce((sum, item) => sum + item.approxSizeBytes, 0);
}
