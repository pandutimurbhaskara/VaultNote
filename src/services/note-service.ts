/**
 * NoteService (US1, FR-001..005) — implements
 * contracts/service-contracts.md#NoteService.
 *
 * Dual-store write protocol (data-model.md, Constitution II): the Markdown
 * file settles FIRST (atomic temp-write + move), then the SQLite index
 * updates in one transaction. If the DB step fails the reconciler (T021)
 * repairs from the file on the next scan — the file is the source of truth
 * for note content.
 */
import type { DB } from '@op-engineering/op-sqlite';

import { getDb } from '@/db';
import { VaultNoteError } from '@/lib/errors';
import { sha256 } from '@/lib/hash';
import type { Note, NoteFilter, NoteId, NoteMeta, NoteSort, NoteSource } from '@/types';
import { serializeNote, parseNote, type NoteFrontmatter } from '@/vault/frontmatter';
import { newNoteId, noteFileName } from '@/vault/naming';
import { deleteNoteFile, readNoteFile, writeNoteFile } from '@/vault/vault-fs';

const MAX_TITLE_LENGTH = 200;
const MAX_TAGS = 20;

export interface CreateNoteInput {
  title?: string;
  body: string;
  tags?: string[];
  source?: NoteSource;
}

export interface UpdateNotePatch {
  title?: string;
  body?: string;
  tags?: string[];
}

export async function list(filter?: NoteFilter, sort: NoteSort = 'updated'): Promise<NoteMeta[]> {
  const db = await getDb();
  const where: string[] = ['n.deleted_at IS NULL'];
  const params: string[] = [];

  if (filter?.titleQuery) {
    where.push('n.title LIKE ? ESCAPE \'\\\'');
    params.push(`%${escapeLike(filter.titleQuery)}%`);
  }
  if (filter?.tag) {
    where.push('EXISTS (SELECT 1 FROM note_tags ft WHERE ft.note_id = n.id AND ft.tag = ?)');
    params.push(normalizeTag(filter.tag));
  }

  const orderBy =
    sort === 'title' ? 'n.title COLLATE NOCASE ASC' : sort === 'created' ? 'n.created_at DESC' : 'n.updated_at DESC';

  const result = await db.execute(
    `SELECT n.id, n.file_name, n.title, n.source, n.created_at, n.updated_at,
            (SELECT GROUP_CONCAT(t.tag, ',') FROM note_tags t WHERE t.note_id = n.id) AS tags
     FROM notes n
     WHERE ${where.join(' AND ')}
     ORDER BY ${orderBy}`,
    params
  );
  return (result.rows ?? []).map(rowToMeta);
}

export async function read(id: NoteId): Promise<Note> {
  const db = await getDb();
  const meta = await getMeta(db, id);
  const raw = await readNoteFile(meta.fileName);
  const { body } = parseNote(raw);
  return { ...meta, body };
}

export interface PreparedNote {
  note: Note;
  content: string;
  contentHash: string;
}

/** Build identity + file content for a new note (no I/O). */
export async function prepareNote(input: CreateNoteInput): Promise<PreparedNote> {
  const now = new Date();
  const nowIso = now.toISOString();
  const id = newNoteId();
  const title = deriveTitle(input.title, input.body);
  const tags = normalizeTags(input.tags ?? []);
  const source: NoteSource = input.source ?? 'manual';
  const fileName = noteFileName(title, id, now);

  const frontmatter: NoteFrontmatter = {
    id,
    title,
    created: nowIso,
    updated: nowIso,
    tags,
    source,
  };
  const content = serializeNote(frontmatter, input.body);
  return {
    note: { id, fileName, title, source, tags, createdAt: nowIso, updatedAt: nowIso, body: input.body },
    content,
    contentHash: await sha256(content),
  };
}

/** Index rows for a prepared note; caller owns the surrounding transaction. */
export async function insertNoteRows(db: DB, prepared: PreparedNote): Promise<void> {
  const { note, contentHash } = prepared;
  await db.execute(
    `INSERT INTO notes (id, file_name, title, source, content_hash, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [note.id, note.fileName, note.title, note.source, contentHash, note.createdAt, note.updatedAt]
  );
  await replaceTags(db, note.id, note.tags);
  await enqueueEmbedding(db, note.id, note.updatedAt);
}

export async function create(input: CreateNoteInput): Promise<Note> {
  const db = await getDb();
  const prepared = await prepareNote(input);

  // 1. File first (atomic).
  await writeNoteFile(prepared.note.fileName, prepared.content);

  // 2. Then the index, in one transaction.
  await inTransaction(db, async () => {
    await insertNoteRows(db, prepared);
  });

  return prepared.note;
}

export async function update(id: NoteId, patch: UpdateNotePatch): Promise<Note> {
  const db = await getDb();
  const existing = await read(id);
  const nowIso = new Date().toISOString();

  const title = patch.title !== undefined ? deriveTitle(patch.title, patch.body ?? existing.body) : existing.title;
  const body = patch.body ?? existing.body;
  const tags = patch.tags !== undefined ? normalizeTags(patch.tags) : existing.tags;

  const frontmatter: NoteFrontmatter = {
    id,
    title,
    created: existing.createdAt,
    updated: nowIso,
    tags,
    source: existing.source,
  };
  const content = serializeNote(frontmatter, body);

  await writeNoteFile(existing.fileName, content);

  const contentHash = await sha256(content);
  await inTransaction(db, async () => {
    await db.execute(
      'UPDATE notes SET title = ?, content_hash = ?, updated_at = ? WHERE id = ?',
      [title, contentHash, nowIso, id]
    );
    await replaceTags(db, id, tags);
    await enqueueEmbedding(db, id, nowIso);
  });

  return { ...existing, title, body, tags, updatedAt: nowIso };
}

export async function remove(id: NoteId): Promise<void> {
  const db = await getDb();
  const meta = await getMeta(db, id);

  // File first; a crash after this point leaves an index row the reconciler
  // will sweep as externally-deleted on next scan.
  deleteNoteFile(meta.fileName);

  await inTransaction(db, async () => {
    // Expenses survive note deletion with the link cleared (data-model.md).
    await db.execute('UPDATE expenses SET note_id = NULL WHERE note_id = ?', [id]);
    // note_tags / note_chunks / embedding_queue cascade via FK.
    await db.execute('DELETE FROM notes WHERE id = ?', [id]);
  });
}

// ---------------------------------------------------------------------------
// Helpers (shared with the reconciler)
// ---------------------------------------------------------------------------

export function deriveTitle(explicit: string | undefined, body: string): string {
  const candidate =
    explicit?.trim() ||
    body
      .split('\n')
      .map((line) => line.replace(/^#+\s*/, '').trim())
      .find((line) => line.length > 0) ||
    'Untitled';
  return candidate.slice(0, MAX_TITLE_LENGTH);
}

export function normalizeTag(tag: string): string {
  return tag
    .toLowerCase()
    .trim()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9-]/g, '');
}

export function normalizeTags(tags: string[]): string[] {
  const unique = new Set<string>();
  for (const tag of tags) {
    const normalized = normalizeTag(tag);
    if (normalized) unique.add(normalized);
    if (unique.size >= MAX_TAGS) break;
  }
  return [...unique];
}

export async function replaceTags(db: DB, noteId: NoteId, tags: string[]): Promise<void> {
  await db.execute('DELETE FROM note_tags WHERE note_id = ?', [noteId]);
  for (const tag of tags) {
    await db.execute('INSERT INTO note_tags (note_id, tag) VALUES (?, ?)', [noteId, tag]);
  }
}

export async function enqueueEmbedding(db: DB, noteId: NoteId, nowIso: string): Promise<void> {
  await db.execute(
    'INSERT OR REPLACE INTO embedding_queue (note_id, queued_at) VALUES (?, ?)',
    [noteId, nowIso]
  );
}

export async function inTransaction(db: DB, work: () => Promise<void>): Promise<void> {
  await db.execute('BEGIN');
  try {
    await work();
    await db.execute('COMMIT');
  } catch (error) {
    await db.execute('ROLLBACK').catch(() => undefined);
    throw error;
  }
}

async function getMeta(db: DB, id: NoteId): Promise<NoteMeta> {
  const result = await db.execute(
    `SELECT n.id, n.file_name, n.title, n.source, n.created_at, n.updated_at,
            (SELECT GROUP_CONCAT(t.tag, ',') FROM note_tags t WHERE t.note_id = n.id) AS tags
     FROM notes n WHERE n.id = ? AND n.deleted_at IS NULL`,
    [id]
  );
  const row = result.rows?.[0];
  if (!row) {
    throw new VaultNoteError('FILE_CONFLICT', `Note ${id} not found`, { recoverable: false });
  }
  return rowToMeta(row);
}

function rowToMeta(row: Record<string, unknown>): NoteMeta {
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

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (match) => `\\${match}`);
}
