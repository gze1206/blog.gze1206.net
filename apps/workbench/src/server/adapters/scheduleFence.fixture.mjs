import { writeSync } from 'node:fs';
import { once } from 'node:events';
import process from 'node:process';
import { ServerScheduleStore } from './scheduleStore.js';
import { UnifiedScheduleStore } from './unifiedScheduleStore.js';
import { validateEventInput } from '../../core/schedule/event.js';

const [, , root, mode] = process.argv;
const event = {
  id: '01ARZ3NDEKTSV4RRFFQ69G5FAV',
  ...validateEventInput({ title: 'writer-change', date: '2026-12-01' }),
};
if (mode === 'writer' || mode === 'writer-delete') {
  writeSync(1, 'START\n');
  try {
    await new ServerScheduleStore(root).runExclusive(async (tx) => {
      writeSync(1, 'LOCKED\n');
      await once(process.stdin, 'data');
      if (mode === 'writer-delete') await tx.remove(event.id);
      else await tx.write(event);
    });
    writeSync(1, 'WRITTEN\n');
  } catch {
    writeSync(1, 'REJECTED\n');
  }
} else if (mode === 'migration') {
  writeSync(1, 'START\n');
  const store = new UnifiedScheduleStore(root, (step) => {
    if (step.name === 'file-synced') {
      writeSync(1, 'SNAPSHOT\n');
      process.kill(process.pid, 'SIGSTOP');
    }
  });
  try {
    await store.migrate();
    writeSync(1, 'MIGRATED\n');
  } catch {
    writeSync(1, 'FAILED\n');
  }
} else throw new Error('unknown mode');
