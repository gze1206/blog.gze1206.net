import process from 'node:process';
import { withGoogleSyncLock } from './googleSyncLock.ts';
await withGoogleSyncLock(process.argv[2], async () => {
  process.kill(process.pid, 'SIGKILL');
});
