import process from 'node:process';
import { prepareScheduleTransition } from './scheduleTransition.ts';

await prepareScheduleTransition(process.argv[2], process.argv[3], {
  onStep(step) {
    if (step === process.argv[4]) process.kill(process.pid, 'SIGKILL');
  },
});
