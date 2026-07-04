/** Notes list state (US1). NoteService (T020) is the only writer. */
import { create } from 'zustand';

import type { NoteFilter, NoteMeta, NoteSort } from '@/types';

type LoadStatus = 'idle' | 'loading' | 'ready' | 'error';

interface NotesState {
  notes: NoteMeta[];
  status: LoadStatus;
  filter: NoteFilter;
  sort: NoteSort;
  /** Externally deleted notes awaiting user acknowledgment (reconciler). */
  externallyDeleted: NoteMeta[];
  setNotes: (notes: NoteMeta[]) => void;
  setStatus: (status: LoadStatus) => void;
  setFilter: (filter: NoteFilter) => void;
  setSort: (sort: NoteSort) => void;
  setExternallyDeleted: (notes: NoteMeta[]) => void;
}

export const useNotesStore = create<NotesState>((set) => ({
  notes: [],
  status: 'idle',
  filter: {},
  sort: 'updated',
  externallyDeleted: [],
  setNotes: (notes) => set({ notes, status: 'ready' }),
  setStatus: (status) => set({ status }),
  setFilter: (filter) => set({ filter }),
  setSort: (sort) => set({ sort }),
  setExternallyDeleted: (externallyDeleted) => set({ externallyDeleted }),
}));
