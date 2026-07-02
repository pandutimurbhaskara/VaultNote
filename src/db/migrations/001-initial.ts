/**
 * Migration 001 — full initial schema from
 * specs/001-offline-ai-notes/data-model.md, plus the 8 default categories
 * (stable hardcoded ids so fresh installs are deterministic; `Other` is the
 * undeletable fallback for low-confidence AI category suggestions).
 *
 * chunk_embeddings uses sqlite-vec's vec0 with 384 dims =
 * paraphrase-multilingual-MiniLM-L12-v2 (research.md R2). Changing embedding
 * models requires a rebuild migration.
 */
import type { DB } from '@op-engineering/op-sqlite';

import type { Migration } from './index';

export const EMBEDDING_DIM = 384;

export const OTHER_CATEGORY_ID = '01920000-0000-7000-8000-000000000008';

export const DEFAULT_CATEGORIES: {
  id: string;
  name: string;
  colorKey: string;
  sortOrder: number;
}[] = [
  { id: '01920000-0000-7000-8000-000000000001', name: 'Food & Drink', colorKey: 'peach', sortOrder: 0 },
  { id: '01920000-0000-7000-8000-000000000002', name: 'Transport', colorKey: 'blue', sortOrder: 1 },
  { id: '01920000-0000-7000-8000-000000000003', name: 'Groceries', colorKey: 'mint', sortOrder: 2 },
  { id: '01920000-0000-7000-8000-000000000004', name: 'Shopping', colorKey: 'rose', sortOrder: 3 },
  { id: '01920000-0000-7000-8000-000000000005', name: 'Bills', colorKey: 'blue', sortOrder: 4 },
  { id: '01920000-0000-7000-8000-000000000006', name: 'Health', colorKey: 'mint', sortOrder: 5 },
  { id: '01920000-0000-7000-8000-000000000007', name: 'Entertainment', colorKey: 'rose', sortOrder: 6 },
  { id: OTHER_CATEGORY_ID, name: 'Other', colorKey: 'peach', sortOrder: 7 },
];

const STATEMENTS: string[] = [
  `CREATE TABLE notes (
     id            TEXT PRIMARY KEY,
     file_name     TEXT NOT NULL UNIQUE,
     title         TEXT NOT NULL,
     source        TEXT NOT NULL DEFAULT 'manual'
                   CHECK (source IN ('voice','receipt','manual')),
     content_hash  TEXT NOT NULL,
     created_at    TEXT NOT NULL,
     updated_at    TEXT NOT NULL,
     deleted_at    TEXT
   )`,

  `CREATE TABLE note_tags (
     note_id  TEXT NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
     tag      TEXT NOT NULL COLLATE NOCASE,
     PRIMARY KEY (note_id, tag)
   )`,
  `CREATE INDEX idx_note_tags_tag ON note_tags(tag)`,

  `CREATE TABLE categories (
     id         TEXT PRIMARY KEY,
     name       TEXT NOT NULL UNIQUE,
     color_key  TEXT NOT NULL,
     is_default INTEGER NOT NULL DEFAULT 0,
     sort_order INTEGER NOT NULL DEFAULT 0
   )`,

  `CREATE TABLE expenses (
     id           TEXT PRIMARY KEY,
     note_id      TEXT REFERENCES notes(id),
     category_id  TEXT NOT NULL REFERENCES categories(id),
     merchant     TEXT,
     total        INTEGER NOT NULL,
     currency     TEXT NOT NULL,
     spent_at     TEXT NOT NULL,
     source       TEXT NOT NULL CHECK (source IN ('voice','receipt','manual')),
     created_at   TEXT NOT NULL,
     updated_at   TEXT NOT NULL
   )`,
  `CREATE INDEX idx_expenses_spent_at ON expenses(spent_at)`,
  `CREATE INDEX idx_expenses_category ON expenses(category_id)`,

  `CREATE TABLE expense_items (
     id          TEXT PRIMARY KEY,
     expense_id  TEXT NOT NULL REFERENCES expenses(id) ON DELETE CASCADE,
     description TEXT NOT NULL,
     quantity    REAL NOT NULL DEFAULT 1,
     amount      INTEGER NOT NULL,
     sort_order  INTEGER NOT NULL DEFAULT 0
   )`,

  `CREATE TABLE note_chunks (
     id          INTEGER PRIMARY KEY,
     note_id     TEXT NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
     chunk_index INTEGER NOT NULL,
     text        TEXT NOT NULL,
     text_hash   TEXT NOT NULL,
     UNIQUE (note_id, chunk_index)
   )`,

  `CREATE VIRTUAL TABLE chunk_embeddings USING vec0(
     chunk_id INTEGER PRIMARY KEY,
     embedding float[${EMBEDDING_DIM}]
   )`,

  `CREATE TABLE embedding_queue (
     note_id   TEXT PRIMARY KEY REFERENCES notes(id) ON DELETE CASCADE,
     queued_at TEXT NOT NULL
   )`,

  `CREATE TABLE ai_models (
     key           TEXT PRIMARY KEY,
     name          TEXT NOT NULL,
     version       TEXT NOT NULL,
     download_url  TEXT NOT NULL,
     size_bytes    INTEGER NOT NULL,
     sha256        TEXT NOT NULL,
     status        TEXT NOT NULL DEFAULT 'not_installed'
                   CHECK (status IN ('not_installed','downloading','installed','error')),
     installed_at  TEXT
   )`,

  `CREATE TABLE settings (
     key   TEXT PRIMARY KEY,
     value TEXT NOT NULL
   )`,
];

export const migration001Initial: Migration = {
  version: 1,
  name: 'initial-schema',
  async up(db: DB): Promise<void> {
    for (const statement of STATEMENTS) {
      await db.execute(statement);
    }
    for (const category of DEFAULT_CATEGORIES) {
      await db.execute(
        `INSERT INTO categories (id, name, color_key, is_default, sort_order)
         VALUES (?, ?, ?, 1, ?)`,
        [category.id, category.name, category.colorKey, category.sortOrder]
      );
    }
    // Default settings (FR-014); Indonesian locale/currency per expected users.
    await db.execute(`INSERT INTO settings (key, value) VALUES ('currency', 'IDR'), ('locale', 'id-ID'), ('themeMode', 'system')`);
  },
};
