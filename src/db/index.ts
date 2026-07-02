/**
 * op-sqlite bootstrap + migration runner (data-model.md "SQLite Schema").
 *
 * The database holds structured/financial data and the derived note index;
 * note CONTENT lives in the Markdown vault (Constitution Principle II).
 */
import { open, type DB } from '@op-engineering/op-sqlite';

import { VaultNoteError } from '@/lib/errors';

import { migrations } from './migrations';

export const DB_NAME = 'vaultnote.db';

let instance: DB | null = null;
let ready: Promise<DB> | null = null;

/** Open (once) and migrate the database. Safe to call from anywhere. */
export function getDb(): Promise<DB> {
  if (!ready) {
    ready = bootstrap().catch((error) => {
      // Allow a retry on next call instead of caching the failure forever.
      ready = null;
      throw error;
    });
  }
  return ready;
}

async function bootstrap(): Promise<DB> {
  const db = open({ name: DB_NAME });
  await db.execute('PRAGMA journal_mode = WAL');
  await db.execute('PRAGMA foreign_keys = ON');
  await runMigrations(db);
  instance = db;
  return db;
}

async function runMigrations(db: DB): Promise<void> {
  await db.execute(
    `CREATE TABLE IF NOT EXISTS schema_migrations (
       version    INTEGER PRIMARY KEY,
       name       TEXT NOT NULL,
       applied_at TEXT NOT NULL
     )`
  );

  const result = await db.execute('SELECT COALESCE(MAX(version), 0) AS v FROM schema_migrations');
  const current = Number(result.rows?.[0]?.v ?? 0);

  for (const migration of migrations) {
    if (migration.version <= current) continue;
    // Explicit BEGIN/COMMIT so migration.up can keep using db.execute directly.
    await db.execute('BEGIN');
    try {
      await migration.up(db);
      await db.execute(
        'INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)',
        [migration.version, migration.name, new Date().toISOString()]
      );
      await db.execute('COMMIT');
    } catch (error) {
      await db.execute('ROLLBACK').catch(() => undefined);
      throw VaultNoteError.wrap(
        error,
        'VALIDATION',
        `Database migration ${migration.version} (${migration.name}) failed`
      );
    }
  }
}

/** Test/lifecycle hook: close and forget the cached connection. */
export function closeDb(): void {
  instance?.close();
  instance = null;
  ready = null;
}
