export async function runCalendarRestoreReconcileCommand(
  args: readonly string[],
  run: () => Promise<void>,
): Promise<void> {
  if (args.length !== 1 || args[0] !== '--reconcile-restored')
    throw new Error('restore reconciliation arguments rejected');
  await run();
}
