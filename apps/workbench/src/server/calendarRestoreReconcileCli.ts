import { createProductionCalendarRuntime } from './adapters/googleProductionRuntime.js';
import { readPinnedSubject } from '../tools/calendarSubjectFile.js';
import { loadConfig } from './config.js';
import { createWorkbenchId } from './workbenchId.js';
import { runCalendarRestoreReconcileCommand } from './calendarRestoreReconcileCommand.js';

try {
  await runCalendarRestoreReconcileCommand(process.argv.slice(2), async () => {
    const config = loadConfig();
    if (!config.googleCalendar) throw new Error('Google calendar disabled');
    const runtime = await createProductionCalendarRuntime(
      {
        ...config.googleCalendar,
        subject: await readPinnedSubject(config.googleCalendar.subjectFile, config.workspaceRoot),
        repo: config.workspaceRoot,
        workspace: config.workspaceRoot,
        timeZone: config.appTimeZone,
      },
      { fetch: globalThis.fetch, now: Date.now, createId: createWorkbenchId },
    );
    await runtime.reconcileRestored();
  });
  process.stdout.write('Restored schedule reconciled.\n');
} catch {
  process.stderr.write(
    'Restore reconciliation stopped; preserve evidence and review pending changes.\n',
  );
  process.exitCode = 1;
}
