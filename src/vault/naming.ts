/**
 * Note identity & file naming (data-model.md "Note File Format").
 *
 * Filename: YYYYMMDD-<slug>-<suffix>.md — slug from the title at creation
 * time, 4-char id suffix guarantees uniqueness. Renaming a note's title does
 * NOT rename its file; the frontmatter `id` is the stable key.
 */
import { v7 as uuidv7 } from 'uuid';

const MAX_SLUG_LENGTH = 40;

export function newNoteId(): string {
  return uuidv7();
}

export function slugify(title: string): string {
  const slug = title
    .toLowerCase()
    .normalize('NFKD')
    // strip diacritics, then everything that isn't a-z, 0-9, space or hyphen
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/[\s-]+/g, '-')
    .slice(0, MAX_SLUG_LENGTH)
    .replace(/^-+|-+$/g, '');
  return slug || 'note';
}

export function noteFileName(title: string, id: string, createdAt: Date): string {
  const yyyy = createdAt.getFullYear();
  const mm = String(createdAt.getMonth() + 1).padStart(2, '0');
  const dd = String(createdAt.getDate()).padStart(2, '0');
  const suffix = id.replace(/-/g, '').slice(-4);
  return `${yyyy}${mm}${dd}-${slugify(title)}-${suffix}.md`;
}

export function isNoteFileName(name: string): boolean {
  return name.endsWith('.md') && !name.startsWith('.');
}
