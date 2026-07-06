/**
 * In-memory mock of the expo-file-system File/Directory API subset used by
 * src/vault/vault-fs.ts. Paths are plain strings; state lives in a Map so
 * tests can reset it via __resetFileSystem().
 */

interface Entry {
  content: string;
  modificationTime: number;
}

const files = new Map<string, Entry>();
const directories = new Set<string>();

export function __resetFileSystem(): void {
  files.clear();
  directories.clear();
}

export const Paths = {
  document: { uri: '/document' },
};

function joinUri(parent: string | { uri: string }, ...segments: string[]): string {
  const base = typeof parent === 'string' ? parent : parent.uri;
  return [base.replace(/\/$/, ''), ...segments].join('/');
}

export class Directory {
  readonly uri: string;

  constructor(parent: { uri: string } | Directory | string, ...segments: string[]) {
    this.uri = joinUri(parent as { uri: string }, ...segments);
  }

  get exists(): boolean {
    return directories.has(this.uri);
  }

  create(_options?: { intermediates?: boolean }): void {
    directories.add(this.uri);
  }

  list(): (File | Directory)[] {
    const prefix = `${this.uri}/`;
    const result: File[] = [];
    for (const key of files.keys()) {
      if (key.startsWith(prefix) && !key.slice(prefix.length).includes('/')) {
        result.push(new File(this, key.slice(prefix.length)));
      }
    }
    return result;
  }
}

export class File {
  readonly uri: string;
  readonly name: string;

  constructor(parent: { uri: string } | Directory | string, ...segments: string[]) {
    this.uri = joinUri(parent as { uri: string }, ...segments);
    this.name = this.uri.split('/').pop() ?? '';
  }

  get exists(): boolean {
    return files.has(this.uri);
  }

  create(options?: { overwrite?: boolean }): void {
    if (files.has(this.uri) && !options?.overwrite) {
      throw new Error(`File already exists: ${this.uri}`);
    }
    files.set(this.uri, { content: '', modificationTime: Date.now() });
  }

  write(content: string): void {
    files.set(this.uri, { content, modificationTime: Date.now() });
  }

  async text(): Promise<string> {
    const entry = files.get(this.uri);
    if (!entry) throw new Error(`File not found: ${this.uri}`);
    return entry.content;
  }

  delete(): void {
    if (!files.delete(this.uri)) throw new Error(`File not found: ${this.uri}`);
  }

  async move(destination: File): Promise<void> {
    const entry = files.get(this.uri);
    if (!entry) throw new Error(`File not found: ${this.uri}`);
    if (files.has(destination.uri)) throw new Error(`Destination exists: ${destination.uri}`);
    files.set(destination.uri, entry);
    files.delete(this.uri);
  }

  info(): { exists: boolean; size: number | null; modificationTime: number | null } {
    const entry = files.get(this.uri);
    return {
      exists: !!entry,
      size: entry ? Buffer.byteLength(entry.content, 'utf8') : null,
      modificationTime: entry?.modificationTime ?? null,
    };
  }
}
