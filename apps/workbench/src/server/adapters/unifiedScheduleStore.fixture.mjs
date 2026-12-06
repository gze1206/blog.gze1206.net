import process from 'node:process';
import { validateEventInput } from '../../core/schedule/event.js';
import { UnifiedScheduleStore } from './unifiedScheduleStore.js';

const [, , root, target] = process.argv;
const store = new UnifiedScheduleStore(root, (step) => {
  if (step.name === 'file-synced' && target === 'hold') {
    process.stdout.write('LOCKED\n');
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10000);
  }
  if (step.name === target) process.kill(process.pid, 'SIGKILL');
});
await store.runExclusive((tx) =>
  tx.write({
    id: '01ARZ3NDEKTSV4RRFFQ69G5FAV',
    ...validateEventInput({ title: 'child', date: '2026-12-01' }),
  }),
);
