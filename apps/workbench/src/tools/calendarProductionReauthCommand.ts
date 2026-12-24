type Input = { clientId: string; project: string; subjectFile: string };
export async function runProductionReauthCommand(
  args: readonly string[],
  run: (input: Input) => Promise<void>,
): Promise<void> {
  if (
    args.length !== 7 ||
    args[0] !== '--reauthorize-production' ||
    args[1] !== '--client-id' ||
    !args[2] ||
    args[3] !== '--project' ||
    !args[4] ||
    args[5] !== '--subject-file' ||
    !args[6]
  )
    throw new Error('reauthorization command rejected');
  await run({ clientId: args[2], project: args[4], subjectFile: args[6] });
}
