/** AI model install/readiness state (US6). ModelManager (T055) is the writer. */
import { create } from 'zustand';

import type { ModelKey, ModelStatus } from '@/types';

interface ModelsState {
  statuses: Partial<Record<ModelKey, ModelStatus>>;
  /** 0–1 per model while downloading. */
  progress: Partial<Record<ModelKey, number>>;
  setStatus: (key: ModelKey, status: ModelStatus) => void;
  setProgress: (key: ModelKey, progress: number) => void;
  /** True when every listed model is installed (gates AI entry points). */
  ready: (keys: ModelKey[]) => boolean;
}

export const useModelsStore = create<ModelsState>((set, get) => ({
  statuses: {},
  progress: {},
  setStatus: (key, status) =>
    set((state) => ({ statuses: { ...state.statuses, [key]: status } })),
  setProgress: (key, progress) =>
    set((state) => ({ progress: { ...state.progress, [key]: progress } })),
  ready: (keys) => keys.every((key) => get().statuses[key] === 'installed'),
}));
