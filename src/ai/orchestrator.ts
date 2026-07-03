/**
 * ExecuTorch wiring + model memory orchestration (research.md R3).
 *
 * Constitution Principle IV caps peak inference RAM at <1.5 GB. OCR alone
 * peaks at ~1.4 GB on Android, so the orchestrator enforces ONE HEAVY MODEL
 * RESIDENT AT A TIME (llm, ocr); light models (embeddings ~140 MB, VAD ~2 MB,
 * whisper-tiny ~410 MB) may co-reside with at most one heavy model.
 *
 * Library constraints honored here (verified against v0.9.2):
 * - a model must NOT be deleted while generating → unload waits for idle;
 * - all inference runs natively with an async JS API, so this class only
 *   coordinates lifetimes, never blocks on compute.
 */
import { initExecutorch, cleanupExecutorch } from 'react-native-executorch';
import { ExpoResourceFetcher } from 'react-native-executorch-expo-resource-fetcher';

import { VaultNoteError } from '@/lib/errors';
import type { ModelKey } from '@/types';

let aiInitialized = false;

/** Call once at app start (root layout) before any model is used. */
export function initAi(): void {
  if (aiInitialized) return;
  initExecutorch({ resourceFetcher: ExpoResourceFetcher });
  aiInitialized = true;
}

/** Test/lifecycle hook. */
export function cleanupAi(): void {
  if (!aiInitialized) return;
  cleanupExecutorch();
  aiInitialized = false;
}

export type ModelWeight = 'heavy' | 'light';

export interface ManagedModel {
  key: ModelKey;
  weight: ModelWeight;
  /** Load weights into memory (module.load / hook equivalent). */
  load(): Promise<void>;
  /** Free the native memory (module.delete). Only called when idle. */
  unload(): Promise<void>;
  /** True while the model is generating; unload is deferred until false. */
  isBusy(): boolean;
}

const BUSY_POLL_MS = 100;
const BUSY_TIMEOUT_MS = 30_000;

export class ModelOrchestrator {
  private registry = new Map<ModelKey, ManagedModel>();
  private loaded = new Set<ModelKey>();
  /** Serializes all load/unload transitions to prevent races. */
  private queue: Promise<unknown> = Promise.resolve();

  register(model: ManagedModel): void {
    this.registry.set(model.key, model);
  }

  isLoaded(key: ModelKey): boolean {
    return this.loaded.has(key);
  }

  /**
   * Ensure `key` is loaded, first evicting any OTHER heavy model when `key`
   * itself is heavy. Returns after the model is ready for inference.
   */
  acquire(key: ModelKey): Promise<void> {
    return this.enqueue(async () => {
      const model = this.mustGet(key);
      if (this.loaded.has(key)) return;

      if (model.weight === 'heavy') {
        for (const otherKey of [...this.loaded]) {
          const other = this.mustGet(otherKey);
          if (other.weight === 'heavy') {
            await this.unloadIdle(other);
          }
        }
      }

      await model.load();
      this.loaded.add(key);
    });
  }

  /** Explicitly free one model (e.g. OCR right after a receipt scan). */
  release(key: ModelKey): Promise<void> {
    return this.enqueue(async () => {
      if (!this.loaded.has(key)) return;
      await this.unloadIdle(this.mustGet(key));
    });
  }

  /** Free everything (memory pressure, app background, model deletion). */
  releaseAll(): Promise<void> {
    return this.enqueue(async () => {
      for (const key of [...this.loaded]) {
        await this.unloadIdle(this.mustGet(key));
      }
    });
  }

  /** acquire → run → release in one call; release only for heavy models. */
  async withModel<T>(key: ModelKey, fn: () => Promise<T>): Promise<T> {
    await this.acquire(key);
    try {
      return await fn();
    } finally {
      if (this.mustGet(key).weight === 'heavy') {
        await this.release(key);
      }
    }
  }

  private async unloadIdle(model: ManagedModel): Promise<void> {
    const start = Date.now();
    while (model.isBusy()) {
      if (Date.now() - start > BUSY_TIMEOUT_MS) {
        throw new VaultNoteError(
          'INFERENCE_FAILED',
          `Model ${model.key} stayed busy; cannot free memory for the next model`
        );
      }
      await sleep(BUSY_POLL_MS);
    }
    await model.unload();
    this.loaded.delete(model.key);
  }

  private mustGet(key: ModelKey): ManagedModel {
    const model = this.registry.get(key);
    if (!model) {
      throw new VaultNoteError('MODEL_MISSING', `Model ${key} is not registered`, {
        recoverable: false,
      });
    }
    return model;
  }

  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const next = this.queue.then(operation, operation);
    // Keep the chain alive even when an operation rejects.
    this.queue = next.catch(() => undefined);
    return next;
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** App-wide singleton; services register their models on first use. */
export const orchestrator = new ModelOrchestrator();
