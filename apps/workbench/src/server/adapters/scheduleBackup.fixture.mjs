import process from 'node:process';
import { readFile } from 'node:fs/promises';
import { UnifiedScheduleStore } from './unifiedScheduleStore.js';

const [, , root, operation, stop, backupPath] = process.argv;
const store = new UnifiedScheduleStore(root, (step) => {
  if (step.name === stop) process.kill(process.pid, 'SIGKILL');
});
if (operation === 'migrate') await store.migrate();
else if (operation === 'restore') await store.restoreBackup(await readFile(backupPath));
else throw new Error('unknown operation');
