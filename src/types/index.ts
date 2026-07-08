/**
 * Shared domain types, mirroring specs/001-offline-ai-notes/data-model.md and
 * contracts/service-contracts.md. Amounts are integer minor units; dates and
 * timestamps are ISO 8601 strings.
 */

export type NoteId = string; // UUIDv7
export type ExpenseId = string; // UUIDv7
export type CategoryId = string; // UUIDv7
export type ISODate = string; // YYYY-MM-DD
export type ISODateTime = string;

export type NoteSource = 'voice' | 'receipt' | 'manual';

// ---------------------------------------------------------------------------
// Notes (vault files + SQLite index)
// ---------------------------------------------------------------------------

export interface NoteMeta {
  id: NoteId;
  fileName: string;
  title: string;
  source: NoteSource;
  tags: string[];
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
}

export interface Note extends NoteMeta {
  /** Markdown body (frontmatter excluded). */
  body: string;
}

export interface NoteFilter {
  tag?: string;
  titleQuery?: string;
}

export type NoteSort = 'updated' | 'created' | 'title';

export interface ReconcileReport {
  /** Files found on disk that had no index row (adopted into the index). */
  adopted: number;
  /** Files whose content hash changed externally (index refreshed). */
  updated: number;
  /** Index rows whose files disappeared (soft-deleted, pending user ack). */
  externallyDeleted: NoteMeta[];
  /** Rows repaired after a crashed write (file/db mismatch resolved). */
  repaired: number;
}

// ---------------------------------------------------------------------------
// Expenses
// ---------------------------------------------------------------------------

export interface ExpenseItem {
  id: string;
  description: string;
  quantity: number;
  /** Minor units (e.g. cents; whole rupiah). */
  amount: number;
  sortOrder: number;
}

export interface Expense {
  id: ExpenseId;
  noteId: NoteId | null;
  categoryId: CategoryId;
  merchant: string | null;
  /** Minor units. Must equal the sum of item amounts when items exist. */
  total: number;
  currency: string; // ISO 4217
  spentAt: ISODate;
  source: NoteSource;
  items: ExpenseItem[];
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
}

export interface ExpenseInput {
  categoryId: CategoryId;
  merchant?: string | null;
  total: number;
  currency: string;
  spentAt: ISODate;
  source: NoteSource;
  noteId?: NoteId | null;
  items?: Omit<ExpenseItem, 'id' | 'sortOrder'>[];
}

export interface Category {
  id: CategoryId;
  name: string;
  /** Pastel token key; resolved via ThemeTokens.categoryColors. */
  colorKey: string;
  isDefault: boolean;
  sortOrder: number;
}

export interface CategoryInput {
  id?: CategoryId;
  name: string;
  colorKey: string;
  sortOrder?: number;
}

export interface AnalyticsSummary {
  total: number;
  currency: string;
  byCategory: { categoryId: CategoryId; total: number; count: number }[];
  trend: { date: ISODate; total: number }[];
}

export interface AnalyticsPeriod {
  from: ISODate;
  to: ISODate;
}

// ---------------------------------------------------------------------------
// AI proposals (transient, in-memory ONLY — Constitution Principle III)
// ---------------------------------------------------------------------------

export interface TranscriptProposal {
  text: string;
  language: 'en' | 'id';
  /** 0–1; low values trigger the review-screen warning banner. */
  confidence: number;
  durationMs: number;
}

export interface ExpenseProposalItem {
  description: string;
  quantity: number;
  amount: number;
}

export interface ExpenseProposal {
  merchant: string | null;
  total: number | null;
  currency: string;
  spentAt: ISODate | null;
  suggestedCategoryId: CategoryId | null;
  items: ExpenseProposalItem[];
  confidence: number;
  /** Raw source text (transcript or OCR) shown in the review UI. */
  sourceText: string;
  sourceKind: 'voice' | 'receipt';
}

/** A proposal the user has reviewed/edited and explicitly approved. */
export interface ConfirmedExpenseProposal {
  expense: ExpenseInput;
  /** Note to link; created in the same transaction when body is provided. */
  note?: { title: string; body: string; tags?: string[]; source: NoteSource };
  existingNoteId?: NoteId;
}

export interface OcrResult {
  text: string;
  blocks: { text: string; score: number }[];
}

// ---------------------------------------------------------------------------
// AI models & search
// ---------------------------------------------------------------------------

export type ModelKey = 'stt' | 'vad' | 'llm' | 'embedding' | 'ocr-detector' | 'ocr-recognizer';

export type ModelStatus = 'not_installed' | 'downloading' | 'installed' | 'error';

export interface AiModelInfo {
  key: ModelKey;
  name: string;
  version: string;
  downloadUrl: string;
  sizeBytes: number;
  sha256: string;
  status: ModelStatus;
  installedAt: ISODateTime | null;
}

export interface SearchHit {
  note: NoteMeta;
  snippet: string;
  /** Higher is better (cosine similarity). */
  score: number;
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

export interface AppSettings {
  currency: string; // ISO 4217, e.g. 'IDR'
  locale: string; // BCP 47, e.g. 'id-ID'
  themeMode: 'system' | 'light' | 'dark';
  /** Whisper decode language — the runtime cannot auto-detect (v0.9.x). */
  sttLanguage: 'en' | 'id';
}
