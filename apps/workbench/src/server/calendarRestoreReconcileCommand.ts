export async function runCalendarRestoreReconcileCommand(
  args: readonly string[],
  run: () => Promise<void>,
): Promise<void> {
  if (args.length !== 1 || args[0] !== '--reconcile-restored')
    throw new Error('restore reconciliation arguments rejected');
  await run();
}

type RestoreStage = 'config' | 'subject' | 'runtime' | 'reconcile';

class RestoreStageFailure extends Error {
  constructor(readonly stage: RestoreStage) {
    super('restore stage failed');
  }
}

export async function runRestoreStage<T>(
  stage: RestoreStage,
  run: () => T | Promise<T>,
): Promise<T> {
  try {
    return await run();
  } catch {
    throw new RestoreStageFailure(stage);
  }
}

export function formatRestoreFailure(error: unknown): string {
  return error instanceof RestoreStageFailure
    ? `stage=${error.stage} errorCode=RESTORE_STAGE_FAILED`
    : 'stage=unknown errorCode=RESTORE_FAILED';
}
