/**
 * Extraction Proposal state machine (data-model.md, Constitution III).
 *
 * IN-MEMORY ONLY. Nothing here is ever persisted; the ONLY exits to storage
 * are the review screens calling NoteService.create / ExpenseService
 * .commitProposal after explicit user approval. reset() discards everything
 * (cancel, reject, app restart).
 */
import { create } from 'zustand';

import type { ExpenseProposal, TranscriptProposal } from '@/types';

export type ProposalStage =
  | 'idle'
  | 'recording'
  | 'transcribing'
  | 'transcript_review'
  | 'expense_detecting'
  | 'ocr'
  | 'llm_parsing'
  | 'expense_review';

interface ProposalState {
  stage: ProposalStage;
  transcript: TranscriptProposal | null;
  expense: ExpenseProposal | null;
  /** Note id created from a confirmed transcript, for linking the expense. */
  linkedNoteId: string | null;
  setStage: (stage: ProposalStage) => void;
  setTranscript: (transcript: TranscriptProposal | null) => void;
  setExpense: (expense: ExpenseProposal | null) => void;
  setLinkedNoteId: (noteId: string | null) => void;
  /** Discard the in-flight proposal entirely (cancel/reject/finish). */
  reset: () => void;
}

const INITIAL = {
  stage: 'idle' as ProposalStage,
  transcript: null,
  expense: null,
  linkedNoteId: null,
};

export const useProposalStore = create<ProposalState>((set) => ({
  ...INITIAL,
  setStage: (stage) => set({ stage }),
  setTranscript: (transcript) => set({ transcript }),
  setExpense: (expense) => set({ expense }),
  setLinkedNoteId: (linkedNoteId) => set({ linkedNoteId }),
  reset: () => set(INITIAL),
}));
