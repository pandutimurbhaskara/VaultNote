/**
 * HITL guardrail tests (T035, Principle III, SC-009): AI proposals reach
 * storage ONLY through commitProposal, atomically — and discarding a
 * proposal leaves both stores untouched.
 */
import { closeDb, getDb } from '@/db';
import * as ExpenseService from '@/services/expense-service';
import { useProposalStore } from '@/stores/proposal';
import { listNoteFiles } from '@/vault/vault-fs';
import { __resetFileSystem } from '../mocks/expo-file-system';

beforeEach(() => {
  __resetFileSystem();
  closeDb();
  useProposalStore.getState().reset();
});

const FOOD_CATEGORY = '01920000-0000-7000-8000-000000000001';

async function count(table: string): Promise<number> {
  const db = await getDb();
  const result = await db.execute(`SELECT COUNT(*) AS c FROM ${table}`);
  return Number(result.rows[0].c);
}

describe('commitProposal atomicity', () => {
  it('persists note + expense + items together on approve', async () => {
    await getDb();
    const expense = await ExpenseService.commitProposal({
      expense: {
        categoryId: FOOD_CATEGORY,
        merchant: 'Warung Padang',
        total: 45_000,
        currency: 'IDR',
        spentAt: '2026-07-26',
        source: 'voice',
        items: [{ description: 'nasi rendang', quantity: 1, amount: 45_000 }],
      },
      note: { title: 'Lunch', body: 'lunch at Warung Padang 45.000', source: 'voice' },
    });

    expect(expense.noteId).not.toBeNull();
    await expect(count('notes')).resolves.toBe(1);
    await expect(count('expenses')).resolves.toBe(1);
    await expect(count('expense_items')).resolves.toBe(1);
    expect(listNoteFiles()).toHaveLength(1);
  });

  it('rolls back EVERYTHING (including the note file) when the tx fails', async () => {
    await getDb();
    await expect(
      ExpenseService.commitProposal({
        expense: {
          categoryId: 'nonexistent-category', // FK violation on expense insert
          total: 45_000,
          currency: 'IDR',
          spentAt: '2026-07-26',
          source: 'voice',
        },
        note: { title: 'Lunch', body: 'x', source: 'voice' },
      })
    ).rejects.toThrow();

    await expect(count('notes')).resolves.toBe(0);
    await expect(count('expenses')).resolves.toBe(0);
    expect(listNoteFiles()).toHaveLength(0); // file rolled back too
  });

  it('rejects item/total mismatches without persisting anything (VALIDATION)', async () => {
    await getDb();
    await expect(
      ExpenseService.commitProposal({
        expense: {
          categoryId: FOOD_CATEGORY,
          total: 50_000,
          currency: 'IDR',
          spentAt: '2026-07-26',
          source: 'receipt',
          items: [{ description: 'coffee', quantity: 2, amount: 20_000 }], // Σ=40k ≠ 50k
        },
        note: { title: 'Receipt', body: 'x', source: 'receipt' },
      })
    ).rejects.toMatchObject({ code: 'VALIDATION' });

    await expect(count('notes')).resolves.toBe(0);
    await expect(count('expenses')).resolves.toBe(0);
    expect(listNoteFiles()).toHaveLength(0);
  });

  it('links an existing note instead of creating one (voice flow)', async () => {
    const db = await getDb();
    await db.execute(
      `INSERT INTO notes (id, file_name, title, source, content_hash, created_at, updated_at)
       VALUES ('n1', 'a.md', 'Lunch', 'voice', 'hash', 'now', 'now')`
    );

    const expense = await ExpenseService.commitProposal({
      expense: {
        categoryId: FOOD_CATEGORY,
        total: 45_000,
        currency: 'IDR',
        spentAt: '2026-07-26',
        source: 'voice',
      },
      existingNoteId: 'n1',
    });

    expect(expense.noteId).toBe('n1');
    await expect(count('notes')).resolves.toBe(1); // no extra note created
  });
});

describe('proposal discard paths (cancel/reject/app death)', () => {
  it('reset() clears every trace of the in-flight proposal', () => {
    const store = useProposalStore.getState();
    store.setStage('expense_review');
    store.setTranscript({ text: 'lunch 45 ribu', language: 'id', confidence: 0.9, durationMs: 3000 });
    store.setExpense({
      merchant: 'Warung',
      total: 45_000,
      currency: 'IDR',
      spentAt: '2026-07-26',
      suggestedCategoryId: FOOD_CATEGORY,
      items: [],
      confidence: 0.8,
      sourceText: 'lunch 45 ribu',
      sourceKind: 'voice',
    });
    store.setLinkedNoteId('n1');

    store.reset();

    const after = useProposalStore.getState();
    expect(after.stage).toBe('idle');
    expect(after.transcript).toBeNull();
    expect(after.expense).toBeNull();
    expect(after.linkedNoteId).toBeNull();
  });

  it('a discarded proposal never touched the database', async () => {
    await getDb();
    // Simulate the full pre-approve flow: proposal exists in memory only.
    useProposalStore.getState().setExpense({
      merchant: 'Warung',
      total: 45_000,
      currency: 'IDR',
      spentAt: '2026-07-26',
      suggestedCategoryId: FOOD_CATEGORY,
      items: [],
      confidence: 0.8,
      sourceText: 'x',
      sourceKind: 'voice',
    });
    useProposalStore.getState().reset(); // decline / kill

    await expect(count('expenses')).resolves.toBe(0);
    await expect(count('notes')).resolves.toBe(0);
    expect(listNoteFiles()).toHaveLength(0);
  });
});
