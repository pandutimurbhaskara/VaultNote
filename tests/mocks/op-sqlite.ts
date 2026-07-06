/**
 * better-sqlite3-backed mock of @op-engineering/op-sqlite with the sqlite-vec
 * extension loaded — tests run against REAL SQLite (incl. the vec0 virtual
 * table from migration 001), just synchronously in-process.
 */
import Database from 'better-sqlite3';
import * as sqliteVec from 'sqlite-vec';

export interface QueryResult {
  rows: Record<string, unknown>[];
}

export interface DB {
  execute(sql: string, params?: unknown[]): Promise<QueryResult>;
  close(): void;
}

export function open(_options: { name: string }): DB {
  const db = new Database(':memory:');
  sqliteVec.load(db);

  return {
    async execute(sql: string, params: unknown[] = []): Promise<QueryResult> {
      const statement = db.prepare(sql);
      if (statement.reader) {
        return { rows: statement.all(...params) as Record<string, unknown>[] };
      }
      statement.run(...params);
      return { rows: [] };
    },
    close(): void {
      db.close();
    },
  };
}
