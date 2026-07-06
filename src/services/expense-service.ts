/**
 * ExpenseService (US2/US3/US4) — implements
 * contracts/service-contracts.md#ExpenseService.
 *
 * `commitProposal` is the ONLY path from an AI expense proposal to storage
 * (Principle III): note file + note rows + expense + items land in ONE
 * transaction; any failure rolls everything back (and removes the file), so
 * partially confirmed data can never persist.
 */
import type { DB } from '@op-engineering/op-sqlite';

import { uuidv7 } from '@/lib/ids';
import { getDb } from '@/db';
import { VaultNoteError } from '@/lib/errors';
import type {
  Category,
  CategoryId,
  CategoryInput,
  ConfirmedExpenseProposal,
  Expense,
  ExpenseId,
  ExpenseInput,
  ISODate,
  NoteSource,
} from '@/types';

import {
  inTransaction,
  insertNoteRows,
  prepareNote,
} from './note-service';
import { deleteNoteFile, writeNoteFile } from '@/vault/vault-fs';

export const OTHER_CATEGORY_ID = '01920000-0000-7000-8000-000000000008';

export interface ExpenseFilter {
  categoryId?: CategoryId;
  from?: ISODate;
  to?: ISODate;
}

// ---------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------

export async function list(filter?: ExpenseFilter): Promise<Expense[]> {
  const db = await getDb();
  const where: string[] = ['1=1'];
  const params: (string | number)[] = [];
  if (filter?.categoryId) {
    where.push('e.category_id = ?');
    params.push(filter.categoryId);
  }
  if (filter?.from) {
    where.push('e.spent_at >= ?');
    params.push(filter.from);
  }
  if (filter?.to) {
    where.push('e.spent_at <= ?');
    params.push(filter.to);
  }

  const result = await db.execute(
    `SELECT * FROM expenses e WHERE ${where.join(' AND ')} ORDER BY e.spent_at DESC, e.created_at DESC`,
    params
  );
  const expenses = (result.rows ?? []).map(rowToExpense);
  if (expenses.length === 0) return expenses;

  const ids = expenses.map((expense) => expense.id);
  const itemsResult = await db.execute(
    `SELECT * FROM expense_items WHERE expense_id IN (${ids.map(() => '?').join(',')})
     ORDER BY sort_order`,
    ids
  );
  const byExpense = new Map<string, Expense>(expenses.map((expense) => [expense.id, expense]));
  for (const row of itemsResult.rows ?? []) {
    byExpense.get(String(row.expense_id))?.items.push({
      id: String(row.id),
      description: String(row.description),
      quantity: Number(row.quantity),
      amount: Number(row.amount),
      sortOrder: Number(row.sort_order),
    });
  }
  return expenses;
}

export async function categories(): Promise<Category[]> {
  const db = await getDb();
  const result = await db.execute(
    'SELECT id, name, color_key, is_default, sort_order FROM categories ORDER BY sort_order'
  );
  return (result.rows ?? []).map((row) => ({
    id: String(row.id),
    name: String(row.name),
    colorKey: String(row.color_key),
    isDefault: Number(row.is_default) === 1,
    sortOrder: Number(row.sort_order),
  }));
}

// ---------------------------------------------------------------------------
// Mutations
// ---------------------------------------------------------------------------

export async function create(input: ExpenseInput): Promise<Expense> {
  validateInput(input);
  const db = await getDb();
  const expense = buildExpense(input);
  await inTransaction(db, async () => {
    await insertExpenseRows(db, expense);
  });
  return expense;
}

export async function update(id: ExpenseId, patch: Partial<ExpenseInput>): Promise<Expense> {
  const db = await getDb();
  const existing = (await list()).find((expense) => expense.id === id);
  if (!existing) {
    throw new VaultNoteError('VALIDATION', `Expense ${id} not found`, { recoverable: false });
  }
  const merged: ExpenseInput = {
    categoryId: patch.categoryId ?? existing.categoryId,
    merchant: patch.merchant !== undefined ? patch.merchant : existing.merchant,
    total: patch.total ?? existing.total,
    currency: patch.currency ?? existing.currency,
    spentAt: patch.spentAt ?? existing.spentAt,
    source: patch.source ?? existing.source,
    noteId: patch.noteId !== undefined ? patch.noteId : existing.noteId,
    items:
      patch.items ??
      existing.items.map(({ description, quantity, amount }) => ({ description, quantity, amount })),
  };
  validateInput(merged);

  const nowIso = new Date().toISOString();
  await inTransaction(db, async () => {
    await db.execute(
      `UPDATE expenses SET category_id = ?, merchant = ?, total = ?, currency = ?, spent_at = ?,
              note_id = ?, updated_at = ? WHERE id = ?`,
      [
        merged.categoryId,
        merged.merchant ?? null,
        merged.total,
        merged.currency,
        merged.spentAt,
        merged.noteId ?? null,
        nowIso,
        id,
      ]
    );
    await db.execute('DELETE FROM expense_items WHERE expense_id = ?', [id]);
    for (const item of buildItems(merged.items ?? [])) {
      await db.execute(
        `INSERT INTO expense_items (id, expense_id, description, quantity, amount, sort_order)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [item.id, id, item.description, item.quantity, item.amount, item.sortOrder]
      );
    }
  });

  return {
    ...existing,
    ...merged,
    merchant: merged.merchant ?? null,
    noteId: merged.noteId ?? null,
    updatedAt: nowIso,
    items: buildItems(merged.items ?? []),
  };
}

export async function remove(id: ExpenseId): Promise<void> {
  const db = await getDb();
  await db.execute('DELETE FROM expenses WHERE id = ?', [id]); // items cascade
}

/**
 * Persist a user-APPROVED proposal: expense + items + (optionally) the linked
 * note, atomically (FR-011/FR-026).
 */
export async function commitProposal(proposal: ConfirmedExpenseProposal): Promise<Expense> {
  validateInput(proposal.expense);
  const db = await getDb();

  const prepared = proposal.note ? await prepareNote(proposal.note) : null;
  const noteId = prepared?.note.id ?? proposal.existingNoteId ?? null;
  const expense = buildExpense({ ...proposal.expense, noteId });

  if (prepared) {
    await writeNoteFile(prepared.note.fileName, prepared.content);
  }
  try {
    await inTransaction(db, async () => {
      if (prepared) {
        await insertNoteRows(db, prepared);
      }
      await insertExpenseRows(db, expense);
    });
  } catch (error) {
    // All-or-nothing: a failed commit must not leave the note file behind.
    if (prepared) {
      try {
        deleteNoteFile(prepared.note.fileName);
      } catch {
        // reconciler adopts the orphan on next scan; still fail the commit
      }
    }
    throw error;
  }
  return expense;
}

// ---------------------------------------------------------------------------
// Categories (FR-011 suggested category management)
// ---------------------------------------------------------------------------

export async function upsertCategory(input: CategoryInput): Promise<Category> {
  const db = await getDb();
  const name = input.name.trim();
  if (!name) throw new VaultNoteError('VALIDATION', 'Category name is required');

  if (input.id) {
    await db.execute('UPDATE categories SET name = ?, color_key = ?, sort_order = COALESCE(?, sort_order) WHERE id = ?', [
      name,
      input.colorKey,
      input.sortOrder ?? null,
      input.id,
    ]);
    const all = await categories();
    return all.find((category) => category.id === input.id)!;
  }

  const id = uuidv7();
  const sortOrder =
    input.sortOrder ?? ((await categories()).reduce((max, c) => Math.max(max, c.sortOrder), 0) + 1);
  await db.execute(
    'INSERT INTO categories (id, name, color_key, is_default, sort_order) VALUES (?, ?, ?, 0, ?)',
    [id, name, input.colorKey, sortOrder]
  );
  return { id, name, colorKey: input.colorKey, isDefault: false, sortOrder };
}

/** `Other` is undeletable; existing expenses move to `reassignTo`. */
export async function deleteCategory(id: CategoryId, reassignTo: CategoryId): Promise<void> {
  if (id === OTHER_CATEGORY_ID) {
    throw new VaultNoteError('VALIDATION', 'The Other category cannot be deleted');
  }
  if (id === reassignTo) {
    throw new VaultNoteError('VALIDATION', 'Cannot reassign a category to itself');
  }
  const db = await getDb();
  await inTransaction(db, async () => {
    await db.execute('UPDATE expenses SET category_id = ? WHERE category_id = ?', [reassignTo, id]);
    await db.execute('DELETE FROM categories WHERE id = ?', [id]);
  });
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function validateInput(input: ExpenseInput): void {
  if (!Number.isInteger(input.total) || input.total <= 0) {
    throw new VaultNoteError('VALIDATION', 'Expense total must be a positive amount');
  }
  if (input.items && input.items.length > 0) {
    const sum = input.items.reduce(
      (acc, item) => acc + Math.round(item.amount * (item.quantity || 1)),
      0
    );
    if (sum !== input.total) {
      // data-model.md: user resolves the mismatch in the review UI.
      throw new VaultNoteError('VALIDATION', 'Line items do not add up to the total');
    }
  }
}

function buildItems(items: NonNullable<ExpenseInput['items']>) {
  return items.map((item, index) => ({
    id: uuidv7(),
    description: item.description,
    quantity: item.quantity,
    amount: item.amount,
    sortOrder: index,
  }));
}

function buildExpense(input: ExpenseInput): Expense {
  const nowIso = new Date().toISOString();
  return {
    id: uuidv7(),
    noteId: input.noteId ?? null,
    categoryId: input.categoryId,
    merchant: input.merchant ?? null,
    total: input.total,
    currency: input.currency,
    spentAt: input.spentAt,
    source: input.source,
    items: buildItems(input.items ?? []),
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

async function insertExpenseRows(db: DB, expense: Expense): Promise<void> {
  await db.execute(
    `INSERT INTO expenses (id, note_id, category_id, merchant, total, currency, spent_at, source, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      expense.id,
      expense.noteId,
      expense.categoryId,
      expense.merchant,
      expense.total,
      expense.currency,
      expense.spentAt,
      expense.source,
      expense.createdAt,
      expense.updatedAt,
    ]
  );
  for (const item of expense.items) {
    await db.execute(
      `INSERT INTO expense_items (id, expense_id, description, quantity, amount, sort_order)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [item.id, expense.id, item.description, item.quantity, item.amount, item.sortOrder]
    );
  }
}

function rowToExpense(row: Record<string, unknown>): Expense {
  return {
    id: String(row.id),
    noteId: row.note_id ? String(row.note_id) : null,
    categoryId: String(row.category_id),
    merchant: row.merchant ? String(row.merchant) : null,
    total: Number(row.total),
    currency: String(row.currency),
    spentAt: String(row.spent_at),
    source: String(row.source) as NoteSource,
    items: [],
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}
