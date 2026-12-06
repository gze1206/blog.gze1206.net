type Deps = { run: (args: readonly string[]) => Promise<void> };
export async function runProductionProvisionCommand(
  args: readonly string[],
  deps: Deps,
): Promise<void> {
  const names = [
    '--provision-production',
    '--credentials',
    '--client-id',
    '--project',
    '--email',
    '--subject-file',
  ];
  if (
    args.length !== 11 ||
    args[0] !== names[0] ||
    ![1, 3, 5, 7, 9].every((index, i) => args[index] === names[i + 1] && !!args[index + 1])
  )
    throw new Error('production provision command rejected');
  await deps.run(args);
}
