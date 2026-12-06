import { expect, it, vi } from 'vitest';
import { runCalendarRestoreReconcileCommand } from './calendarRestoreReconcileCommand.js';

it('GH-208 AC-3 requires explicit restore reconciliation', async () => {
  const run = vi.fn().mockResolvedValue(undefined);
  await expect(runCalendarRestoreReconcileCommand([], run)).rejects.toThrow();
  await expect(
    runCalendarRestoreReconcileCommand(['--reconcile-restored', '--extra'], run),
  ).rejects.toThrow();
  expect(run).not.toHaveBeenCalled();
  await runCalendarRestoreReconcileCommand(['--reconcile-restored'], run);
  expect(run).toHaveBeenCalledOnce();
});
