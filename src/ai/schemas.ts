/**
 * Zod schema for structured expense extraction (T028, FR-010/FR-026) and the
 * mapping from raw LLM output to an in-memory ExpenseProposal.
 *
 * The library's structured output is prompt-based + repaired
 * (fixAndValidateStructuredOutput), NOT constrained decoding — occasional
 * failures are expected; callers retry once and the review UI is the safety
 * net (Principle III).
 */
import { z } from 'zod';

import { toMinorUnits } from '@/lib/money';
import type { Category, ExpenseProposal } from '@/types';

export const expenseExtractionSchema = z.object({
  /** false when the text contains no spending event (FR-026 → null). */
  is_expense: z.boolean(),
  merchant: z.string().nullable(),
  /** Total in MAJOR units of the user currency (e.g. 45000 for Rp 45.000). */
  total: z.number().nullable(),
  /** ISO date YYYY-MM-DD or null when not mentioned. */
  date: z.string().nullable(),
  /** One of the provided category names, or null when unsure. */
  category: z.string().nullable(),
  items: z
    .array(
      z.object({
        description: z.string(),
        quantity: z.number().default(1),
        /** MAJOR units. */
        amount: z.number(),
      })
    )
    .default([]),
  /** Model's own 0–1 estimate; surfaced as the low-confidence banner. */
  confidence: z.number().min(0).max(1).default(0.5),
});

export type ExpenseExtraction = z.infer<typeof expenseExtractionSchema>;

export interface ExtractionContext {
  currency: string;
  locale: string;
  /** Today, ISO YYYY-MM-DD (relative-date resolution happens in-prompt). */
  today: string;
  categories: Category[];
  sourceKind: 'voice' | 'receipt';
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Map validated LLM output to the transient proposal the review screen edits. */
export function toExpenseProposal(
  extraction: ExpenseExtraction,
  sourceText: string,
  context: ExtractionContext
): ExpenseProposal | null {
  if (!extraction.is_expense) return null;

  const category = extraction.category
    ? context.categories.find(
        (candidate) => candidate.name.toLowerCase() === extraction.category?.toLowerCase()
      )
    : undefined;

  return {
    merchant: extraction.merchant?.trim() || null,
    total: extraction.total !== null ? toMinorUnits(extraction.total, context.currency) : null,
    currency: context.currency,
    spentAt: extraction.date && ISO_DATE.test(extraction.date) ? extraction.date : context.today,
    suggestedCategoryId: category?.id ?? null,
    items: extraction.items.map((item) => ({
      description: item.description,
      quantity: item.quantity > 0 ? item.quantity : 1,
      amount: toMinorUnits(item.amount, context.currency),
    })),
    confidence: extraction.confidence,
    sourceText,
    sourceKind: context.sourceKind,
  };
}
