/**
 * Vault filesystem primitives (data-model.md "Storage Architecture").
 *
 * All notes live as .md files in ONE flat directory (clarification: no
 * folders) under the app documents directory — user-visible through the iOS
 * Files app / Android SAF thanks to the T006 Info.plist keys.
 *
 * Write protocol: content goes to a hidden temp file first, then moves into
 * place, so a crash mid-write never leaves a truncated note. The SQLite index
 * update happens AFTER the file settles (NoteService); the reconciler repairs
 * any file/db divergence on the next scan.
 */
import { Directory, File, Paths } from 'expo-file-system';

import { VaultNoteError } from '@/lib/errors';

import { isNoteFileName } from './naming';

export const VAULT_DIR_NAME = 'vault';

export interface VaultFileEntry {
  name: string;
  uri: string;
  size: number | null;
  modificationTime: number | null;
}

function vaultDir(): Directory {
  return new Directory(Paths.document, VAULT_DIR_NAME);
}

export function ensureVaultDir(): Directory {
  const dir = vaultDir();
  if (!dir.exists) {
    dir.create({ intermediates: true });
  }
  return dir;
}

/** List note files (ignores temp/hidden files and subdirectories). */
export function listNoteFiles(): VaultFileEntry[] {
  const dir = ensureVaultDir();
  const entries: VaultFileEntry[] = [];
  for (const item of dir.list()) {
    if (item instanceof File && isNoteFileName(item.name)) {
      const info = item.info();
      entries.push({
        name: item.name,
        uri: item.uri,
        size: info.size ?? null,
        modificationTime: info.modificationTime ?? null,
      });
    }
  }
  return entries;
}

export async function readNoteFile(fileName: string): Promise<string> {
  const file = new File(ensureVaultDir(), fileName);
  if (!file.exists) {
    throw new VaultNoteError('FILE_CONFLICT', `Note file ${fileName} does not exist`, {
      recoverable: false,
    });
  }
  return file.text();
}

/**
 * Atomically write a note file: temp write + move. Overwrites an existing
 * file of the same name (updates).
 */
export async function writeNoteFile(fileName: string, content: string): Promise<void> {
  const dir = ensureVaultDir();
  const temp = new File(dir, `.tmp-${fileName}`);
  try {
    temp.create({ overwrite: true });
    temp.write(content);
    const destination = new File(dir, fileName);
    if (destination.exists) {
      // Move-over-existing is not atomic in the new FS API; the temp file
      // still guarantees we never expose a partially written note.
      destination.delete();
    }
    await temp.move(destination);
  } catch (error) {
    try {
      if (temp.exists) temp.delete();
    } catch {
      // best-effort temp cleanup
    }
    throw wrapFsError(error, `Failed to write note file ${fileName}`);
  }
}

export function deleteNoteFile(fileName: string): void {
  const file = new File(ensureVaultDir(), fileName);
  if (file.exists) {
    file.delete();
  }
}

export function noteFileExists(fileName: string): boolean {
  return new File(ensureVaultDir(), fileName).exists;
}

/** Remove stale temp files from interrupted writes (called by reconciler). */
export function cleanupTempFiles(): number {
  const dir = ensureVaultDir();
  let removed = 0;
  for (const item of dir.list()) {
    if (item instanceof File && item.name.startsWith('.tmp-')) {
      try {
        item.delete();
        removed += 1;
      } catch {
        // ignore; next reconcile retries
      }
    }
  }
  return removed;
}

function wrapFsError(error: unknown, message: string): VaultNoteError {
  const text = error instanceof Error ? error.message : String(error);
  if (/space|full|enospc/i.test(text)) {
    return VaultNoteError.wrap(error, 'STORAGE_FULL', message);
  }
  return VaultNoteError.wrap(error, 'FILE_CONFLICT', message);
}
