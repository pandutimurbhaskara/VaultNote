/**
 * YAML frontmatter codec for vault notes (data-model.md "Note File Format").
 *
 * Files remain valid standard Markdown: a `---` fenced YAML block followed by
 * the body. Parsing is deliberately forgiving — externally edited or corrupt
 * frontmatter yields `frontmatter: null` with the FULL raw content as body,
 * so the reconciler can adopt the file instead of failing (spec edge case
 * "externally modified files").
 */
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';

import type { NoteSource } from '@/types';

export interface NoteFrontmatter {
  id: string;
  title: string;
  created: string; // ISO 8601
  updated: string; // ISO 8601
  tags: string[];
  source: NoteSource;
}

const FRONTMATTER_PATTERN = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/;

const NOTE_SOURCES: readonly NoteSource[] = ['voice', 'receipt', 'manual'];

export function serializeNote(frontmatter: NoteFrontmatter, body: string): string {
  const yaml = stringifyYaml(
    {
      id: frontmatter.id,
      title: frontmatter.title,
      created: frontmatter.created,
      updated: frontmatter.updated,
      tags: frontmatter.tags,
      source: frontmatter.source,
    },
    { lineWidth: 0 }
  );
  return `---\n${yaml}---\n\n${body.replace(/^\n+/, '')}`;
}

export interface ParsedNoteFile {
  frontmatter: NoteFrontmatter | null;
  body: string;
}

export function parseNote(raw: string): ParsedNoteFile {
  const match = FRONTMATTER_PATTERN.exec(raw);
  if (!match) {
    return { frontmatter: null, body: raw };
  }

  let data: unknown;
  try {
    data = parseYaml(match[1]);
  } catch {
    return { frontmatter: null, body: raw };
  }

  const frontmatter = validate(data);
  if (!frontmatter) {
    return { frontmatter: null, body: raw };
  }
  return { frontmatter, body: raw.slice(match[0].length).replace(/^\n+/, '') };
}

function validate(data: unknown): NoteFrontmatter | null {
  if (typeof data !== 'object' || data === null) return null;
  const record = data as Record<string, unknown>;

  const id = record.id;
  const title = record.title;
  if (typeof id !== 'string' || id.length === 0) return null;
  if (typeof title !== 'string') return null;

  const tags = Array.isArray(record.tags)
    ? record.tags.filter((tag): tag is string => typeof tag === 'string')
    : [];

  const source: NoteSource = NOTE_SOURCES.includes(record.source as NoteSource)
    ? (record.source as NoteSource)
    : 'manual';

  const created = coerceIsoDate(record.created) ?? new Date(0).toISOString();
  const updated = coerceIsoDate(record.updated) ?? created;

  return { id, title, created, updated, tags, source };
}

function coerceIsoDate(value: unknown): string | null {
  // The yaml parser may produce Date objects for unquoted timestamps.
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value.toISOString();
  if (typeof value === 'string') {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) return parsed.toISOString();
  }
  return null;
}
