import process from 'node:process';
import { acquireCalendarSyncLock, resolveScheduleLockPath } from './calendarSyncLock.ts';
try {
  const release = acquireCalendarSyncLock(await resolveScheduleLockPath(process.argv[2]));
  release();
  process.exitCode = 2;
} catch (error) {
  process.exitCode = error?.errcode === 5 ? 0 : 3;
}
