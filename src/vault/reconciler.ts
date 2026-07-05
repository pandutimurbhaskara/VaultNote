/**
 * Vault ↔ SQLite reconciler (T021; data-model.md "Reconciliation", FR-003).
 *
 * The Markdown files are the source of truth for note content. On every app
 * launch/foreground this scan repairs any divergence:
 *  - new file on disk            → adopt into the index (generating
 *    frontmatter when missing/corrupt — spec edge case "externally modified")
 *  - changed content hash        → refresh index row + re-queue embedding
 *  - file gone                   → soft-delete row, drop embeddings, clear
 *    expense links; surfaced to the user for acknowledgment
 *  - stale `.tmp-` files         → swept (interrupted writes)
 *  - reappeared soft-deleted file → restored
 */
import type { DB } from '@op-engineering/op-sqlite';

import { getDb } from '@/db';
import { sha256 } from '@/lib/hash';
import {
  deriveTitle,
  enqueueEmbedding,
  inTransaction,
  normalizeTags,
  replaceTags,
} from '@/services/note-service';
import type { NoteMeta, NoteSource, ReconcileReport } from '@/types';

import { parseNote, serializeNote, type NoteFrontmatter } from './frontmatter';
import { newNoteId } from './naming';
import { cleanupTempFiles, listNoteFiles, readNoteFile, writeNoteFile } from './vault-fs';

interface IndexRow {
  id: string;
  file_name: string;
  content_hash: string;
  deleted_at: string | null;
}

export async function reconcile(): Promise<ReconcileReport> {
  const db = await getDb();
  const report: ReconcileReport = { adopted: 0, updated: 0, externallyDeleted: [], repaired: 0 };

  report.repaired += cleanupTempFiles();

  const result = await db.execute('SELECT id, file_name, content_hash, deleted_at FROM notes');
  const rowsByFileName = new Map<string, IndexRow>();
  for (const raw of result.rows ?? []) {
    const row = raw as unknown as IndexRow;
    rowsByFileName.set(row.file_name, row);
  }

  const seen = new Set<string>();
  for (const file of listNoteFiles()) {
    seen.add(file.name);
    const raw = await readNoteFile(file.name);
    const hash = await sha256(raw);
    const row = rowsByFileName.get(file.name);

    if (!row) {
      await adoptFile(db, file.name, raw, hash);
      report.adopted += 1;
    } else if (row.deleted_at !== null) {
      await refreshRow(db, row.id, file.name, raw, hash, { restore: true });
      report.repaired += 1;
    } else if (row.content_hash !== hash) {
      await refreshRow(db, row.id, file.name, raw, hash, { restore: false });
      report.updated += 1;
    }
  }

  for (const row of rowsByFileName.values()) {
    if (seen.has(row.file_name) || row.deleted_at !== null) continue;
    const meta = await softDeleteRow(db, row.id);
    if (meta) report.externallyDeleted.push(meta);
  }

  return report;
}

/** New file on disk: index it, generating identity when frontmatter is bad. */
async function adoptFile(db: DB, fileName: string, raw: string, hash: string): Promise<void> {
  const nowIso = new Date().toISOString();
  const parsed = parseNote(raw);
  let frontmatter = parsed.frontmatter;
  let contentHash = hash;

  const idTaken =
    frontmatter !== null &&
    ((await db.execute('SELECT 1 FROM notes WHERE id = ?', [frontmatter.id])).rows?.length ?? 0) > 0;

  if (!frontmatter || idTaken) {
    // Missing/corrupt frontmatter, or a copied file re-using an existing id:
    // give the file a fresh identity, preserving its content.
    const body = parsed.body;
    frontmatter = {
      id: newNoteId(),
      title: deriveTitle(undefined, body),
      created: nowIso,
      updated: nowIso,
      tags: [],
      source: 'manual' as NoteSource,
    } satisfies NoteFrontmatter;
    const rewritten = serializeNote(frontmatter, body);
    await writeNoteFile(fileName, rewritten);
    contentHash = await sha256(rewritten);
  }

  const fm = frontmatter;
  const tags = normalizeTags(fm.tags);
  await inTransaction(db, async () => {
    await db.execute(
      `INSERT INTO notes (id, file_name, title, source, content_hash, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [fm.id, fileName, fm.title || deriveTitle(undefined, parsed.body), fm.source, contentHash, fm.created, fm.updated]
    );
    await replaceTags(db, fm.id, tags);
    await enqueueEmbedding(db, fm.id, fm.updated);
  });
}

/** Existing row whose file changed externally (or reappeared): refresh. */
async function refreshRow(
  db: DB,
  id: string,
  fileName: string,
  raw: string,
  hash: string,
  options: { restore: boolean }
): Promise<void> {
  const nowIso = new Date().toISOString();
  const { frontmatter, body } = parseNote(raw);
  const title = frontmatter?.title || deriveTitle(undefined, body);
  const updatedAt = frontmatter?.updated ?? nowIso;
  const tags = normalizeTags(frontmatter?.tags ?? []);

  await inTransaction(db, async () => {
    await db.execute(
      `UPDATE notes SET title = ?, content_hash = ?, updated_at = ?, deleted_at = ${options.restore ? 'NULL' : 'deleted_at'}
       WHERE id = ?`,
      [title, hash, updatedAt, id]
    );
    await replaceTags(db, id, tags);
    await enqueueEmbedding(db, id, nowIso);
  });
}

/** File disappeared: soft-delete, drop derived data, clear expense links. */
async function softDeleteRow(db: DB, id: string): Promise<NoteMeta | null> {
  const nowIso = new Date().toISOString();
  const result = await db.execute(
    `SELECT n.id, n.file_name, n.title, n.source, n.created_at, n.updated_at,
            (SELECT GROUP_CONCAT(t.tag, ',') FROM note_tags t WHERE t.note_id = n.id) AS tags
     FROM notes n WHERE n.id = ?`,
    [id]
  );
  const row = result.rows?.[0];
  if (!row) return null;

  await inTransaction(db, async () => {
    // vec0 virtual table has no FK: clear embeddings before their chunks.
    await db.execute(
      'DELETE FROM chunk_embeddings WHERE chunk_id IN (SELECT id FROM note_chunks WHERE note_id = ?)',
      [id]
    );
    await db.execute('DELETE FROM note_chunks WHERE note_id = ?', [id]);
    await db.execute('DELETE FROM embedding_queue WHERE note_id = ?', [id]);
    await db.execute('UPDATE expenses SET note_id = NULL WHERE note_id = ?', [id]);
    await db.execute('UPDATE notes SET deleted_at = ? WHERE id = ?', [nowIso, id]);
  });

  return {
    id: String(row.id),
    fileName: String(row.file_name),
    title: String(row.title),
    source: String(row.source) as NoteSource,
    tags: row.tags ? String(row.tags).split(',') : [],
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}
