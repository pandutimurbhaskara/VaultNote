/**
 * DEV-ONLY model bootstrap (T017): fetches manifest models directly through
 * the resource fetcher so the AI user stories (US2/US3/US5) are developable
 * before the full consent-gated ModelManagerService (US6, T055) ships.
 *
 * The production path replaces this at T057; nothing imports this module in
 * release builds (guarded by __DEV__).
 */
import { ExpoResourceFetcher } from 'react-native-executorch-expo-resource-fetcher';

import { MODEL_MANIFEST, type ModelManifestEntry } from './model-manifest';

export interface DevBootstrapProgress {
  entry: ModelManifestEntry;
  /** 0–1 within the current entry. */
  progress: number;
  index: number;
  total: number;
}

export async function devBootstrapModels(
  onProgress?: (update: DevBootstrapProgress) => void
): Promise<void> {
  if (!__DEV__) {
    throw new Error('devBootstrapModels must never run in production builds');
  }
  for (const [index, entry] of MODEL_MANIFEST.entries()) {
    await ExpoResourceFetcher.fetch(
      (progress: number) =>
        onProgress?.({ entry, progress, index, total: MODEL_MANIFEST.length }),
      ...entry.sources
    );
  }
}

export async function devListDownloadedModels(): Promise<string[]> {
  return ExpoResourceFetcher.listDownloadedModels();
}
