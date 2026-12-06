import {
  prepareScheduleTransition,
  recoverScheduleTransition,
} from './adapters/scheduleTransition.js';
import {
  snapshotSchedule,
  restoreSchedule,
  restoreScheduleNew,
} from './adapters/scheduleSnapshot.js';
import { runScheduleTransitionCommand } from './adapters/scheduleTransitionCommand.js';

try {
  await runScheduleTransitionCommand(process.argv.slice(2), {
    prepare: prepareScheduleTransition,
    recover: recoverScheduleTransition,
    snapshot: snapshotSchedule,
    restore: restoreSchedule,
    restoreNew: restoreScheduleNew,
  });
  process.stdout.write('Schedule transition completed.\n');
} catch {
  process.stderr.write(
    'Schedule transition stopped; preserve backup and inspect recovery state.\n',
  );
  process.exitCode = 1;
}
