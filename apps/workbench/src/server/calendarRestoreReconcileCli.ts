import { createProductionCalendarRuntime } from './adapters/googleProductionRuntime.js';
import { readPinnedSubject } from '../tools/calendarSubjectFile.js';
import { loadConfig } from './config.js';
import { createWorkbenchId } from './workbenchId.js';
import {
  formatRestoreFailure,
  runCalendarRestoreReconcileCommand,
  runRestoreStage,
} from './calendarRestoreReconcileCommand.js';

try {
  await runCalendarRestoreReconcileCommand(process.argv.slice(2), async () => {
    const config = await runRestoreStage('config', () => loadConfig());
    if (!config.googleCalendar) throw new Error('Google calendar disabled');
    const calendar = config.googleCalendar;
    const subject = await runRestoreStage('subject', () =>
      readPinnedSubject(calendar.subjectFile, config.workspaceRoot),
    );
    const runtime = await runRestoreStage('runtime', () =>
      createProductionCalendarRuntime(
        {
          ...calendar,
          subject,
          repo: config.workspaceRoot,
          workspace: config.workspaceRoot,
          timeZone: config.appTimeZone,
        },
        { fetch: globalThis.fetch, now: Date.now, createId: createWorkbenchId },
      ),
    );
    await runRestoreStage('reconcile', () => runtime.reconcileRestored());
  });
  process.stdout.write('Restored schedule reconciled.\n');
} catch (error) {
  process.stderr.write(
    `Restore reconciliation stopped; preserve evidence and review pending changes. ${formatRestoreFailure(error)}\n`,
  );
  process.exitCode = 1;
}
