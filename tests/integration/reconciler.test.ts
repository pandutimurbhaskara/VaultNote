/**
 * Integration tests: NoteService write protocol + reconciler scenarios
 * (T025, SC-008 evidence). Runs against REAL SQLite (better-sqlite3 +
 * sqlite-vec) and an in-memory vault filesystem.
 */
import { closeDb, getDb } from '@/db';
import * as NoteService from '@/services/note-service';
import { reconcile } from '@/vault/reconciler';
import { serializeNote } from '@/vault/frontmatter';
import { deleteNoteFile, listNoteFiles, readNoteFile, writeNoteFile } from '@/vault/vault-fs';
import { __resetFileSystem } from '../mocks/expo-file-system';

beforeEach(() => {
  __resetFileSystem();
  closeDb(); // next getDb() opens a fresh in-memory database + migrations
});

async function rowCount(
  table: string,
  where = '1=1',
  params: (string | number | null)[] = []
): Promise<number> {
  const db = await getDb();
  const result = await db.execute(`SELECT COUNT(*) AS c FROM ${table} WHERE ${where}`, params);
  return Number(result.rows[0].c);
}

describe('NoteService write protocol', () => {
  it('create writes file + index row + tags + embedding queue', async () => {
    const note = await NoteService.create({
      title: 'Groceries plan',
      body: '- eggs\n- rice',
      tags: ['Food', 'food', 'Weekly Plan!'],
    });

    const raw = await readNoteFile(note.fileName);
    expect(raw).toContain('title: Groceries plan');
    expect(raw).toContain('- eggs');
    expect(note.tags).toEqual(['food', 'weekly-plan']); // normalized + deduped

    await expect(rowCount('notes')).resolves.toBe(1);
    await expect(rowCount('note_tags')).resolves.toBe(2);
    await expect(rowCount('embedding_queue')).resolves.toBe(1);
  });

  it('derives title from the first heading when omitted', async () => {
    const note = await NoteService.create({ body: '# Garden ideas\n\nplant chilis' });
    expect(note.title).toBe('Garden ideas');
  });

  it('update rewrites the file and refreshes the index', async () => {
    const note = await NoteService.create({ title: 'Draft', body: 'v1' });
    const updated = await NoteService.update(note.id, { body: 'v2', tags: ['x'] });

    await expect(readNoteFile(note.fileName)).resolves.toContain('v2');
    expect(updated.tags).toEqual(['x']);
    const list = await NoteService.list();
    expect(list[0].title).toBe('Draft');
  });

  it('delete removes file, row, and clears expense links', async () => {
    const note = await NoteService.create({ title: 'Receipt note', body: 'x' });
    const db = await getDb();
    await db.execute(
      `INSERT INTO expenses (id, note_id, category_id, total, currency, spent_at, source, created_at, updated_at)
       VALUES ('e1', ?, '01920000-0000-7000-8000-000000000008', 1000, 'IDR', '2026-07-23', 'manual', 'now', 'now')`,
      [note.id]
    );

    await NoteService.remove(note.id);

    expect(listNoteFiles()).toHaveLength(0);
    await expect(rowCount('notes')).resolves.toBe(0);
    const orphaned = await db.execute('SELECT note_id FROM expenses WHERE id = ?', ['e1']);
    expect(orphaned.rows[0].note_id).toBeNull();
  });

  it('filters by tag and title keyword', async () => {
    await NoteService.create({ title: 'Alpha', body: 'x', tags: ['work'] });
    await NoteService.create({ title: 'Beta', body: 'x', tags: ['home'] });

    const byTag = await NoteService.list({ tag: 'work' });
    expect(byTag.map((n) => n.title)).toEqual(['Alpha']);

    const byTitle = await NoteService.list({ titleQuery: 'bet' });
    expect(byTitle.map((n) => n.title)).toEqual(['Beta']);
  });
});

describe('reconciler', () => {
  it('adopts a new file with valid frontmatter', async () => {
    await getDb();
    const content = serializeNote(
      {
        id: 'ext-1',
        title: 'Dropped in externally',
        created: '2026-07-20T00:00:00.000Z',
        updated: '2026-07-20T00:00:00.000Z',
        tags: ['imported'],
        source: 'manual',
      },
      'external content'
    );
    await writeNoteFile('20260720-external-ext1.md', content);

    const report = await reconcile();

    expect(report.adopted).toBe(1);
    const notes = await NoteService.list();
    expect(notes[0]).toMatchObject({ id: 'ext-1', title: 'Dropped in externally', tags: ['imported'] });
    await expect(rowCount('embedding_queue')).resolves.toBe(1);
  });

  it('adopts a plain markdown file by generating frontmatter', async () => {
    await getDb();
    await writeNoteFile('random.md', '# Imported heading\n\nplain file');

    const report = await reconcile();

    expect(report.adopted).toBe(1);
    // File was rewritten with generated identity, content preserved.
    const raw = await readNoteFile('random.md');
    expect(raw).toMatch(/^---\nid: /);
    expect(raw).toContain('plain file');
    const notes = await NoteService.list();
    expect(notes[0].title).toBe('Imported heading');
  });

  it('gives a duplicated file a fresh identity instead of hijacking the id', async () => {
    const original = await NoteService.create({ title: 'Original', body: 'x' });
    const copyContent = await readNoteFile(original.fileName);
    await writeNoteFile('copy-of-original.md', copyContent);

    const report = await reconcile();

    expect(report.adopted).toBe(1);
    const notes = await NoteService.list();
    expect(notes).toHaveLength(2);
    const ids = new Set(notes.map((n) => n.id));
    expect(ids.size).toBe(2);
  });

  it('refreshes the index when a file changes externally', async () => {
    const note = await NoteService.create({ title: 'Before', body: 'old' });
    const edited = serializeNote(
      {
        id: note.id,
        title: 'After external edit',
        created: note.createdAt,
        updated: '2026-07-25T00:00:00.000Z',
        tags: ['edited'],
        source: 'manual',
      },
      'new body'
    );
    await writeNoteFile(note.fileName, edited);

    const report = await reconcile();

    expect(report.updated).toBe(1);
    const [meta] = await NoteService.list();
    expect(meta.title).toBe('After external edit');
    expect(meta.tags).toEqual(['edited']);
  });

  it('soft-deletes when a file disappears, clearing derived data + links', async () => {
    const note = await NoteService.create({ title: 'Doomed', body: 'x' });
    const db = await getDb();
    await db.execute(
      `INSERT INTO expenses (id, note_id, category_id, total, currency, spent_at, source, created_at, updated_at)
       VALUES ('e1', ?, '01920000-0000-7000-8000-000000000008', 500, 'IDR', '2026-07-23', 'manual', 'now', 'now')`,
      [note.id]
    );
    deleteNoteFile(note.fileName);

    const report = await reconcile();

    expect(report.externallyDeleted.map((n) => n.id)).toEqual([note.id]);
    await expect(rowCount('notes', 'deleted_at IS NULL')).resolves.toBe(0);
    await expect(rowCount('notes', 'deleted_at IS NOT NULL')).resolves.toBe(1);
    await expect(rowCount('embedding_queue')).resolves.toBe(0);
    const orphaned = await db.execute('SELECT note_id FROM expenses WHERE id = ?', ['e1']);
    expect(orphaned.rows[0].note_id).toBeNull();
    // List hides soft-deleted rows.
    await expect(NoteService.list()).resolves.toHaveLength(0);
  });

  it('restores a soft-deleted note when its file reappears', async () => {
    const note = await NoteService.create({ title: 'Comeback', body: 'x' });
    const content = await readNoteFile(note.fileName);
    deleteNoteFile(note.fileName);
    await reconcile(); // soft-delete

    await writeNoteFile(note.fileName, content);
    const report = await reconcile();

    expect(report.repaired).toBeGreaterThanOrEqual(1);
    const notes = await NoteService.list();
    expect(notes.map((n) => n.id)).toEqual([note.id]);
  });

  it('is idempotent when nothing changed', async () => {
    await NoteService.create({ title: 'Stable', body: 'x' });
    await reconcile();
    const report = await reconcile();
    expect(report).toEqual({ adopted: 0, updated: 0, externallyDeleted: [], repaired: 0 });
  });
});
