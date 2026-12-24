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

it('GH-254 AC-1 AC-2 reports only an allowlisted stage and fixed error code', async () => {
  const { runRestoreStage, formatRestoreFailure } =
    await import('./calendarRestoreReconcileCommand.js');
  let failure: unknown;
  try {
    await runRestoreStage('runtime', async () => {
      throw new Error('secret-token private-event');
    });
  } catch (error) {
    failure = error;
  }
  expect(formatRestoreFailure(failure)).toBe('stage=runtime errorCode=RESTORE_STAGE_FAILED');
  expect(formatRestoreFailure(new Error('secret-token'))).toBe(
    'stage=unknown errorCode=RESTORE_FAILED',
  );
});

it.each([
  'lock',
  'marker',
  'precheck',
  'token',
  'ownership',
  'pull',
  'postcheck',
  'marker_commit',
] as const)('GH-256 reports %s without leaking the original error', async (substage) => {
  const { runRestoreStage, runRestoreSubstage, formatRestoreFailure } =
    await import('./calendarRestoreReconcileCommand.js');
  let failure: unknown;
  try {
    await runRestoreStage('reconcile', () =>
      runRestoreSubstage(substage, () => {
        throw new Error('secret-token private-event');
      }),
    );
  } catch (error) {
    failure = error;
  }
  expect(formatRestoreFailure(failure)).toBe(
    `stage=reconcile substage=${substage} errorCode=RESTORE_SUBSTAGE_FAILED`,
  );
});
