import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';

/**
 * Experimental, sync-only single-host guard. The SQLite file is a stable lock identity;
 * never rename or delete it while any process may use it. It does not guard ScheduleStore.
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
