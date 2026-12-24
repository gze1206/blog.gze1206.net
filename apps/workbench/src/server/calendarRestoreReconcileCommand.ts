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
  } catch (error) {
    if (stage === 'reconcile' && error instanceof RestoreSubstageFailure) throw error;
    throw new RestoreStageFailure(stage);
  }
}

export function formatRestoreFailure(error: unknown): string {
  if (error instanceof RestoreSubstageFailure)
    return `stage=reconcile substage=${error.substage} errorCode=RESTORE_SUBSTAGE_FAILED`;
  return error instanceof RestoreStageFailure
    ? `stage=${error.stage} errorCode=RESTORE_STAGE_FAILED`
    : 'stage=unknown errorCode=RESTORE_FAILED';
}

type RestoreSubstage =
  'lock' | 'marker' | 'precheck' | 'token' | 'ownership' | 'pull' | 'postcheck' | 'marker_commit';
class RestoreSubstageFailure extends Error {
  constructor(readonly substage: RestoreSubstage) {
    super('restore substage failed');
  }
}
export async function runRestoreSubstage<T>(
  substage: RestoreSubstage,
  run: () => T | Promise<T>,
): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof RestoreSubstageFailure) throw error;
    throw new RestoreSubstageFailure(substage);
  }
}
