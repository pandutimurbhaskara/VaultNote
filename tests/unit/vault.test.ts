import { parseNote, serializeNote, type NoteFrontmatter } from '@/vault/frontmatter';
import { isNoteFileName, noteFileName, slugify } from '@/vault/naming';
import {
  cleanupTempFiles,
  deleteNoteFile,
  listNoteFiles,
  readNoteFile,
  writeNoteFile,
} from '@/vault/vault-fs';
import { __resetFileSystem } from '../mocks/expo-file-system';

const FRONTMATTER: NoteFrontmatter = {
  id: '018f6b2e-7c4a-7d3b-9f1e-3c2a1b0d9e8f',
  title: 'Lunch at Warung Padang',
  created: '2026-07-23T05:04:11.000Z',
  updated: '2026-07-23T05:06:02.000Z',
  tags: ['food', 'jakarta'],
  source: 'voice',
};

describe('frontmatter codec', () => {
  it('round-trips frontmatter and body', () => {
    const body = '# Lunch\n\nRendang was **great**.\n\n- [ ] pay Dinda back';
    const serialized = serializeNote(FRONTMATTER, body);
    const parsed = parseNote(serialized);

    expect(parsed.frontmatter).toEqual(FRONTMATTER);
    expect(parsed.body).toBe(body);
  });

  it('returns null frontmatter with full body preserved for plain markdown', () => {
    const raw = '# Just a note\n\nno frontmatter here';
    expect(parseNote(raw)).toEqual({ frontmatter: null, body: raw });
  });

  it('treats corrupt YAML as adoptable content, not an error', () => {
    const raw = '---\nid: [unclosed\ntitle: "broken\n---\n\nbody text';
    const parsed = parseNote(raw);
    expect(parsed.frontmatter).toBeNull();
    expect(parsed.body).toBe(raw);
  });

  it('rejects frontmatter without a usable id', () => {
    const raw = '---\ntitle: No id here\n---\n\nbody';
    expect(parseNote(raw).frontmatter).toBeNull();
  });

  it('coerces unquoted YAML timestamps and unknown sources', () => {
    const raw = [
      '---',
      'id: abc-123',
      'title: Dates',
      'created: 2026-07-23T05:04:11Z',
      'updated: 2026-07-23T05:06:02Z',
      'tags: [x]',
      'source: telepathy',
      '---',
      '',
      'body',
    ].join('\n');
    const parsed = parseNote(raw);
    expect(parsed.frontmatter).toMatchObject({
      id: 'abc-123',
      created: '2026-07-23T05:04:11.000Z',
      updated: '2026-07-23T05:06:02.000Z',
      source: 'manual',
    });
  });
});

describe('naming', () => {
  it('slugifies titles with diacritics and symbols', () => {
    expect(slugify('Café résumé!! — draft #2')).toBe('cafe-resume-draft-2');
    expect(slugify('   ')).toBe('note');
  });

  it('builds date-slug-suffix filenames', () => {
    const name = noteFileName(
      'Lunch at Warung Padang',
      '018f6b2e-7c4a-7d3b-9f1e-3c2a1b0d9e8f',
      new Date(2026, 6, 23)
    );
    expect(name).toBe('20260723-lunch-at-warung-padang-9e8f.md');
    expect(isNoteFileName(name)).toBe(true);
    expect(isNoteFileName('.tmp-foo.md')).toBe(false);
  });
});

describe('vault filesystem', () => {
  beforeEach(() => __resetFileSystem());

  it('writes atomically and reads back', async () => {
    await writeNoteFile('a.md', 'hello');
    await expect(readNoteFile('a.md')).resolves.toBe('hello');
  });

  it('overwrites existing files on update', async () => {
    await writeNoteFile('a.md', 'v1');
    await writeNoteFile('a.md', 'v2');
    await expect(readNoteFile('a.md')).resolves.toBe('v2');
    expect(listNoteFiles()).toHaveLength(1);
  });

  it('never lists temp files and sweeps stale ones', async () => {
    await writeNoteFile('real.md', 'x');
    // Simulate a crashed write: temp file left behind.
    const { File, Directory, Paths } = require('../mocks/expo-file-system');
    new File(new Directory(Paths.document, 'vault'), '.tmp-crashed.md').write('partial');

    expect(listNoteFiles().map((f) => f.name)).toEqual(['real.md']);
    expect(cleanupTempFiles()).toBe(1);
  });

  it('deletes files', async () => {
    await writeNoteFile('a.md', 'x');
    deleteNoteFile('a.md');
    expect(listNoteFiles()).toHaveLength(0);
  });
});
