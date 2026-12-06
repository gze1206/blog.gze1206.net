type Actions = {
  prepare: (workspace: string, backup: string) => Promise<unknown>;
  recover: (workspace: string, backup: string) => Promise<unknown>;
  snapshot: (workspace: string, backup: string) => Promise<unknown>;
  restore: (workspace: string, backup: string) => Promise<unknown>;
  restoreNew: (workspace: string, backup: string) => Promise<unknown>;
};

/** Caller must stop all workspace writers and prevent them from restarting. */
export async function runScheduleTransitionCommand(
  args: string[],
  actions: Actions,
): Promise<void> {
  if (
    args.length !== 5 ||
    !['--prepare', '--recover', '--snapshot', '--restore', '--restore-new'].includes(
      args[0] ?? '',
    ) ||
    args[1] !== '--workspace' ||
    !args[2] ||
    args[3] !== '--backup' ||
    !args[4]
  )
    throw new Error('transition arguments rejected');
  const action =
    args[0] === '--prepare'
      ? actions.prepare
      : args[0] === '--recover'
        ? actions.recover
        : args[0] === '--snapshot'
          ? actions.snapshot
          : args[0] === '--restore'
            ? actions.restore
            : actions.restoreNew;
  await action(args[2], args[4]);
}
