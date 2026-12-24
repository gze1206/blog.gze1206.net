import process from 'node:process';
import { acquireCalendarSyncLock } from './calendarSyncLock.js';
const [, , mode, filename] = process.argv;
try {
  const release = acquireCalendarSyncLock(filename);
  if (mode === 'hold') {
    process.stdout.write('READY\n');
    process.stdin.resume();
    process.stdin.once('end', release);
  } else {
    release();
  }
} catch (error) {
  if (error.code !== 'ERR_SQLITE_ERROR' || error.errcode !== 5) throw error;
  process.exitCode = 2;
}
