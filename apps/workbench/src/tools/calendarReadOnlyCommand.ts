type Deps = { run: (args: readonly string[]) => Promise<number> };
export async function runReadOnlyCommand(args: readonly string[], deps: Deps): Promise<number> {
  const names = [
    '--read-only',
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
    throw new Error('read-only command rejected');
  return deps.run(args);
}
