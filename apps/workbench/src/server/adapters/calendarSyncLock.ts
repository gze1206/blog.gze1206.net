import { DatabaseSync } from 'node:sqlite';
import { lstat } from 'node:fs/promises';
import path from 'node:path';
import { createDirectoryDurably } from './atomicWrite.js';
import { resolveWorkspacePath } from './paths.js';

/**
 * Single-host schedule guard. The SQLite file is a stable lock identity;
 * never rename or delete it while any process may use it.
 * The caller supplies a protected local path and must never hold the guard across remote I/O.
 */
export function acquireCalendarSyncLock(filename: string): () => void {
  if (!path.isAbsolute(filename)) throw new Error('lock path must be absolute');
  const database = new DatabaseSync(filename, { timeout: 0, allowExtension: false });
  try {
    database.exec('BEGIN IMMEDIATE');
  } catch (error) {
    database.close();
    throw error;
  }
  let released = false;
  return () => {
    if (released) return;
    released = true;
    try {
      database.exec('ROLLBACK');
    } finally {
      database.close();
    }
  };
}

export async function resolveScheduleLockPath(root: string): Promise<string> {
  const directory = await resolveWorkspacePath(root, '.workbench');
  await createDirectoryDurably(directory);
  try {
    if ((await lstat(path.join(directory, 'schedule-sync.lock.db'))).isSymbolicLink())
      throw new Error('symlink is not supported');
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) throw error;
  }
  return resolveWorkspacePath(root, '.workbench/schedule-sync.lock.db');
}

/** Wait only for SQLite's busy condition; all other failures remain fail-closed. */
export async function acquireScheduleLockWhenAvailable(filename: string): Promise<() => void> {
  for (let attempt = 0; attempt < 200; attempt++) {
    try {
      return acquireCalendarSyncLock(filename);
    } catch (error) {
      if (!(error instanceof Error && 'errcode' in error && error.errcode === 5) || attempt === 199)
        throw error;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
  }
  throw new Error('unable to acquire schedule lock');
}
