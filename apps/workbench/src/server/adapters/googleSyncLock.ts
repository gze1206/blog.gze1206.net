import { lstat } from 'node:fs/promises';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createDirectoryDurably } from './atomicWrite.js';
import { resolveWorkspacePath } from './paths.js';

/** Single-host process guard; this dedicated database contains no schedule or token data. */
export async function withGoogleSyncLock<T>(root: string, task: () => Promise<T>): Promise<T> {
  const directory = await resolveWorkspacePath(root, '.workbench');
  await createDirectoryDurably(directory);
  const path = join(directory, 'google-calendar-run.lock.db');
  try {
    if ((await lstat(path)).isSymbolicLink()) throw new Error('sync lock rejected');
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) throw error;
  }
  const filename = await resolveWorkspacePath(root, '.workbench/google-calendar-run.lock.db');
  const db = new DatabaseSync(filename, { timeout: 0, allowExtension: false });
  let held = false;
  try {
    db.exec('BEGIN IMMEDIATE');
    held = true;
    return await task();
  } finally {
    try {
      if (held) db.exec('ROLLBACK');
    } finally {
      db.close();
    }
  }
}
